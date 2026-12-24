param(
  [switch]$Once,
  [switch]$ApplyOnly,
  [switch]$Restore,
  [switch]$ToggleAutoRestart,
  [switch]$AutoRestartStatus,
  [switch]$ToggleLocalizationMode,
  [switch]$SyncProxy,
  [switch]$WriteStatusFiles,
  [switch]$UpdatePlugin,
  [switch]$PluginOnly,
  [switch]$SyncForge,
  [switch]$SyncHub,
  [switch]$CheckUpdatesOnly,
  [switch]$SkipSelfUpdate,
  [switch]$AutoApproveUpdates,
  [switch]$VerboseConsole
)

$ErrorActionPreference = 'SilentlyContinue'

# 常驻守护只允许一个实例；菜单/单次命令不占用守护互斥量
if (-not ($Once -or $ApplyOnly -or $Restore -or $ToggleAutoRestart -or $AutoRestartStatus -or $ToggleLocalizationMode -or $SyncProxy -or $WriteStatusFiles -or $PluginOnly -or $SyncForge -or $SyncHub -or $CheckUpdatesOnly)) {
  try {
    $script:GuardMutex = New-Object System.Threading.Mutex($false, 'Local\AntigravityMaintenanceGuard')
    if (-not $script:GuardMutex.WaitOne(0)) { exit 0 }
  } catch {}
}

$InstallDir   = Join-Path $env:LOCALAPPDATA 'Programs\antigravity'
if ($env:AG_INSTALL_DIR) { $InstallDir = $env:AG_INSTALL_DIR }
$Exe          = Join-Path $InstallDir 'Antigravity.exe'
$ResourcesDir = Join-Path $InstallDir 'resources'
$Asar         = Join-Path $ResourcesDir 'app.asar'
$Backup       = Join-Path $ResourcesDir 'app.asar.bak'

$MaintDir          = Join-Path $env:LOCALAPPDATA 'Antigravity-maintenance'
$StageScript       = Join-Path $MaintDir 'stage-localize.js'
$StagedDir         = Join-Path $MaintDir 'staged'
$Staged            = Join-Path $StagedDir 'app.asar.staged'
$StagedMeta        = "$Staged.meta.json"
$ProxyBackup       = Join-Path $MaintDir 'proxy-backup'
$LogPath           = Join-Path $MaintDir 'maintain.log'
$StatePath         = Join-Path $MaintDir 'state.json'
$SettingsPath      = Join-Path $MaintDir 'settings.json'
$RestartStatusPath = Join-Path $MaintDir 'restart-status.txt'
$LocModeStatusPath = Join-Path $MaintDir 'locmode-status.txt'
$ProxyStatusPath   = Join-Path $MaintDir 'proxy-status.txt'

$CvMaintDir     = Join-Path $MaintDir 'context-viewer'
$CvStateDir     = Join-Path $env:LOCALAPPDATA 'AntigravityContextMeter'
$CvModulesPath  = Join-Path $CvStateDir 'modules.json'
$CvLiveDir      = Join-Path $CvStateDir 'live-runtime'
$CvFallbackDir  = if ($env:AG_CV_FALLBACK_DIR -and $env:AG_CV_FALLBACK_DIR.Trim()) { $env:AG_CV_FALLBACK_DIR.Trim() } else { $null }
$CvRepoUrl      = 'https://github.com/elviscjn-cjn/antigravity-context-viewer'
$CvLatestUrl    = "$CvRepoUrl/releases/latest"
$CvDownloadBase = "$CvRepoUrl/releases/download"
$CurlExe        = Join-Path $env:WINDIR 'System32\curl.exe'
if (-not (Test-Path -LiteralPath $CurlExe)) { $CurlExe = 'curl.exe' }

$ForgeHubScriptVersion = '1.2.0'
$ForgeHubRepoUrl       = 'https://github.com/taihaoqaq-bot/antigravity-forge-hub'
$ForgeHubLatestUrl     = "$ForgeHubRepoUrl/releases/latest"
$ForgeHubArchiveBase   = "$ForgeHubRepoUrl/archive/refs/tags"

$ToolsRoot             = if ($env:AG_TOOLS_ROOT -and $env:AG_TOOLS_ROOT.Trim()) { $env:AG_TOOLS_ROOT.Trim().TrimEnd('\', '/') } else { 'C:\Tools' }
$CodeGraphRoot         = Join-Path $ToolsRoot 'codegraph'
$CodeGraphCurrent      = Join-Path $CodeGraphRoot 'current'
$CodeGraphRepoUrl      = 'https://github.com/colbymchenry/codegraph'
$CodeGraphLatestUrl    = "$CodeGraphRepoUrl/releases/latest"
$CodeGraphDownloadBase = "$CodeGraphRepoUrl/releases/download"
$UvToolsDir            = Join-Path $ToolsRoot 'uv-tools'
$UvBinDir              = Join-Path $ToolsRoot 'bin'
$UvPythonDir           = Join-Path $ToolsRoot 'uv-python'
$GraphifyExe           = Join-Path $UvToolsDir 'graphifyy\Scripts\graphify.exe'
$GraphifyRepoUrl       = 'https://github.com/Graphify-Labs/graphify'
$GraphifyLatestUrl     = "$GraphifyRepoUrl/releases/latest"
$GraphifyPypiUrl       = 'https://pypi.org/pypi/graphifyy/json'
$ForgePluginDir        = Join-Path $env:USERPROFILE '.gemini\config\plugins\ag-forge'
$HostBridgeDir         = Join-Path $env:USERPROFILE '.gemini\config\skills\ag-host-bridge'
$ToolchainStatusPath   = Join-Path $MaintDir 'toolchain-status.json'
$ForgeStatusPath       = Join-Path $MaintDir 'forge-status.txt'

$script:UpdateDecisionCache = @{}
$script:LastContextViewerCheck = $null

$AsarLibPath    = Join-Path $MaintDir 'node_modules\@electron\asar\lib\asar.js'
$DefaultLocMode = if (Test-Path -LiteralPath $AsarLibPath) { 'community' } else { 'plugin' }

$State = @{ appliedHash = $null; appliedVersion = $null; waitingHash = $null; restartHash = $null; restoredHash = $null; failed = @{} }
$Settings = @{ autoRestartAfterLocalize = $true; localizationMode = $DefaultLocMode }
$LastSeenHash = $null
$LastSeenAt = $null

function Write-Log {
  param([string]$Message, [string]$Level = 'INFO')
  $line = '{0} [{1}] {2}' -f (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), $Level, $Message
  if ($VerboseConsole) {
    Write-Host $line
  }
  try {
    if ((Test-Path -LiteralPath $LogPath) -and ((Get-Item -LiteralPath $LogPath).Length -gt 2MB)) {
      Move-Item -LiteralPath $LogPath -Destination "$LogPath.1" -Force
    }
    Add-Content -LiteralPath $LogPath -Value $line -Encoding UTF8
  } catch {}
}

function Get-Sha256 {
  param([string]$Path)
  try { return (Get-FileHash -LiteralPath $Path -Algorithm SHA256 -ErrorAction Stop).Hash.ToLower() }
  catch { return $null }
}

function Test-AsarLocalized {
  param([string]$Path)
  try {
    $bytes = [IO.File]::ReadAllBytes($Path)
    $text = [Text.Encoding]::GetEncoding(28591).GetString($bytes)
    return ($text.Contains('// Antigravity 2.0 Chinese Localization Engine') -or
            $text.Contains('menuTranslationMap') -or
            $text.Contains('DOM_TRANSLATOR_INJECTION'))
  } catch { return $false }
}

function Test-AsarHasContextViewer {
  param([string]$Path)
  try {
    $bytes = [IO.File]::ReadAllBytes($Path)
    $text = [Text.Encoding]::GetEncoding(28591).GetString($bytes)
    return ($text.Contains('installContextMeter') -and $text.Contains('meter-manifest.json'))
  } catch { return $false }
}

function Test-AsarHasPluginChinese {
  param([string]$Path)
  try {
    $bytes = [IO.File]::ReadAllBytes($Path)
    $text = [Text.Encoding]::GetEncoding(28591).GetString($bytes)
    return $text.Contains('Antigravity Chinese Localization Injection Start')
  } catch { return $false }
}

function Test-AsarHasDuplicateChinese {
  param([string]$Path)
  return ((Test-AsarLocalized $Path) -and (Test-AsarHasPluginChinese $Path))
}

function Resolve-ProxyFromEnvOrRegistry {
  $cand = $null
  foreach ($v in @($env:AG_PROXY_URL, $env:HTTPS_PROXY, $env:HTTP_PROXY, $env:https_proxy, $env:http_proxy)) {
    if ($v -and $v.Trim()) { $cand = $v.Trim(); break }
  }
  if (-not $cand) {
    try {
      $regPath = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings'
      if (Test-Path -LiteralPath $regPath) {
        $reg = Get-ItemProperty -LiteralPath $regPath -ErrorAction Stop
        if ($reg.ProxyEnable -eq 1 -and $reg.ProxyServer) {
          $srv = ([string]$reg.ProxyServer).Trim()
          if ($srv -match '=') {
            foreach ($part in ($srv -split ';')) {
              if ($part -match '^(https?|socks)=(.+)$') { $srv = $Matches[2].Trim(); break }
            }
          }
          if ($srv) {
            if ($srv -notmatch '^[a-zA-Z0-9+.-]+://') { $srv = 'http://' + $srv }
            $cand = $srv
          }
        }
      }
    } catch {}
  }
  return $cand
}

function Get-UnifiedProxyInfo {
  $info = @{
    enabled    = $false
    proxyUrl   = $null
    host       = $null
    port       = 0
    bypassList = 'localhost,127.0.0.1,::1,127.0.0.0/8,10.0.0.0/8,192.168.0.0/16,172.16.0.0/12,<local>,<-loopback>'
    hasFile    = $false
  }
  $hasExplicitEnabled = $false
  if (Test-Path -LiteralPath $CvModulesPath) {
    try {
      $raw = Get-Content -LiteralPath $CvModulesPath -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($raw -and $raw.modules -and $raw.modules.proxy) {
        $p = $raw.modules.proxy
        $info.hasFile = $true
        if ($null -ne $p.enabled) {
          $info.enabled = [bool]$p.enabled
          $hasExplicitEnabled = $true
        }
        if ($p.proxyUrl) { $info.proxyUrl = ([string]$p.proxyUrl).Trim() }
        if ($p.bypassList) { $info.bypassList = ([string]$p.bypassList).Trim() }
      }
    } catch {}
  }
  if (-not $info.proxyUrl -and (-not $hasExplicitEnabled -or $info.enabled)) {
    $fallback = Resolve-ProxyFromEnvOrRegistry
    if ($fallback) {
      $info.proxyUrl = $fallback
      if (-not $hasExplicitEnabled) { $info.enabled = $true }
    }
  }
  if ($info.proxyUrl) {
    try {
      $normUrl = if ($info.proxyUrl -match '^[a-zA-Z0-9+.-]+://') { $info.proxyUrl } else { 'http://' + $info.proxyUrl }
      $u = [Uri]$normUrl
      if ($u.Host -and $u.Port -gt 0) {
        $info.proxyUrl = $normUrl
        $info.host = $u.Host
        $info.port = [int]$u.Port
      }
    } catch {}
  }
  if (-not $info.host -or $info.port -le 0) {
    $info.enabled = $false
  }
  return $info
}

function Get-EffectiveCurlProxies {
  $px = Get-UnifiedProxyInfo
  if (-not $px.enabled -or -not $px.host -or -not $px.port) {
    return @($null)
  }
  return @("http://$($px.host):$($px.port)", "socks5h://$($px.host):$($px.port)", $null)
}

function Test-OfficialChineseAsar {
  param([string]$Path, [string]$Hash)
  if ($script:OfficialZhHash -eq $Hash) { return $script:OfficialZhResult }
  $result = $false
  try {
    # antigravity-context-viewer 会写入 dist/i18n/zh-CN.json 与 i18n-runtime.js，需排除以避免误判为官方内置中文
    if (Test-AsarHasContextViewer $Path) {
      $result = $false
    } else {
      $bytes = [IO.File]::ReadAllBytes($Path)
      $text = [Text.Encoding]::UTF8.GetString($bytes)
      $result = ($text.Contains('zh-CN.json') -and $text.Contains('i18n-runtime'))
    }
  } catch {}
  $script:OfficialZhHash = $Hash
  $script:OfficialZhResult = $result
  return $result
}

$script:OfficialZhHash = $null
$script:OfficialZhResult = $false

function Convert-ToSemVerParts {
  param([string]$Version)
  if (-not $Version) { return @(0, 0, 0) }
  $clean = $Version.Trim() -replace '^[vV]', ''
  $m = [regex]::Match($clean, '^(\d+)\.(\d+)\.(\d+)')
  if ($m.Success) {
    return @([int]$m.Groups[1].Value, [int]$m.Groups[2].Value, [int]$m.Groups[3].Value)
  }
  return @(0, 0, 0)
}

function Compare-SemVer {
  param([string]$A, [string]$B)
  $pa = Convert-ToSemVerParts $A
  $pb = Convert-ToSemVerParts $B
  for ($i = 0; $i -lt 3; $i++) {
    if ($pa[$i] -gt $pb[$i]) { return 1 }
    if ($pa[$i] -lt $pb[$i]) { return -1 }
  }
  return 0
}

function Get-ForgeUpdatePolicy {
  $policy = @{
    schemaVersion          = 1
    mode                   = 'prompt'
    autoUpdate             = $false
    defaultChoice          = 'no'
    nonInteractiveBehavior = 'skip'
  }
  $candidates = @(
    (Join-Path $ForgePluginDir 'scripts\update_policy.json'),
    (Join-Path (Split-Path -Parent $PSScriptRoot) 'plugins\ag-forge\scripts\update_policy.json')
  )
  foreach ($p in $candidates) {
    if ($p -and (Test-Path -LiteralPath $p)) {
      try {
        $raw = Get-Content -LiteralPath $p -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($raw) {
          if ($null -ne $raw.schemaVersion) { $policy.schemaVersion = [int]$raw.schemaVersion }
          if ($raw.mode) { $policy.mode = [string]$raw.mode }
          if ($null -ne $raw.autoUpdate) { $policy.autoUpdate = [bool]$raw.autoUpdate }
          if ($raw.defaultChoice) { $policy.defaultChoice = [string]$raw.defaultChoice }
          if ($raw.nonInteractiveBehavior) { $policy.nonInteractiveBehavior = [string]$raw.nonInteractiveBehavior }
          $policy.policyPath = $p
          break
        }
      } catch {}
    }
  }
  return $policy
}

function Test-IsInteractiveConsole {
  if (-not $VerboseConsole) { return $false }
  if ($env:AG_ALLOW_PIPED_PROMPT -eq '1') { return $true }
  try {
    if (-not [Environment]::UserInteractive) { return $false }
    if ($Host.Name -eq 'ServerRemoteHost') { return $false }
    if ([Console]::IsInputRedirected) { return $false }
    return $true
  } catch {
    return $false
  }
}

function Parse-UpdateConfirmationInput {
  param([string]$RawInput)
  if ($null -eq $RawInput) { return 'no' }
  $norm = $RawInput.Trim().ToLowerInvariant()
  if ($norm -eq '' -or $norm -in @('n', 'no', '否')) { return 'no' }
  if ($norm -in @('y', 'yes', '是')) { return 'yes' }
  return 'invalid'
}

function Confirm-GitHubReleaseUpdate {
  param(
    [string]$ComponentKey,
    [string]$ComponentName,
    [string]$CurrentVersion,
    [string]$LatestVersion,
    [string]$ReleaseUrl
  )
  $cacheKey = "$ComponentKey::$LatestVersion"
  if ($script:UpdateDecisionCache.ContainsKey($cacheKey)) {
    return [bool]$script:UpdateDecisionCache[$cacheKey]
  }

  $curDisplay = if ($CurrentVersion -and $CurrentVersion -ne '0.0.0') { "v$CurrentVersion" } else { '未知/未记录' }

  if ($CheckUpdatesOnly) {
    Write-Log "检测到 $ComponentName 有 GitHub 新版本 v$LatestVersion（本地 $curDisplay，仅检查模式不更新）：$ReleaseUrl"
    return $false
  }

  if ($AutoApproveUpdates) {
    Write-Log "检测到 $ComponentName 新版本 v$LatestVersion（本地 $curDisplay），已按 -AutoApproveUpdates 自动确认更新"
    $script:UpdateDecisionCache[$cacheKey] = $true
    return $true
  }

  if (-not (Test-IsInteractiveConsole)) {
    Write-Log "检测到 $ComponentName 有 GitHub 新版本 v$LatestVersion（本地 $curDisplay），当前为非交互模式已跳过自动更新；请通过桌面 Antigravity汉化维护.bat 手动确认（$ReleaseUrl）" 'WARN'
    return $false
  }

  Write-Log "检测到 $ComponentName 有 GitHub 新版本 v$LatestVersion（本地 $curDisplay），等待用户命令行确认..."
  Write-Host ''
  Write-Host '========================================================================' -ForegroundColor Cyan
  Write-Host "  [GitHub 新版本提示] $ComponentName" -ForegroundColor Cyan
  Write-Host "  当前本地版本: $curDisplay"
  Write-Host "  GitHub 最新版: v$LatestVersion" -ForegroundColor Green
  if ($ReleaseUrl) {
    Write-Host "  发布详情链接: $ReleaseUrl"
  }
  Write-Host '========================================================================' -ForegroundColor Cyan

  $approved = $false
  $decided = $false
  for ($attempt = 1; $attempt -le 5; $attempt++) {
    $raw = $null
    try {
      if ($env:AG_ALLOW_PIPED_PROMPT -eq '1' -and [Console]::IsInputRedirected) {
        Write-Host -NoNewline "是否更新 $ComponentName 到最新版本 v$LatestVersion？[y/N]（直接回车默认不更新）: "
        $raw = [Console]::In.ReadLine()
      } else {
        $raw = Read-Host "是否更新 $ComponentName 到最新版本 v$LatestVersion？[y/N]（直接回车默认不更新）"
      }
    } catch {
      $raw = $null
    }
    if ($null -eq $raw) {
      $approved = $false
      $decided = $true
      break
    }
    $parsed = Parse-UpdateConfirmationInput $raw
    if ($parsed -eq 'yes') {
      $approved = $true
      $decided = $true
      break
    } elseif ($parsed -eq 'no') {
      $approved = $false
      $decided = $true
      break
    } else {
      Write-Host '输入无效，请输入 y（确认更新）或 n / 直接回车（暂不更新，保留当前版本）。' -ForegroundColor Yellow
    }
  }

  if (-not $decided) {
    $approved = $false
    Write-Host '连续输入无效，默认保持当前版本（不更新）。' -ForegroundColor Yellow
  }

  if ($approved) {
    Write-Log "用户已确认更新 $ComponentName：$curDisplay -> v$LatestVersion"
  } else {
    Write-Log "用户选择暂不更新 $ComponentName（保留本地 $curDisplay，GitHub 最新 v$LatestVersion）"
  }
  $script:UpdateDecisionCache[$cacheKey] = $approved
  return $approved
}

function Update-ToolchainStatusSection {
  param(
    [string]$Key,
    [hashtable]$Value
  )
  try {
    $obj = @{}
    if (Test-Path -LiteralPath $ToolchainStatusPath) {
      $raw = Get-Content -LiteralPath $ToolchainStatusPath -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($raw) {
        foreach ($prop in $raw.PSObject.Properties) {
          $obj[$prop.Name] = $prop.Value
        }
      }
    } else {
      $obj['tier'] = 1
      $obj['toolsRoot'] = $ToolsRoot
    }
    $obj[$Key] = $Value
    $obj['updatedAt'] = (Get-Date).ToString('o')
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    $json = ($obj | ConvertTo-Json -Depth 8) -replace '\\u003c', '<' -replace '\\u003e', '>'
    New-Item -ItemType Directory -Force -Path $MaintDir | Out-Null
    $tmp = "$ToolchainStatusPath.tmp-" + [guid]::NewGuid().ToString('N')
    [IO.File]::WriteAllText($tmp, $json, $utf8NoBom)
    Move-Item -LiteralPath $tmp -Destination $ToolchainStatusPath -Force
  } catch {}
}

function Get-ContextViewerVersion {
  param([string]$Dir)
  if (-not $Dir) { return $null }
  $pkgPath = Join-Path $Dir 'package.json'
  if (-not (Test-Path -LiteralPath $pkgPath)) { return $null }
  try {
    $pkg = Get-Content -LiteralPath $pkgPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($pkg -and $pkg.version) { return ([string]$pkg.version).Trim() }
  } catch {}
  return $null
}

function Get-ContextViewerDir {
  $candidates = @($CvLiveDir, $CvMaintDir)
  if ($CvFallbackDir) { $candidates += $CvFallbackDir }
  $bestDir = $null
  $bestVer = '0.0.0'
  foreach ($dir in $candidates) {
    if (-not $dir) { continue }
    $cli = Join-Path $dir 'cli.js'
    if (-not (Test-Path -LiteralPath $cli)) { continue }
    $ver = Get-ContextViewerVersion $dir
    if (-not $ver) { $ver = '0.0.0' }
    if (($null -eq $bestDir) -or ((Compare-SemVer $ver $bestVer) -gt 0)) {
      $bestDir = $dir
      $bestVer = $ver
    }
  }
  return $bestDir
}

function Invoke-CurlDownload {
  param([string]$Url, [string]$OutFile, [int]$TimeoutSec = 30)
  $proxies = Get-EffectiveCurlProxies
  $stamp = [guid]::NewGuid().ToString('N')
  $outNull = Join-Path $env:TEMP ("ag-curl-out-$stamp.tmp")
  $errNull = Join-Path $env:TEMP ("ag-curl-err-$stamp.tmp")
  try {
    foreach ($px in $proxies) {
      $cmdParts = @('-fsSL', '--retry', '2', '--retry-delay', '1', '--connect-timeout', '10', '--max-time', [string]$TimeoutSec, '-A', 'Antigravity-Maintenance/1.0', '-o', ('"' + $OutFile + '"'))
      if ($px) { $cmdParts += @('--proxy', ('"' + $px + '"')) }
      $cmdParts += ('"' + $Url + '"')
      $argLine = $cmdParts -join ' '
      try {
        $p = Start-Process -FilePath $CurlExe -ArgumentList $argLine -NoNewWindow -Wait -PassThru -RedirectStandardOutput $outNull -RedirectStandardError $errNull
        if ($p.ExitCode -eq 0 -and (Test-Path -LiteralPath $OutFile) -and ((Get-Item -LiteralPath $OutFile).Length -gt 0)) {
          return $true
        }
      } catch {}
      Remove-Item -LiteralPath $OutFile -Force -ErrorAction SilentlyContinue
    }
    return $false
  } finally {
    Remove-Item -LiteralPath $outNull -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $errNull -Force -ErrorAction SilentlyContinue
  }
}

function Get-RemoteContextViewerTag {
  $proxies = Get-EffectiveCurlProxies
  foreach ($px in $proxies) {
    $args = @('-s', '-I', '-L', '--connect-timeout', '8', '--max-time', '15', '-o', 'NUL', '-w', '%{http_code} %{url_effective}')
    if ($px) { $args += @('--proxy', $px) }
    $args += $CvLatestUrl
    try {
      $res = (& $CurlExe @args 2>$null) -join ' '
      if ($res -match '^200\s+.*/releases/tag/(v?(\d+\.\d+\.\d+))') {
        return @{ tag = $Matches[1]; version = $Matches[2] }
      }
    } catch {}
  }
  return $null
}

function Sync-LiveRuntimeToMaint {
  if (-not (Test-Path -LiteralPath (Join-Path $CvLiveDir 'cli.js'))) { return }
  $liveVer = Get-ContextViewerVersion $CvLiveDir
  $maintVer = Get-ContextViewerVersion $CvMaintDir
  if ($liveVer -and ((Compare-SemVer $liveVer $maintVer) -gt 0)) {
    try {
      $tmpDir = "$CvMaintDir.sync-" + [guid]::NewGuid().ToString('N')
      Copy-Item -LiteralPath $CvLiveDir -Destination $tmpDir -Recurse -Force
      if (Test-Path -LiteralPath $CvMaintDir) { Remove-Item -LiteralPath $CvMaintDir -Recurse -Force }
      Move-Item -LiteralPath $tmpDir -Destination $CvMaintDir -Force
      Write-Log "检测到客户端内更新至监控插件 v$liveVer，已同步到维护目录"
    } catch {}
  }
}

function Update-ContextViewerFromGitHub {
  param([switch]$ForceDownload)
  $localDir = Get-ContextViewerDir
  $localVer = if ($localDir) { Get-ContextViewerVersion $localDir } else { '0.0.0' }
  $stamp = [guid]::NewGuid().ToString('N')
  $zipFile = Join-Path $env:TEMP ("ag-cv-pkg-$stamp.zip")
  $sumFile = Join-Path $env:TEMP ("ag-cv-sum-$stamp.txt")
  $extractTmp = Join-Path $env:TEMP ("ag-cv-ext-$stamp")
  try {
    $remote = Get-RemoteContextViewerTag
    if (-not $remote) {
      Write-Log "监控插件 GitHub 更新检查失败，将使用本地缓存版本（v$localVer）" 'WARN'
      $res = @{
        ok              = $false
        installed       = [bool]$localDir
        updated         = $false
        skipped         = $false
        userSkipped     = $false
        updateAvailable = $false
        version         = $localVer
        latestVersion   = $null
        releaseUrl      = "$CvRepoUrl/releases"
        dir             = $localDir
      }
      $script:LastContextViewerCheck = $res
      Update-ToolchainStatusSection -Key 'contextViewer' -Value $res
      return $res
    }
    $remoteTag = [string]$remote.tag
    $remoteVer = [string]$remote.version
    $releaseUrl = "$CvRepoUrl/releases/tag/$remoteTag"
    if (-not $ForceDownload -and $localDir -and ((Compare-SemVer $remoteVer $localVer) -le 0)) {
      Write-Log "监控插件已是 GitHub 最新发行版（v$localVer）"
      $res = @{
        ok              = $true
        installed       = $true
        updated         = $false
        skipped         = $false
        userSkipped     = $false
        updateAvailable = $false
        version         = $localVer
        latestVersion   = $remoteVer
        releaseUrl      = $releaseUrl
        dir             = $localDir
      }
      $script:LastContextViewerCheck = $res
      Update-ToolchainStatusSection -Key 'contextViewer' -Value $res
      return $res
    }
    if (-not $localDir -and $CheckUpdatesOnly) {
      Write-Log "监控插件尚未在本地安装，GitHub 最新版为 v$remoteVer（仅检查模式不下载）：$releaseUrl"
      $res = @{
        ok              = $true
        installed       = $false
        updated         = $false
        skipped         = $true
        userSkipped     = $false
        updateAvailable = $true
        version         = $null
        latestVersion   = $remoteVer
        releaseUrl      = $releaseUrl
        dir             = $null
      }
      $script:LastContextViewerCheck = $res
      Update-ToolchainStatusSection -Key 'contextViewer' -Value $res
      return $res
    }
    if (-not $ForceDownload -and $localDir) {
      $confirmed = Confirm-GitHubReleaseUpdate `
        -ComponentKey 'contextViewer' `
        -ComponentName 'antigravity-context-viewer (顶端监控插件)' `
        -CurrentVersion $localVer `
        -LatestVersion $remoteVer `
        -ReleaseUrl $releaseUrl
      if (-not $confirmed) {
        $res = @{
          ok              = $true
          installed       = $true
          updated         = $false
          skipped         = $true
          userSkipped     = (-not $CheckUpdatesOnly)
          updateAvailable = $true
          version         = $localVer
          latestVersion   = $remoteVer
          releaseUrl      = $releaseUrl
          dir             = $localDir
        }
        $script:LastContextViewerCheck = $res
        Update-ToolchainStatusSection -Key 'contextViewer' -Value $res
        return $res
      }
    }
    $zipName = "antigravity-context-viewer_${remoteVer}_windows_amd64.zip"
    $zipUrl = "$CvDownloadBase/$remoteTag/$zipName"
    $sumUrl = "$CvDownloadBase/$remoteTag/checksums.txt"
    Write-Log "发现监控插件新版本 v$remoteVer（本地 v$localVer），正在从 GitHub 下载..."
    if (-not (Invoke-CurlDownload -Url $zipUrl -OutFile $zipFile -TimeoutSec 60)) {
      Write-Log "下载监控插件 v$remoteVer 失败，沿用本地 v$localVer" 'WARN'
      return @{ ok = $false; installed = [bool]$localDir; updated = $false; skipped = $false; userSkipped = $false; updateAvailable = $true; version = $localVer; latestVersion = $remoteVer; releaseUrl = $releaseUrl; dir = $localDir }
    }
    if (-not (Invoke-CurlDownload -Url $sumUrl -OutFile $sumFile -TimeoutSec 20)) {
      Write-Log "下载 checksums.txt 失败，拒绝覆盖本地监控插件" 'WARN'
      return @{ ok = $false; installed = [bool]$localDir; updated = $false; skipped = $false; userSkipped = $false; updateAvailable = $true; version = $localVer; latestVersion = $remoteVer; releaseUrl = $releaseUrl; dir = $localDir }
    }
    $actualSha = Get-Sha256 $zipFile
    $sumLines = Get-Content -LiteralPath $sumFile -Encoding UTF8
    $matchedLine = $sumLines | Where-Object { $_ -match [regex]::Escape($zipName) } | Select-Object -First 1
    if (-not ($matchedLine -and $matchedLine.ToLower().StartsWith($actualSha))) {
      Write-Log "监控插件 v$remoteVer SHA-256 校验失败，已中止更新" 'WARN'
      return @{ ok = $false; installed = [bool]$localDir; updated = $false; skipped = $false; userSkipped = $false; updateAvailable = $true; version = $localVer; latestVersion = $remoteVer; releaseUrl = $releaseUrl; dir = $localDir }
    }
    Expand-Archive -LiteralPath $zipFile -DestinationPath $extractTmp -Force
    if (-not (Test-Path -LiteralPath (Join-Path $extractTmp 'cli.js'))) {
      Write-Log "监控插件 v$remoteVer 解压结构异常，已中止更新" 'WARN'
      return @{ ok = $false; installed = [bool]$localDir; updated = $false; skipped = $false; userSkipped = $false; updateAvailable = $true; version = $localVer; latestVersion = $remoteVer; releaseUrl = $releaseUrl; dir = $localDir }
    }
    if (Test-Path -LiteralPath $CvMaintDir) {
      Remove-Item -LiteralPath $CvMaintDir -Recurse -Force
    }
    Move-Item -LiteralPath $extractTmp -Destination $CvMaintDir -Force
    Write-Log "监控插件已从 GitHub 更新至 v$remoteVer（SHA-256 校验通过）"
    $res = @{
      ok              = $true
      installed       = $true
      updated         = $true
      skipped         = $false
      userSkipped     = $false
      updateAvailable = $false
      version         = $remoteVer
      latestVersion   = $remoteVer
      releaseUrl      = $releaseUrl
      dir             = $CvMaintDir
    }
    $script:LastContextViewerCheck = $res
    Update-ToolchainStatusSection -Key 'contextViewer' -Value $res
    return $res
  } catch {
    Write-Log ("监控插件更新异常，沿用本地版本：" + $_.Exception.Message) 'WARN'
    return @{ ok = $false; installed = [bool]$localDir; updated = $false; skipped = $false; userSkipped = $false; updateAvailable = $false; version = $localVer; latestVersion = $null; releaseUrl = "$CvRepoUrl/releases"; dir = $localDir }
  } finally {
    Remove-Item -LiteralPath $zipFile -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $sumFile -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $extractTmp -Recurse -Force -ErrorAction SilentlyContinue
  }
}

function Get-InstalledContextViewerInfo {
  $manifestPath = Join-Path $CvStateDir 'installation.json'
  if (-not (Test-Path -LiteralPath $manifestPath)) { return $null }
  try {
    return (Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json)
  } catch { return $null }
}

function Save-ModulesJsonAtomic {
  param($Obj)
  New-Item -ItemType Directory -Force -Path $CvStateDir | Out-Null
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  $json = ($Obj | ConvertTo-Json -Depth 10) -replace '\\u003c', '<' -replace '\\u003e', '>'
  $tmp = "$CvModulesPath.tmp-" + [guid]::NewGuid().ToString('N')
  [IO.File]::WriteAllText($tmp, $json, $utf8NoBom)
  Move-Item -LiteralPath $tmp -Destination $CvModulesPath -Force
}

function Optimize-UnifiedModulesConfig {
  if (-not (Test-Path -LiteralPath $CvModulesPath)) { return $false }
  try {
    $raw = Get-Content -LiteralPath $CvModulesPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if (-not $raw -or -not $raw.modules) { return $false }
    $changed = $false
    $notes = @()

    # 1. 汉化去重优化：社区最新汉化模式下关闭插件重复宿主汉化（含 brandTitle 复位，保留插件自身中文面板）；纯插件模式下开启插件内置汉化
    if ($raw.modules.chinese) {
      if ($Settings.localizationMode -eq 'plugin') {
        if ($raw.modules.chinese.enabled -ne $true -or $raw.modules.chinese.language -ne 'zh-CN') {
          $raw.modules.chinese.enabled = $true
          $raw.modules.chinese.language = 'zh-CN'
          $changed = $true
          $notes += '汉化模式同步为纯插件内置中文'
        }
      } else {
        $needResetBrand = ($null -ne $raw.modules.chinese.brandTitle -and $raw.modules.chinese.brandTitle -ne 'english')
        if ($raw.modules.chinese.enabled -ne $false -or $raw.modules.chinese.language -ne 'en' -or $needResetBrand) {
          $raw.modules.chinese.enabled = $false
          $raw.modules.chinese.language = 'en'
          if ($needResetBrand) { $raw.modules.chinese.brandTitle = 'english' }
          $changed = $true
          $notes += '汉化去重：已关闭插件重复宿主汉化（由最新社区汉化单引擎接管，插件面板仍保持中文）'
        }
      }
    }

    # 2. 免 TUN 绕过列表优化：补齐 <-loopback> 与私网段，避免本地 Hub/MCP 环回误走代理
    if ($raw.modules.proxy) {
      $requiredTokens = @('localhost', '127.0.0.1', '::1', '127.0.0.0/8', '10.0.0.0/8', '192.168.0.0/16', '172.16.0.0/12', '<local>', '<-loopback>')
      $curBypass = [string]($raw.modules.proxy.bypassList)
      $tokens = @()
      if ($curBypass) {
        $tokens = @($curBypass -split '[,;\s]+' | Where-Object { $_.Trim() } | ForEach-Object { $_.Trim() })
      }
      $missing = @()
      foreach ($t in $requiredTokens) {
        if (-not ($tokens -contains $t)) {
          $tokens += $t
          $missing += $t
        }
      }
      if ($missing.Count -gt 0) {
        $raw.modules.proxy.bypassList = ($tokens -join ',')
        $changed = $true
        $notes += ('免TUN绕过列表已优化（补齐 ' + ($missing -join ', ') + '）')
      }
    }

    if ($changed) {
      Save-ModulesJsonAtomic $raw
      foreach ($n in $notes) { Write-Log $n }
    }
    return $changed
  } catch {
    Write-Log ("优化 modules.json 失败：" + $_.Exception.Message) 'WARN'
    return $false
  }
}

function Test-ProxyConnectivity {
  $cvDir = Get-ContextViewerDir
  if (-not $cvDir -or -not (Test-Path -LiteralPath $Exe)) { return }
  $px = Get-UnifiedProxyInfo
  if (-not $px.enabled) {
    Write-Log '免TUN代理当前为关闭或未配置状态，跳过代理连通性检测'
    return
  }
  $cliPath = Join-Path $cvDir 'cli.js'
  $stamp = [guid]::NewGuid().ToString('N')
  $outFile = Join-Path $env:TEMP ("ag-px-test-$stamp.out")
  $errFile = Join-Path $env:TEMP ("ag-px-test-$stamp.err")
  $oldNode = $env:ELECTRON_RUN_AS_NODE
  $env:ELECTRON_RUN_AS_NODE = '1'
  try {
    $argLine = '"' + $cliPath + '" proxy:test'
    $p = Start-Process -FilePath $Exe -ArgumentList $argLine -WorkingDirectory $cvDir -NoNewWindow -Wait -PassThru -RedirectStandardOutput $outFile -RedirectStandardError $errFile
    $text = Get-Content -LiteralPath $outFile -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
    if ($p.ExitCode -eq 0 -and $text -and ($text -match '可访问公网')) {
      Write-Log "免TUN代理连通校验通过：$($px.proxyUrl)（本地端口与公网访问均正常）"
    } else {
      Write-Log "免TUN代理连通校验未通过（$($px.proxyUrl)），请确认本地代理客户端已启动" 'WARN'
    }
  } catch {}
  finally {
    if ($null -eq $oldNode) { Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue }
    else { $env:ELECTRON_RUN_AS_NODE = $oldNode }
    Remove-Item -LiteralPath $outFile -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $errFile -Force -ErrorAction SilentlyContinue
  }
}

function Invoke-InstallContextViewer {
  param([switch]$CheckUpdate, [switch]$Force)
  if (-not (Test-Path -LiteralPath $Exe) -or -not (Test-Path -LiteralPath $Asar)) { return $false }

  Sync-LiveRuntimeToMaint
  $cvCheck = $null
  if ($CheckUpdate) {
    $cvCheck = Update-ContextViewerFromGitHub
  }
  $cvDir = Get-ContextViewerDir
  if (-not $cvDir -and -not $CheckUpdatesOnly) {
    $dl = Update-ContextViewerFromGitHub -ForceDownload
    $cvDir = $dl.dir
  }
  if (-not $cvDir) {
    Write-Log '未找到 antigravity-context-viewer 插件目录，无法安装顶端监控插件' 'WARN'
    return $false
  }

  # 安装前统一优化 modules.json（汉化去重 + 免TUN绕过列表）与底层免TUN组件同步
  Optimize-UnifiedModulesConfig | Out-Null
  Restore-ProxyFiles
  Repair-Shortcuts
  Write-StatusFiles

  $targetVer = Get-ContextViewerVersion $cvDir
  $currentHash = Get-Sha256 $Asar
  $hasCv = Test-AsarHasContextViewer $Asar
  $needDedup = ($Settings.localizationMode -ne 'plugin') -and (Test-AsarHasDuplicateChinese $Asar)
  $needPluginZh = ($Settings.localizationMode -eq 'plugin') -and (-not (Test-AsarHasPluginChinese $Asar))

  if ($cvCheck -and $cvCheck.skipped -and $hasCv -and -not $needDedup -and -not $needPluginZh) {
    Write-Log "监控插件保留本地版本 v$targetVer（GitHub 最新版 v$($cvCheck.latestVersion) 待确认），仅同步配置与免TUN优化"
    return $true
  }

  if (-not $Force -and $hasCv -and -not $needDedup -and -not $needPluginZh) {
    $inst = Get-InstalledContextViewerInfo
    if ($inst -and $inst.meterVersion -and $inst.patchedSha256 -and ($inst.patchedSha256 -eq $currentHash)) {
      if ((Compare-SemVer $targetVer $inst.meterVersion) -le 0) {
        Write-Log "顶端监控插件已是最新且已完成汉化/免TUN优化（v$($inst.meterVersion)）"
        return $true
      }
    }
  }

  if ($needDedup) {
    Write-Log '检测到旧版重复宿主汉化叠加，正在执行单引擎去重重装...'
  }

  $modeTag = if ($Settings.localizationMode -eq 'plugin') { '纯插件汉化' } else { '去重模式-仅社区汉化' }
  $cliPath = Join-Path $cvDir 'cli.js'
  Write-Log "正在安装/优化顶端监控插件 antigravity-context-viewer v$targetVer（$modeTag）..."
  $stamp = [guid]::NewGuid().ToString('N')
  $outFile = Join-Path $env:TEMP ("ag-cv-inst-$stamp.out")
  $errFile = Join-Path $env:TEMP ("ag-cv-inst-$stamp.err")
  $oldNode = $env:ELECTRON_RUN_AS_NODE
  $env:ELECTRON_RUN_AS_NODE = '1'
  try {
    $argLine = '"' + $cliPath + '" install'
    $p = Start-Process -FilePath $Exe -ArgumentList $argLine -WorkingDirectory $cvDir -NoNewWindow -Wait -PassThru -RedirectStandardOutput $outFile -RedirectStandardError $errFile
    $outText = Get-Content -LiteralPath $outFile -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
    $errText = Get-Content -LiteralPath $errFile -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
    if ($p.ExitCode -eq 0 -and (Test-AsarHasContextViewer $Asar)) {
      # 安装完成后再次确认配置优化与状态文件同步
      Optimize-UnifiedModulesConfig | Out-Null
      Write-StatusFiles
      $modeLabel = if ($Settings.localizationMode -eq 'plugin') { '纯插件汉化+监控+免TUN' } else { '社区最新汉化去重+监控+免TUN' }
      Write-Log "顶端监控插件 v$targetVer 安装并优化完成（$modeLabel）"
      return $true
    }
    $detail = ''
    if ($errText) { $detail = ($errText.Trim() -split "`r?`n" | Select-Object -First 2) -join ' ' }
    elseif ($outText) { $detail = ($outText.Trim() -split "`r?`n" | Select-Object -Last 2) -join ' ' }
    Write-Log "顶端监控插件安装失败（ExitCode=$($p.ExitCode)）：$detail" 'WARN'
    return $false
  } catch {
    Write-Log ("顶端监控插件安装异常：" + $_.Exception.Message) 'WARN'
    return $false
  } finally {
    if ($null -eq $oldNode) { Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue }
    else { $env:ELECTRON_RUN_AS_NODE = $oldNode }
    Remove-Item -LiteralPath $outFile -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $errFile -Force -ErrorAction SilentlyContinue
  }
}

function Invoke-StageScript {
  param([string[]]$Arguments)
  if (-not (Test-Path -LiteralPath $Exe)) { return $null }
  if (-not (Test-Path -LiteralPath $StageScript)) { return $null }
  $stamp = [guid]::NewGuid().ToString('N')
  $outFile = Join-Path $env:TEMP ("ag-stage-$stamp.out")
  $errFile = Join-Path $env:TEMP ("ag-stage-$stamp.err")
  $old = $env:ELECTRON_RUN_AS_NODE
  $oldHttpProxy = $env:HTTP_PROXY
  $oldHttpsProxy = $env:HTTPS_PROXY
  $px = Get-UnifiedProxyInfo
  if ($px.enabled -and $px.proxyUrl) {
    $env:HTTP_PROXY = $px.proxyUrl
    $env:HTTPS_PROXY = $px.proxyUrl
  } else {
    Remove-Item Env:HTTP_PROXY -ErrorAction SilentlyContinue
    Remove-Item Env:HTTPS_PROXY -ErrorAction SilentlyContinue
  }
  $env:ELECTRON_RUN_AS_NODE = '1'
  try {
    $parts = @('"' + $StageScript + '"')
    foreach ($a in $Arguments) {
      $s = [string]$a
      if ($s.StartsWith('--')) { $parts += $s }
      else { $parts += ('"' + $s + '"') }
    }
    $argLine = $parts -join ' '
    $p = Start-Process -FilePath $Exe -ArgumentList $argLine -NoNewWindow -Wait -PassThru -RedirectStandardOutput $outFile -RedirectStandardError $errFile
    $text = Get-Content -LiteralPath $outFile -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
    if (-not $text) { return $null }
    $last = ($text.Trim() -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -Last 1)
    return ($last | ConvertFrom-Json)
  } catch { return $null }
  finally {
    if ($null -eq $old) { Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue }
    else { $env:ELECTRON_RUN_AS_NODE = $old }
    if ($null -eq $oldHttpProxy) { Remove-Item Env:HTTP_PROXY -ErrorAction SilentlyContinue }
    else { $env:HTTP_PROXY = $oldHttpProxy }
    if ($null -eq $oldHttpsProxy) { Remove-Item Env:HTTPS_PROXY -ErrorAction SilentlyContinue }
    else { $env:HTTPS_PROXY = $oldHttpsProxy }
    Remove-Item -LiteralPath $outFile -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $errFile -Force -ErrorAction SilentlyContinue
  }
}

function Get-AppProcess {
  # Win32_Process lets us ignore the short-lived helper processes we spawn ourselves
  # (Antigravity.exe running with ELECTRON_RUN_AS_NODE to execute stage-localize.js or context-viewer cli.js).
  $list = Get-CimInstance Win32_Process -Filter "Name='Antigravity.exe'" -ErrorAction SilentlyContinue
  return $list | Where-Object {
    $_.ExecutablePath -and ($_.ExecutablePath -ieq $Exe) -and ($_.CommandLine -notlike '*stage-localize.js*') -and ($_.CommandLine -notlike '*cli.js*')
  }
}

function Test-InstallerRunning {
  $list = Get-Process -ErrorAction SilentlyContinue | Where-Object {
    (($_.ProcessName -like 'Antigravity*') -and $_.Path -and ($_.Path -notlike "$InstallDir*")) -or
    (($_.ProcessName -eq 'installer') -and $_.Path -and ($_.Path -like '*antigravity-updater*'))
  }
  return [bool]$list
}

function Load-State {
  if (-not (Test-Path -LiteralPath $StatePath)) { return }
  try {
    $raw = Get-Content -LiteralPath $StatePath -Raw -Encoding UTF8 | ConvertFrom-Json
    $State.appliedHash = $raw.appliedHash
    $State.appliedVersion = $raw.appliedVersion
    $State.waitingHash = $raw.waitingHash
    $State.restartHash = $raw.restartHash
    $State.restoredHash = $raw.restoredHash
    if ($raw.failed) {
      foreach ($p in $raw.failed.PSObject.Properties) {
        $State.failed[$p.Name] = $p.Value
      }
    }
  } catch {}
}

function Save-State {
  try {
    @{
      appliedHash = $State.appliedHash
      appliedVersion = $State.appliedVersion
      waitingHash = $State.waitingHash
      restartHash = $State.restartHash
      restoredHash = $State.restoredHash
      failed = $State.failed
      updatedAt = (Get-Date).ToString('o')
    } | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $StatePath -Encoding UTF8
  } catch {}
}

function Write-StatusFiles {
  $cp936 = [Text.Encoding]::GetEncoding(936)
  try {
    $arText = if ($Settings.autoRestartAfterLocalize) { '已开启' } else { '已关闭' }
    [IO.File]::WriteAllText($RestartStatusPath, $arText, $cp936)
  } catch {}
  try {
    $lmText = if ($Settings.localizationMode -eq 'plugin') { '纯插件内置汉化' } else { '社区最新+插件去重' }
    [IO.File]::WriteAllText($LocModeStatusPath, $lmText, $cp936)
  } catch {}
  try {
    $px = Get-UnifiedProxyInfo
    $pxText = if ($px.enabled) { "已开启 $($px.host):$($px.port)" } else { '未启用/直连' }
    [IO.File]::WriteAllText($ProxyStatusPath, $pxText, $cp936)
  } catch {}
  try {
    $fgText = '未同步'
    $cgNodeReady = Test-Path -LiteralPath (Join-Path $CodeGraphCurrent 'node.exe')
    $grReady = Test-Path -LiteralPath $GraphifyExe
    if (Test-Path -LiteralPath $ToolchainStatusPath) {
      $ts = Get-Content -LiteralPath $ToolchainStatusPath -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($ts -and $ts.codegraph -and $ts.codegraph.installed -and $ts.graphify -and $ts.graphify.installed) {
        $verTag = if ($ts.codegraph.version) { " (CG v$($ts.codegraph.version))" } else { '' }
        if ($ts.agForge -and $ts.agForge.strictValid) {
          $fgText = "已就绪$verTag"
        } else {
          $fgText = '工具已装/待校验'
        }
      } elseif ($cgNodeReady -and $grReady) {
        $fgText = '已安装/待体检'
      }
      if ($ts) {
        $hasPendingUpdates = $false
        foreach ($compKey in @('forgeHub', 'contextViewer', 'codegraph', 'graphify')) {
          $compNode = $ts.$compKey
          if ($compNode -and $compNode.updateAvailable) {
            $hasPendingUpdates = $true
            break
          }
        }
        if ($hasPendingUpdates) {
          $fgText = "$fgText (有新版)"
        }
      }
    } elseif ($cgNodeReady -and $grReady) {
      $fgText = '已安装/待体检'
    }
    [IO.File]::WriteAllText($ForgeStatusPath, $fgText, $cp936)
  } catch {}
}

function Write-RestartStatus {
  Write-StatusFiles
}

function Load-Settings {
  if (-not (Test-Path -LiteralPath $SettingsPath)) {
    Save-Settings
    return
  }
  try {
    $raw = Get-Content -LiteralPath $SettingsPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($null -ne $raw.autoRestartAfterLocalize) {
      $Settings.autoRestartAfterLocalize = [bool]$raw.autoRestartAfterLocalize
    }
    if ($raw.localizationMode -and ($raw.localizationMode -in @('community', 'plugin'))) {
      $Settings.localizationMode = [string]$raw.localizationMode
    }
  } catch {}
  Write-StatusFiles
}

function Save-Settings {
  try {
    @{
      autoRestartAfterLocalize = [bool]$Settings.autoRestartAfterLocalize
      localizationMode         = [string]$Settings.localizationMode
      updatedAt                = (Get-Date).ToString('o')
    } | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $SettingsPath -Encoding UTF8
  } catch {}
  Write-StatusFiles
}

function Get-MajorMinor {
  param([string]$Version)
  if (-not $Version) { return $null }
  $m = [regex]::Match($Version, '(\d+)\.(\d+)')
  if ($m.Success) { return "$($m.Groups[1].Value).$($m.Groups[2].Value)" }
  return $null
}

function Restore-ProxyFiles {
  # 以插件 modules.json / 系统代理作为免 TUN 配置源，动态同步底层 version.dll 与 config.json
  $px = Get-UnifiedProxyInfo
  $dllDst = Join-Path $InstallDir 'version.dll'
  $dllDisabled = Join-Path $InstallDir 'version.dll.disabled'
  $dllBak = Join-Path $ProxyBackup 'version.dll'
  $cfgDst = Join-Path $InstallDir 'config.json'
  $cfgBak = Join-Path $ProxyBackup 'config.json'

  if (-not $px.enabled) {
    if ((Test-Path -LiteralPath $dllDst) -and (-not (Get-AppProcess))) {
      try {
        Move-Item -LiteralPath $dllDst -Destination $dllDisabled -Force
        Write-Log '免TUN已关闭：已自动停用底层 version.dll（保留备份，重新开启时自动恢复）'
      } catch {}
    }
    return
  }

  # 免TUN开启：优先恢复 version.dll
  if (-not (Test-Path -LiteralPath $dllDst)) {
    if (Test-Path -LiteralPath $dllDisabled) {
      Move-Item -LiteralPath $dllDisabled -Destination $dllDst -Force
      Write-Log '已重新启用底层 version.dll（双层免TUN兜底）'
    } elseif (Test-Path -LiteralPath $dllBak) {
      Copy-Item -LiteralPath $dllBak -Destination $dllDst -Force
      Write-Log '已恢复缺失的 version.dll（双层免TUN兜底组件）'
    }
  }

  # 同步 config.json 端口、目标进程与防泄漏策略
  $cfgSrc = if (Test-Path -LiteralPath $cfgDst) { $cfgDst } elseif (Test-Path -LiteralPath $cfgBak) { $cfgBak } else { $null }
  if ($cfgSrc) {
    try {
      $cfgObj = Get-Content -LiteralPath $cfgSrc -Raw -Encoding UTF8 | ConvertFrom-Json
      $cfgChanged = (-not (Test-Path -LiteralPath $cfgDst))
      if ($cfgObj.proxy) {
        if ($cfgObj.proxy.host -ne $px.host) { $cfgObj.proxy.host = $px.host; $cfgChanged = $true }
        if ([int]$cfgObj.proxy.port -ne [int]$px.port) { $cfgObj.proxy.port = [int]$px.port; $cfgChanged = $true }
        if ($cfgObj.proxy.type -ne 'socks5') { $cfgObj.proxy.type = 'socks5'; $cfgChanged = $true }
      }
      if ($cfgObj.target_processes) {
        $tp = @($cfgObj.target_processes)
        foreach ($needed in @('language_server_windows', 'language_server.exe', 'Antigravity.exe', 'node.exe', 'agy.exe')) {
          if (-not ($tp -contains $needed)) { $tp += $needed; $cfgChanged = $true }
        }
        $cfgObj.target_processes = $tp
      }
      if ($cfgObj.proxy_rules) {
        if ($cfgObj.proxy_rules.udp_mode -ne 'block') { $cfgObj.proxy_rules.udp_mode = 'block'; $cfgChanged = $true }
        if ($cfgObj.proxy_rules.routing -and $cfgObj.proxy_rules.routing.use_default_private -ne $true) {
          $cfgObj.proxy_rules.routing.use_default_private = $true
          $cfgChanged = $true
        }
      }
      if ($cfgChanged) {
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        [IO.File]::WriteAllText($cfgDst, ($cfgObj | ConvertTo-Json -Depth 8), $utf8NoBom)
        Write-Log "已同步底层免TUN代理 config.json -> socks5://$($px.host):$($px.port)（UDP防泄漏+私网直连）"
      }
    } catch {
      if (-not (Test-Path -LiteralPath $cfgDst) -and (Test-Path -LiteralPath $cfgBak)) {
        Copy-Item -LiteralPath $cfgBak -Destination $cfgDst -Force
        Write-Log '已从备份恢复 config.json'
      }
    }
  }
}

function Repair-Shortcuts {
  # 放行 AG Forge 托管的零黑窗免 TUN 直启快捷方式；对普通快捷方式保留 GPU 防黑屏、语言与调试端口参数
  $args = '--disable-gpu --disable-gpu-compositing --lang=zh-CN --remote-debugging-port=0'
  $shell = New-Object -ComObject WScript.Shell
  $desktopDir = [Environment]::GetFolderPath('Desktop')
  if (-not $desktopDir) { $desktopDir = Join-Path $env:USERPROFILE 'Desktop' }
  $targets = @(
    (Join-Path $desktopDir 'Antigravity.lnk'),
    (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Antigravity.lnk')
  )
  foreach ($lnk in $targets) {
    if (-not (Test-Path -LiteralPath $lnk)) { continue }
    try {
      $s = $shell.CreateShortcut($lnk)
      if (([string]$s.Description -match 'ag-forge-managed-shortcut') -or ([string]$s.Arguments -match 'launch-windows(?:-silent\.vbs|\.mjs)')) {
        continue
      }
      if ($s.TargetPath -like '*Antigravity.exe' -and ($s.Arguments -ne $args)) {
        $s.Arguments = $args
        $s.Save()
        Write-Log "已优化快捷方式启动参数（保留 GPU 防黑屏与调试端口参数）：$lnk"
      }
    } catch {}
  }
  $startup = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\Antigravity maintenance.lnk'
  if (-not (Test-Path -LiteralPath $startup)) {
    try {
      $sup = Join-Path $PSScriptRoot 'guard-supervisor.ps1'
      $targetScript = if (Test-Path -LiteralPath $sup) { $sup } else { (Join-Path $MaintDir 'maintain.ps1') }
      $s = $shell.CreateShortcut($startup)
      $s.TargetPath = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
      $s.Arguments = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $targetScript + '"'
      $s.WorkingDirectory = $MaintDir
      $s.Save()
      Write-Log '已重建开机自启守护快捷方式'
    } catch {}
  }
}

function Test-FailureCooldown {
  param([string]$Hash)
  if (-not $State.failed.ContainsKey($Hash)) { return $false }
  $entry = $State.failed[$Hash]
  try {
    $t = [datetime]::Parse($entry.time)
    return ((Get-Date) - $t).TotalHours -lt 1
  } catch { return $false }
}

function Register-Failure {
  param([string]$Hash, [string]$Reason)
  $State.failed[$Hash] = @{ time = (Get-Date).ToString('o'); reason = $Reason }
  Save-State
  Write-Log "汉化暂存失败（$Hash）：$Reason" 'WARN'
}

function Invoke-Prepare {
  param([string]$Hash, [string]$Version)
  New-Item -ItemType Directory -Force -Path $StagedDir | Out-Null

  if ((Test-Path -LiteralPath $Staged) -and (Test-Path -LiteralPath $StagedMeta)) {
    try {
      $meta = Get-Content -LiteralPath $StagedMeta -Raw -Encoding UTF8 | ConvertFrom-Json
      $stagedHash = Get-Sha256 $Staged
      if ($meta.sourceSha256 -eq $Hash -and $meta.targetVersion -eq $Version -and $meta.stagedSha256 -eq $stagedHash) {
        if (Test-AsarLocalized $Staged) {
          Write-Log "复用已暂存的 v$Version 汉化包"
          return $true
        }
      }
    } catch {}
  }

  Write-Log "开始为 v$Version 生成汉化包（来源哈希 $Hash）"
  $res = Invoke-StageScript @('prepare', $Asar, $Staged, '--force')
  if (-not $res -or -not $res.ok) {
    $reason = 'stage-localize 未返回成功'
    if ($res -and $res.error) { $reason = [string]$res.error }
    Register-Failure $Hash $reason
    return $false
  }
  Write-Log "汉化包已生成：method=$($res.method) version=$($res.targetVersion) size=$($res.stagedSize)"
  return $true
}

function Invoke-ApplyStaged {
  param([string]$Hash, [string]$Version)
  if (Get-AppProcess) { return $false }
  $v = Invoke-StageScript @('verify-staged', $Asar, $Staged)
  if (-not $v -or -not $v.ok) {
    $reason = '暂存包校验未通过'
    if ($v -and $v.reason) { $reason = [string]$v.reason }
    Register-Failure $Hash $reason
    return $false
  }

  if (Test-Path -LiteralPath $Backup) {
    $bakInfo = Invoke-StageScript @('inspect', $Backup)
    $bakVer = $null; $bakLoc = $false
    if ($bakInfo) { $bakVer = $bakInfo.version; $bakLoc = [bool]$bakInfo.isLocalized }
    if ($bakLoc -or ($bakVer -ne $Version)) {
      $suffix = 'unknown'
      if ($bakVer) { $suffix = $bakVer }
      $archive = Join-Path $ResourcesDir ("app.asar.bak.$suffix." + (Get-Date).ToString('yyyyMMddHHmmss'))
      Move-Item -LiteralPath $Backup -Destination $archive -Force
      Write-Log "旧备份已归档：$archive"
    }
  }
  if (-not (Test-Path -LiteralPath $Backup)) {
    Copy-Item -LiteralPath $Asar -Destination $Backup -Force
    Write-Log "已备份官方原版 app.asar（v$Version）"
  }

  $tmp = "$Asar.replace-" + [guid]::NewGuid().ToString('N')
  Copy-Item -LiteralPath $Staged -Destination $tmp -Force
  $tmpHash = Get-Sha256 $tmp
  $meta = $null
  try { $meta = Get-Content -LiteralPath $StagedMeta -Raw -Encoding UTF8 | ConvertFrom-Json } catch {}
  if (-not $meta -or $tmpHash -ne $meta.stagedSha256) {
    Remove-Item -LiteralPath $tmp -Force
    Register-Failure $Hash '写入前哈希校验失败，已中止'
    return $false
  }
  if (Get-AppProcess) {
    Remove-Item -LiteralPath $tmp -Force
    return $false
  }
  Move-Item -LiteralPath $tmp -Destination $Asar -Force
  if (-not (Test-AsarLocalized $Asar)) {
    if (Test-Path -LiteralPath $Backup) { Copy-Item -LiteralPath $Backup -Destination $Asar -Force }
    Register-Failure $Hash '替换后未检测到汉化指纹，已回滚'
    return $false
  }
  Write-Log "已应用 v$Version 汉化包（原子替换完成，source=$Hash）"
  Remove-Item -LiteralPath $Staged -Force
  Remove-Item -LiteralPath $StagedMeta -Force

  # 汉化写入后紧接着叠加安装 antigravity-context-viewer（此时客户端已关闭，无文件锁）
  Invoke-InstallContextViewer -Force | Out-Null

  $State.appliedHash = Get-Sha256 $Asar
  $State.appliedVersion = $Version
  $State.waitingHash = $null
  $State.restoredHash = $null
  $State.failed.Remove($Hash) | Out-Null
  Save-State
  return $true
}

function Invoke-RestoreBackup {
  if (Get-AppProcess) { Write-Log '请先关闭 Antigravity 再还原官方原版' 'WARN'; return }
  if (-not (Test-Path -LiteralPath $Backup)) { Write-Log '没有可用的 app.asar.bak' 'WARN'; return }
  $curHash = Get-Sha256 $Asar
  if ($curHash -and (Test-OfficialChineseAsar $Asar $curHash)) {
    Write-Log '当前 app.asar 为官方内置中文版，禁止用旧汉化备份覆盖；如需英文请移除快捷方式的 --lang=zh-CN' 'WARN'
    return
  }
  Copy-Item -LiteralPath $Backup -Destination $Asar -Force
  $State.restoredHash = Get-Sha256 $Asar
  $State.appliedHash = $null
  $State.waitingHash = $null
  Save-State
  Write-Log '已从 app.asar.bak 还原官方英文原版（同时已移除汉化与顶端监控插件）'
}

function Invoke-RestartToApply {
  param([string]$Hash, [string]$Version)
  if (Test-InstallerRunning) { return $false }
  $v = Invoke-StageScript @('verify-staged', $Asar, $Staged)
  if (-not $v -or -not $v.ok) {
    Register-Failure $Hash '自动重启前校验暂存包失败'
    return $false
  }

  Write-Log "汉化包与监控插件已就绪，自动重启 Antigravity 以同步生效（v$Version），请稍候勿手动重开..."
  $State.restartHash = $Hash
  Save-State

  $app = Get-AppProcess
  if ($app) {
    foreach ($proc in $app) {
      try { (Get-Process -Id $proc.ProcessId -ErrorAction SilentlyContinue).CloseMainWindow() | Out-Null } catch {}
    }
    $deadline = (Get-Date).AddSeconds(15)
    while ((Get-AppProcess) -and ((Get-Date) -lt $deadline)) {
      Start-Sleep -Seconds 1
    }
    foreach ($proc in (Get-AppProcess)) {
      try { Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue } catch {}
    }
    $deadline2 = (Get-Date).AddSeconds(10)
    while ((Get-AppProcess) -and ((Get-Date) -lt $deadline2)) {
      Start-Sleep -Seconds 1
    }
  }
  if (Test-InstallerRunning) {
    Write-Log '检测到安装器仍在运行，取消本次自动重启' 'WARN'
    return $false
  }

  $applied = Invoke-ApplyStaged $Hash $Version

  if ($applied -and (Get-AppProcess)) {
    Write-Log '检测到写入期间 Antigravity 被提前打开，正在刷新重启以加载完整插件...'
    foreach ($proc in (Get-AppProcess)) {
      try { (Get-Process -Id $proc.ProcessId -ErrorAction SilentlyContinue).CloseMainWindow() | Out-Null } catch {}
    }
    $d3 = (Get-Date).AddSeconds(10)
    while ((Get-AppProcess) -and ((Get-Date) -lt $d3)) { Start-Sleep -Seconds 1 }
    foreach ($proc in (Get-AppProcess)) {
      try { Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue } catch {}
    }
    $d4 = (Get-Date).AddSeconds(5)
    while ((Get-AppProcess) -and ((Get-Date) -lt $d4)) { Start-Sleep -Seconds 1 }
  }

  Start-Process -FilePath $Exe -ArgumentList '--disable-gpu --disable-gpu-compositing --lang=zh-CN'
  if ($applied) {
    if (Test-AsarHasContextViewer $Asar) {
      Write-Log '已自动重启，汉化、顶端监控插件与免TUN代理已同步生效'
    } else {
      Write-Log '已自动重启并应用汉化，但监控插件未检测到，请执行选项 6 补装' 'WARN'
    }
  } else {
    Write-Log '自动重启后汉化未能应用，已重新以英文界面打开' 'WARN'
  }
  return $applied
}

function Invoke-ApplyPluginModeClean {
  param([string]$Hash, [string]$Version)
  if (-not (Test-AsarLocalized $Asar) -and -not (Test-AsarHasContextViewer $Asar)) {
    if (Test-Path -LiteralPath $Backup) {
      $bakInfo = Invoke-StageScript @('inspect', $Backup)
      if ($bakInfo -and (($bakInfo.isLocalized) -or ($bakInfo.version -ne $Version))) {
        $suffix = if ($bakInfo.version) { $bakInfo.version } else { 'unknown' }
        Move-Item -LiteralPath $Backup -Destination (Join-Path $ResourcesDir ("app.asar.bak.$suffix." + (Get-Date).ToString('yyyyMMddHHmmss'))) -Force
      }
    }
    if (-not (Test-Path -LiteralPath $Backup)) {
      Copy-Item -LiteralPath $Asar -Destination $Backup -Force
      Write-Log "已备份官方原版 app.asar（v$Version）"
    }
  } elseif ((Test-AsarLocalized $Asar) -and (Test-Path -LiteralPath $Backup) -and (-not (Get-AppProcess))) {
    $bakInfo = Invoke-StageScript @('inspect', $Backup)
    if ($bakInfo -and (-not $bakInfo.isLocalized) -and ($bakInfo.version -eq $Version)) {
      Copy-Item -LiteralPath $Backup -Destination $Asar -Force
      Write-Log "纯插件模式：已切回干净的 v$Version 官方基线以移除旧社区汉化"
    }
  }
  $ok = Invoke-InstallContextViewer -CheckUpdate:$UpdatePlugin -Force
  if ($ok) {
    $State.appliedHash = Get-Sha256 $Asar
    if ($Version) { $State.appliedVersion = $Version }
    $State.waitingHash = $null
    $State.restoredHash = $null
    Save-State
  }
  return $ok
}

function Invoke-Cycle {
  if (-not (Test-Path -LiteralPath $Asar)) { return }
  Load-Settings
  Sync-LiveRuntimeToMaint
  Optimize-UnifiedModulesConfig | Out-Null
  Restore-ProxyFiles
  Repair-Shortcuts
  Write-StatusFiles

  $hash = Get-Sha256 $Asar
  if (-not $hash) { return }

  if ($State.restoredHash -eq $hash -and -not ($Once -or $ApplyOnly)) { return }

  if (Test-OfficialChineseAsar $Asar $hash) {
    $hasCvOfficial = Test-AsarHasContextViewer $Asar
    if ((-not $hasCvOfficial) -or $UpdatePlugin) {
      Invoke-InstallContextViewer -CheckUpdate:$UpdatePlugin | Out-Null
      $hash = Get-Sha256 $Asar
    }
    if ($State.appliedHash -ne $hash) {
      $State.appliedHash = $hash
      $State.appliedVersion = (Get-Item -LiteralPath $Exe).VersionInfo.ProductVersion
      $State.waitingHash = $null
      $State.restoredHash = $null
      Save-State
      Write-Log "检测到官方内置中文（$($State.appliedVersion)），跳过第三方汉化，已核验顶端监控插件与免TUN"
    }
    return
  }

  if ($LastSeenHash -eq $hash) {
    $stableSeconds = ((Get-Date) - $LastSeenAt).TotalSeconds
  } else {
    $LastSeenHash = $hash
    $LastSeenAt = Get-Date
    $stableSeconds = 0
  }

  $localized = Test-AsarLocalized $Asar
  $hasCv = Test-AsarHasContextViewer $Asar
  $hasDupZh = Test-AsarHasDuplicateChinese $Asar
  $hasPluginZh = Test-AsarHasPluginChinese $Asar

  # 路径 A：纯插件内置汉化模式（零外部 npm 依赖，由 antigravity-context-viewer 接管）
  if ($Settings.localizationMode -eq 'plugin') {
    if ($State.appliedHash -eq $hash -and $hasCv -and $hasPluginZh -and (-not $localized)) {
      if ($UpdatePlugin) {
        $beforeHash = $hash
        Invoke-InstallContextViewer -CheckUpdate | Out-Null
        $afterHash = Get-Sha256 $Asar
        if ($afterHash -and $afterHash -ne $beforeHash) {
          $State.appliedHash = $afterHash
          Save-State
          if (Get-AppProcess) { Write-Log '监控插件已更新并优化，请完全退出并重启 Antigravity 生效' }
        }
        Test-ProxyConnectivity
      } elseif ($VerboseConsole) {
        Write-Log "当前纯插件汉化、顶端监控与免TUN状态均正常（v$($State.appliedVersion)）"
      }
      return
    }
    if (Test-InstallerRunning) { return }
    if ($stableSeconds -lt 60 -and -not ($Once -or $ApplyOnly)) { return }
    $info = Invoke-StageScript @('inspect', $Asar)
    $version = if ($info -and $info.version) { [string]$info.version } else { (Get-Item -LiteralPath $Exe).VersionInfo.ProductVersion }
    $beforeHash = $hash
    $ok = Invoke-ApplyPluginModeClean $hash $version
    $afterHash = Get-Sha256 $Asar
    if ($UpdatePlugin -or $VerboseConsole) { Test-ProxyConnectivity }
    if ($ok -and $afterHash -and ($afterHash -ne $beforeHash) -and (Get-AppProcess)) {
      if ($Settings.autoRestartAfterLocalize -and ($State.restartHash -ne $hash)) {
        Write-Log "纯插件模式已写入完成，正在自动重启 Antigravity 使汉化、监控与免TUN同步生效（v$version）..."
        $State.restartHash = $hash
        Save-State
        foreach ($proc in (Get-AppProcess)) {
          try { (Get-Process -Id $proc.ProcessId -ErrorAction SilentlyContinue).CloseMainWindow() | Out-Null } catch {}
        }
        $dl = (Get-Date).AddSeconds(12)
        while ((Get-AppProcess) -and ((Get-Date) -lt $dl)) { Start-Sleep -Seconds 1 }
        foreach ($proc in (Get-AppProcess)) {
          try { Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue } catch {}
        }
        Start-Sleep -Seconds 1
        Start-Process -FilePath $Exe -ArgumentList '--disable-gpu --disable-gpu-compositing --lang=zh-CN'
        Write-Log '已自动重启，纯插件汉化、顶端监控与免TUN已生效'
      } else {
        Write-Log '纯插件模式已写入磁盘，请完全退出并重启 Antigravity 生效'
      }
    }
    return
  }

  # 路径 B：社区最新汉化 + 插件核心监控/免TUN（自动去重关闭插件重复宿主汉化）
  if ($State.appliedHash -eq $hash -and $localized -and $hasCv -and (-not $hasDupZh)) {
    if ($UpdatePlugin) {
      $beforeHash = $hash
      Invoke-InstallContextViewer -CheckUpdate | Out-Null
      $afterHash = Get-Sha256 $Asar
      if ($afterHash -and $afterHash -ne $beforeHash) {
        $State.appliedHash = $afterHash
        Save-State
        if (Get-AppProcess) {
          Write-Log '监控插件已更新并完成优化，请完全退出并重启 Antigravity 使新版本生效'
        }
      }
      Test-ProxyConnectivity
    } elseif ($VerboseConsole) {
      Write-Log "当前汉化（单引擎去重）、顶端监控插件与免TUN均已生效且状态正常（v$($State.appliedVersion)）"
    }
    return
  }

  $version = $null
  if ($script:InfoHash -ne $hash) {
    $info = Invoke-StageScript @('inspect', $Asar)
    $script:InfoHash = $hash
    $script:InfoVersion = $null
    if ($info -and $info.version) { $script:InfoVersion = [string]$info.version }
  }
  $version = $script:InfoVersion

  if ($localized -and $version) {
    $exeVer = (Get-Item -LiteralPath $Exe).VersionInfo.ProductVersion
    $asarMM = Get-MajorMinor $version
    $exeMM = Get-MajorMinor $exeVer
    if ($asarMM -and $exeMM -and $asarMM -ne $exeMM) {
      Write-Log "检测到版本错配：客户端 exe=$exeVer / app.asar=$version" 'WARN'
      if (Test-Path -LiteralPath $Backup) {
        $bakInfo = Invoke-StageScript @('inspect', $Backup)
        if ($bakInfo -and $bakInfo.version -and (Get-MajorMinor $bakInfo.version) -eq $exeMM) {
          if (-not (Get-AppProcess)) {
            Copy-Item -LiteralPath $Backup -Destination $Asar -Force
            Write-Log "已自动回滚到官方原版 app.asar（v$($bakInfo.version)）以避免白屏"
            return
          }
        }
      }
      return
    }
  }

  if ($localized) {
    if ((-not $hasCv) -or $hasDupZh -or $UpdatePlugin) {
      $beforeHash = $hash
      $cvOk = Invoke-InstallContextViewer -CheckUpdate:$UpdatePlugin
      $afterHash = Get-Sha256 $Asar
      if ($cvOk -and $afterHash) {
        $State.appliedHash = $afterHash
        if ($version) { $State.appliedVersion = $version }
        $State.restoredHash = $null
        Save-State
        if ($afterHash -ne $beforeHash -and (Get-AppProcess)) {
          Write-Log '已完成监控插件安装与汉化/免TUN去重优化，请完全退出并重启 Antigravity 生效'
        }
      }
      if ($UpdatePlugin -or $VerboseConsole) { Test-ProxyConnectivity }
    } else {
      $State.appliedHash = $hash
      if ($version) { $State.appliedVersion = $version }
      Save-State
      if ($VerboseConsole) {
        Write-Log "当前社区最新汉化（v$version）、顶端监控插件与免TUN均已优化就绪"
        Test-ProxyConnectivity
      }
    }
    return
  }

  if (Test-InstallerRunning) { return }
  if ($stableSeconds -lt 60 -and -not ($Once -or $ApplyOnly)) { return }
  if (Test-FailureCooldown $hash) { return }

  if ($ApplyOnly) {
    Invoke-ApplyStaged $hash $version | Out-Null
    return
  }

  if (-not $version) {
    Register-Failure $hash '无法读取 app.asar 内部版本号'
    return
  }

  if ($UpdatePlugin) {
    Update-ContextViewerFromGitHub | Out-Null
  }

  if (-not (Invoke-Prepare $hash $version)) { return }

  if (Get-AppProcess) {
    if ($Settings.autoRestartAfterLocalize -and ($State.restartHash -ne $hash)) {
      Invoke-RestartToApply $hash $version | Out-Null
      return
    }
    if ($State.waitingHash -ne $hash) {
      Write-Log "v$version 汉化包已就绪，将在 Antigravity 关闭后自动应用汉化与顶端监控插件"
      $State.waitingHash = $hash
      Save-State
    }
    return
  }
  Invoke-ApplyStaged $hash $version | Out-Null
}

function Disable-KnownBadSwarm {
  $flag = Join-Path $PSScriptRoot 'disable-swarm.flag'
  if (-not (Test-Path -LiteralPath $flag)) { return }
  $plugins = Join-Path $env:USERPROFILE '.gemini\antigravity\builtin\plugins'
  $swarm = Join-Path $plugins 'swarm'
  if (-not (Test-Path -LiteralPath $swarm)) { return }
  $disabled = Join-Path $plugins ('swarm.disabled.' + (Get-Date -Format 'yyyyMMddHHmmss'))
  try {
    Move-Item -LiteralPath $swarm -Destination $disabled
    Write-Log "检测到 Swarm 插件被更新恢复，已再次禁用：$disabled"
  } catch {
    Write-Log ("禁用 Swarm 插件失败：" + $_.Exception.Message) 'ERROR'
  }
}

function Get-RemoteGitHubLatestTag {
  param([string]$LatestUrl)
  $proxies = Get-EffectiveCurlProxies
  foreach ($px in $proxies) {
    $args = @('-s', '-I', '-L', '--connect-timeout', '8', '--max-time', '15', '-o', 'NUL', '-w', '%{http_code} %{url_effective}')
    if ($px) { $args += @('--proxy', $px) }
    $args += $LatestUrl
    try {
      $res = (& $CurlExe @args 2>$null) -join ' '
      if ($res -match '^200\s+.*/releases/tag/(v?(\d+\.\d+\.\d+))') {
        return @{ tag = $Matches[1]; version = $Matches[2] }
      }
    } catch {}
  }
  return $null
}

function Add-UserPathEntry {
  param([string]$Dir)
  if (-not $Dir) { return $false }
  $norm = $Dir.Trim().TrimEnd('\')
  if (-not $norm) { return $false }
  try {
    $cur = [Environment]::GetEnvironmentVariable('Path', 'User')
    $parts = @()
    if ($cur) {
      $parts = @($cur -split ';' | Where-Object { $_.Trim() } | ForEach-Object { $_.Trim() })
    }
    foreach ($p in $parts) {
      if ($p.TrimEnd('\') -ieq $norm) { return $false }
    }
    $newPath = if ($parts.Count -gt 0) { ($parts + $norm) -join ';' } else { $norm }
    [Environment]::SetEnvironmentVariable('Path', $newPath, 'User')
    if (-not (($env:Path -split ';' | ForEach-Object { $_.Trim().TrimEnd('\') }) -contains $norm)) {
      $env:Path = ($env:Path.TrimEnd(';') + ';' + $norm)
    }
    Write-Log "已将纯 ASCII 工具目录加入用户 PATH：$norm"
    return $true
  } catch {
    Write-Log ("更新用户 PATH 失败：" + $_.Exception.Message) 'WARN'
    return $false
  }
}

function Install-CodeGraphFilesSafe {
  param([string]$Stage, [string]$Dest)
  $ErrorActionPreference = 'Stop'
  $stageDir = (Resolve-Path -LiteralPath $Stage).ProviderPath.TrimEnd('\')
  foreach ($need in @('node.exe', 'bin\codegraph.cmd')) {
    if (-not (Test-Path -LiteralPath (Join-Path $stageDir $need))) {
      throw "CodeGraph 解压包不完整（缺少 $need），未更改现有安装"
    }
  }
  $token = [guid]::NewGuid().ToString('N').Substring(0, 8)
  $asideName = '\.old-[0-9a-f]{8,32}$'
  $files = @{}
  $dirs = @{}
  foreach ($i in @(Get-ChildItem -LiteralPath $stageDir -Recurse -Force)) {
    $rel = $i.FullName.Substring($stageDir.Length)
    if ($i.PSIsContainer) { $dirs[$rel] = $true } else { $files[$rel] = $true }
  }
  $undo = New-Object System.Collections.ArrayList
  function Move-Logged([string]$From, [string]$To) {
    [IO.File]::Move($From, $To)
    [void]$undo.Add(@($From, $To))
  }
  function Undo-Logged {
    $lost = 0
    for ($n = $undo.Count - 1; $n -ge 0; $n--) {
      $u = $undo[$n]
      try {
        if ($u.Count -eq 2) { [IO.File]::Move($u[1], $u[0]) }
        else { [IO.Directory]::Delete($u[0]) }
      } catch {
        if ($u.Count -eq 2) { $lost++ }
      }
    }
    $undo.Clear()
    return $lost
  }
  $done = $false
  $at = $Dest
  try {
    if (-not (Test-Path -LiteralPath $Dest)) {
      [void][IO.Directory]::CreateDirectory($Dest)
      [void]$undo.Add(@($Dest))
    }
    $destDir = (Resolve-Path -LiteralPath $Dest).ProviderPath.TrimEnd('\')
    foreach ($f in @(Get-ChildItem -LiteralPath $destDir -Recurse -Force -File)) {
      if (-not $files.ContainsKey($f.FullName.Substring($destDir.Length)) -and $f.Name -notmatch $asideName) {
        $at = $f.FullName
        Move-Logged $at "$at.old-$token"
      }
    }
    foreach ($rel in @($dirs.Keys | Sort-Object Length)) {
      $at = $destDir + $rel
      if (-not [IO.Directory]::Exists($at)) {
        [void][IO.Directory]::CreateDirectory($at)
        [void]$undo.Add(@($at))
      }
    }
    foreach ($rel in @($files.Keys)) {
      $at = $destDir + $rel
      if ([IO.File]::Exists($at)) { Move-Logged $at "$at.old-$token" }
      Move-Logged ($stageDir + $rel) $at
    }
    $done = $true
  } catch {
    $x = $_.Exception
    while ($x.InnerException) { $x = $x.InnerException }
    $lost = Undo-Logged
    $msg = "替换 $at 失败（$($x.Message)）"
    if ($lost -gt 0) {
      $msg += "；$lost 个文件无法自动回滚，请在空闲时重跑选项 9 修复"
    } else {
      $msg += "；已回滚，现有 CodeGraph 仍可继续工作"
    }
    throw (New-Object System.Exception($msg))
  } finally {
    if (-not $done) { [void](Undo-Logged) }
  }
  foreach ($f in @(Get-ChildItem -LiteralPath $destDir -Recurse -Force -File -ErrorAction SilentlyContinue)) {
    if ($f.Name -match $asideName) { try { [IO.File]::Delete($f.FullName) } catch {} }
  }
  foreach ($d in @(Get-ChildItem -LiteralPath $destDir -Recurse -Force -Directory -ErrorAction SilentlyContinue | Sort-Object { $_.FullName.Length } -Descending)) {
    if (-not $dirs.ContainsKey($d.FullName.Substring($destDir.Length))) {
      try { [IO.Directory]::Delete($d.FullName) } catch {}
    }
  }
}

function Get-InstalledCodeGraphInfo {
  $nodeExe = Join-Path $CodeGraphCurrent 'node.exe'
  $cmdExe = Join-Path $CodeGraphCurrent 'bin\codegraph.cmd'
  $cliJs = Join-Path $CodeGraphCurrent 'lib\dist\bin\codegraph.js'
  if (-not (Test-Path -LiteralPath $cliJs) -and (Test-Path -LiteralPath $cmdExe)) {
    try {
      $cmdText = Get-Content -LiteralPath $cmdExe -Raw -Encoding UTF8
      if ($cmdText -match '([^"\s]+\.js)"?') {
        $cand = $Matches[1] -replace '%~dp0', (Join-Path $CodeGraphCurrent 'bin\')
        $cand = $cand -replace '\.\.\\', ''
        $resolved = Join-Path $CodeGraphCurrent $cand.TrimStart('\')
        if (Test-Path -LiteralPath $resolved) { $cliJs = $resolved }
      }
    } catch {}
  }
  $ver = $null
  foreach ($pkg in @((Join-Path $CodeGraphCurrent 'lib\package.json'), (Join-Path $CodeGraphCurrent 'package.json'))) {
    if (Test-Path -LiteralPath $pkg) {
      try {
        $pObj = Get-Content -LiteralPath $pkg -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($pObj -and $pObj.version) { $ver = ([string]$pObj.version).Trim(); break }
      } catch {}
    }
  }
  $installed = (Test-Path -LiteralPath $nodeExe) -and (Test-Path -LiteralPath $cmdExe)
  return @{
    installed = $installed
    version   = $ver
    nodeExe   = $nodeExe
    cmdExe    = $cmdExe
    cliJs     = $cliJs
    binDir    = (Join-Path $CodeGraphCurrent 'bin')
  }
}

function Get-InstalledForgeHubVersion {
  $manifestPath = Join-Path $ForgePluginDir 'plugin.json'
  if (Test-Path -LiteralPath $manifestPath) {
    try {
      $p = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($p -and $p.version) {
        return (([string]$p.version).Trim() -replace '^[vV]', '')
      }
    } catch {}
  }
  return $ForgeHubScriptVersion
}

function Sync-ForgeHubRelease {
  $localVer = Get-InstalledForgeHubVersion
  $remote = Get-RemoteGitHubLatestTag -LatestUrl $ForgeHubLatestUrl
  if (-not $remote) {
    Write-Log "Antigravity Forge Hub GitHub 最新版检查失败（本地 v$localVer）" 'WARN'
    $res = @{
      ok              = $true
      installed       = $true
      version         = $localVer
      latestVersion   = $null
      updateAvailable = $false
      updated         = $false
      userSkipped     = $false
      releaseUrl      = "$ForgeHubRepoUrl/releases"
      error           = 'remote-check-failed'
    }
    Update-ToolchainStatusSection -Key 'forgeHub' -Value $res
    return $res
  }

  $remoteTag = [string]$remote.tag
  $remoteVer = [string]$remote.version
  $releaseUrl = "$ForgeHubRepoUrl/releases/tag/$remoteTag"
  $hasNewer = (Compare-SemVer $remoteVer $localVer) -gt 0
  if (-not $hasNewer) {
    Write-Log "Antigravity Forge Hub 已是 GitHub 最新版本（v$localVer）"
    $res = @{
      ok              = $true
      installed       = $true
      version         = $localVer
      latestVersion   = $remoteVer
      updateAvailable = $false
      updated         = $false
      userSkipped     = $false
      releaseUrl      = $releaseUrl
    }
    Update-ToolchainStatusSection -Key 'forgeHub' -Value $res
    return $res
  }

  $confirmed = Confirm-GitHubReleaseUpdate `
    -ComponentKey 'forgeHub' `
    -ComponentName 'Antigravity Forge Hub (ag-forge 插件与维护套件)' `
    -CurrentVersion $localVer `
    -LatestVersion $remoteVer `
    -ReleaseUrl $releaseUrl
  if (-not $confirmed) {
    $res = @{
      ok              = $true
      installed       = $true
      version         = $localVer
      latestVersion   = $remoteVer
      updateAvailable = $true
      updated         = $false
      userSkipped     = (-not $CheckUpdatesOnly)
      releaseUrl      = $releaseUrl
    }
    Update-ToolchainStatusSection -Key 'forgeHub' -Value $res
    return $res
  }

  $stamp = [guid]::NewGuid().ToString('N').Substring(0, 8)
  $zipUrl = "$ForgeHubArchiveBase/$remoteTag.zip"
  $zipFile = Join-Path $env:TEMP "ag-hub-$stamp.zip"
  $extractTmp = Join-Path $env:TEMP "ag-hub-ext-$stamp"
  $updated = $false
  $errMsg = $null
  try {
    Write-Log "正在从 GitHub 下载 Antigravity Forge Hub $remoteTag（$zipUrl）..."
    if (-not (Invoke-CurlDownload -Url $zipUrl -OutFile $zipFile -TimeoutSec 120)) {
      $errMsg = "下载 Antigravity Forge Hub $remoteTag 失败"
      Write-Log $errMsg 'WARN'
    } else {
      Expand-Archive -LiteralPath $zipFile -DestinationPath $extractTmp -Force
      $repoStage = $null
      $candidates = @($extractTmp) + @(Get-ChildItem -LiteralPath $extractTmp -Directory -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FullName)
      foreach ($cand in $candidates) {
        $candInstall = Join-Path $cand 'install.ps1'
        $candManifest = Join-Path $cand 'plugins\ag-forge\plugin.json'
        if ((Test-Path -LiteralPath $candInstall) -and (Test-Path -LiteralPath $candManifest)) {
          $repoStage = $cand
          break
        }
      }
      if (-not $repoStage) {
        $errMsg = "Antigravity Forge Hub $remoteTag 解压包缺少 install.ps1 或 plugin.json，已中止自更新"
        Write-Log $errMsg 'WARN'
      } else {
        $manifestObj = Get-Content -LiteralPath (Join-Path $repoStage 'plugins\ag-forge\plugin.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        if (-not $manifestObj -or $manifestObj.name -ne 'ag-forge') {
          $errMsg = "Antigravity Forge Hub $remoteTag plugin.json 校验失败，已中止自更新"
          Write-Log $errMsg 'WARN'
        } else {
          $instScript = Join-Path $repoStage 'install.ps1'
          $psExe = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
          $pInst = Start-Process -FilePath $psExe -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $instScript, '-SkipToolchainSync') -NoNewWindow -Wait -PassThru
          if ($pInst.ExitCode -eq 0) {
            $updated = $true
            Write-Log "Antigravity Forge Hub 已从 GitHub 更新至 $remoteTag（后续建议重启客户端使新插件完整生效）"
          } else {
            $errMsg = "Antigravity Forge Hub $remoteTag 安装脚本退出码 $($pInst.ExitCode)"
            Write-Log $errMsg 'WARN'
          }
        }
      }
    }
  } catch {
    $errMsg = "Antigravity Forge Hub 自更新异常：" + $_.Exception.Message
    Write-Log $errMsg 'WARN'
  } finally {
    Remove-Item -LiteralPath $zipFile -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $extractTmp -Recurse -Force -ErrorAction SilentlyContinue
  }

  $finalVer = Get-InstalledForgeHubVersion
  $res = @{
    ok              = [bool]($updated -or (-not $errMsg))
    installed       = $true
    version         = $finalVer
    latestVersion   = $remoteVer
    updateAvailable = (-not $updated)
    updated         = $updated
    userSkipped     = $false
    releaseUrl      = $releaseUrl
  }
  if ($errMsg) { $res['error'] = $errMsg }
  Update-ToolchainStatusSection -Key 'forgeHub' -Value $res
  return $res
}

function Sync-CodeGraphToolchain {
  try {
    New-Item -ItemType Directory -Force -Path $ToolsRoot | Out-Null
    New-Item -ItemType Directory -Force -Path $CodeGraphRoot | Out-Null
    New-Item -ItemType Directory -Force -Path $UvBinDir | Out-Null
  } catch {
    Write-Log ("创建纯 ASCII 工具目录失败：" + $_.Exception.Message) 'WARN'
    return @{ ok = $false; installed = $false; version = $null; latestVersion = $null; updateAvailable = $false; userSkipped = $false; releaseUrl = "$CodeGraphRepoUrl/releases"; updated = $false; error = $_.Exception.Message }
  }

  $local = Get-InstalledCodeGraphInfo
  $localVer = if ($local.version) { $local.version } else { '0.0.0' }
  $remote = Get-RemoteGitHubLatestTag -LatestUrl $CodeGraphLatestUrl
  $latestVer = if ($remote) { $remote.version } else { $null }
  $releaseUrl = if ($remote) { "$CodeGraphRepoUrl/releases/tag/$($remote.tag)" } else { "$CodeGraphRepoUrl/releases" }
  $hasRemoteNewer = ($null -ne $remote) -and ((Compare-SemVer $remote.version $localVer) -gt 0)

  $updated = $false
  $shouldDownload = $false
  $updateAvailable = $false
  $userSkipped = $false

  if (-not $local.installed) {
    if ($CheckUpdatesOnly) {
      $updateAvailable = ($null -ne $remote)
      Write-Log "CodeGraph 尚未在本地安装（GitHub 最新版 v$latestVer，仅检查模式不下载）：$releaseUrl"
    } else {
      $shouldDownload = $true
    }
  } elseif ($hasRemoteNewer) {
    $updateAvailable = $true
    $confirmed = Confirm-GitHubReleaseUpdate `
      -ComponentKey 'codegraph' `
      -ComponentName 'CodeGraph (代码图谱 MCP 与 CLI)' `
      -CurrentVersion $localVer `
      -LatestVersion $remote.version `
      -ReleaseUrl $releaseUrl
    if ($confirmed) {
      $shouldDownload = $true
    } else {
      $userSkipped = (-not $CheckUpdatesOnly)
    }
  } elseif ($remote) {
    Write-Log "CodeGraph 已是 GitHub 最新版本（v$localVer）"
  } else {
    Write-Log "CodeGraph GitHub 最新版检查失败（本地 installed=$($local.installed) v$localVer）" 'WARN'
  }

  if ($shouldDownload) {
    $targetTag = if ($remote) { $remote.tag } else { $null }
    if (-not $targetTag) {
      Write-Log "CodeGraph GitHub 最新版检查失败（本地 installed=$($local.installed) v$localVer）" 'WARN'
    } else {
      $arch = 'x64'
      try {
        if ([System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString() -ieq 'Arm64') { $arch = 'arm64' }
      } catch {}
      if ($env:PROCESSOR_ARCHITECTURE -ieq 'ARM64') { $arch = 'arm64' }

      $zipName = "codegraph-win32-$arch.zip"
      $zipUrl = "$CodeGraphDownloadBase/$targetTag/$zipName"
      $sumUrl = "$CodeGraphDownloadBase/$targetTag/SHA256SUMS"
      $stamp = [guid]::NewGuid().ToString('N').Substring(0, 8)
      $zipFile = Join-Path $env:TEMP "ag-cg-$stamp.zip"
      $sumFile = Join-Path $env:TEMP "ag-cg-sum-$stamp.txt"
      $stageDir = Join-Path $CodeGraphRoot ".staging-$stamp"

      try {
        Write-Log "正在从 GitHub 下载 CodeGraph $targetTag（$zipName）..."
        if (-not (Invoke-CurlDownload -Url $zipUrl -OutFile $zipFile -TimeoutSec 240)) {
          Write-Log "下载 CodeGraph $targetTag 失败" 'WARN'
        } elseif (-not (Invoke-CurlDownload -Url $sumUrl -OutFile $sumFile -TimeoutSec 20)) {
          Write-Log "下载 CodeGraph SHA256SUMS 失败，拒绝覆盖安装" 'WARN'
        } else {
          $actualSha = Get-Sha256 $zipFile
          $sumLines = Get-Content -LiteralPath $sumFile -Encoding UTF8
          $matchedLine = $sumLines | Where-Object { $_ -match [regex]::Escape($zipName) } | Select-Object -First 1
          if (-not ($actualSha -and $matchedLine -and $matchedLine.ToLower().StartsWith($actualSha))) {
            Write-Log "CodeGraph $targetTag SHA-256 校验失败，已中止安装" 'WARN'
          } else {
            New-Item -ItemType Directory -Force -Path $stageDir | Out-Null
            Expand-Archive -LiteralPath $zipFile -DestinationPath $stageDir -Force
            $inner = Join-Path $stageDir "codegraph-win32-$arch"
            $srcStage = if (Test-Path -LiteralPath (Join-Path $inner 'node.exe')) { $inner } else { $stageDir }
            Install-CodeGraphFilesSafe -Stage $srcStage -Dest $CodeGraphCurrent
            $updated = $true
            $updateAvailable = $false
            $userSkipped = $false
            Write-Log "CodeGraph $targetTag 安装/更新完成（SHA-256 校验通过，rename-aside 安全切换）"
          }
        }
      } catch {
        Write-Log ("CodeGraph 安装异常：" + $_.Exception.Message) 'WARN'
      } finally {
        Remove-Item -LiteralPath $zipFile -Force -ErrorAction SilentlyContinue
        Remove-Item -LiteralPath $sumFile -Force -ErrorAction SilentlyContinue
        Remove-Item -LiteralPath $stageDir -Recurse -Force -ErrorAction SilentlyContinue
      }
    }
  }

  $final = Get-InstalledCodeGraphInfo
  if ($final.installed -and -not $CheckUpdatesOnly) {
    Add-UserPathEntry $final.binDir | Out-Null
    Add-UserPathEntry $UvBinDir | Out-Null
    if (Test-Path -LiteralPath $final.cliJs) {
      $oldTel = $env:CODEGRAPH_TELEMETRY
      $env:CODEGRAPH_TELEMETRY = '0'
      $telErr = Join-Path $env:TEMP ("ag-cg-tel-" + [guid]::NewGuid().ToString('N') + '.tmp')
      try {
        $pTel = Start-Process -FilePath $final.nodeExe -ArgumentList @('--liftoff-only', '--disable-warning=ExperimentalWarning', '--max-semi-space-size=16', $final.cliJs, 'telemetry', 'off') -NoNewWindow -Wait -PassThru -RedirectStandardOutput $telErr -RedirectStandardError $telErr
        if ($pTel.ExitCode -eq 0 -and $updated) {
          Write-Log '已关闭 CodeGraph 匿名遥测（telemetry off + CODEGRAPH_TELEMETRY=0）'
        }
      } catch {}
      finally {
        if ($null -eq $oldTel) { Remove-Item Env:CODEGRAPH_TELEMETRY -ErrorAction SilentlyContinue }
        else { $env:CODEGRAPH_TELEMETRY = $oldTel }
        Remove-Item -LiteralPath $telErr -Force -ErrorAction SilentlyContinue
      }
    }
  }

  return @{
    ok              = [bool]$final.installed
    installed       = [bool]$final.installed
    version         = $final.version
    latestVersion   = $latestVer
    updateAvailable = $updateAvailable
    userSkipped     = $userSkipped
    releaseUrl      = $releaseUrl
    nodeExe         = $final.nodeExe
    cliJs           = $final.cliJs
    binDir          = $final.binDir
    updated         = $updated
  }
}

function Get-InstalledGraphifyVersion {
  if (-not (Test-Path -LiteralPath $GraphifyExe)) { return $null }
  $sitePkgs = Join-Path $UvToolsDir 'graphifyy\Lib\site-packages'
  if (Test-Path -LiteralPath $sitePkgs) {
    $metaFile = Get-ChildItem -LiteralPath $sitePkgs -Filter 'METADATA' -Recurse -Depth 2 -ErrorAction SilentlyContinue |
      Where-Object { $_.Directory.Name -like 'graphifyy-*.dist-info' } | Select-Object -First 1
    if ($metaFile) {
      $metaText = Get-Content -LiteralPath $metaFile.FullName -Encoding UTF8 -ErrorAction SilentlyContinue
      foreach ($line in $metaText) {
        if ($line -match '^Version:\s*(.+)$') { return $Matches[1].Trim() }
      }
    }
  }
  return $null
}

function Get-RemoteGraphifyRelease {
  $gh = Get-RemoteGitHubLatestTag -LatestUrl $GraphifyLatestUrl
  if ($gh) {
    return @{
      version    = [string]$gh.version
      tag        = [string]$gh.tag
      releaseUrl = "$GraphifyRepoUrl/releases/tag/$($gh.tag)"
      source     = 'github'
    }
  }
  $stamp = [guid]::NewGuid().ToString('N').Substring(0, 8)
  $pypiFile = Join-Path $env:TEMP "ag-gr-pypi-$stamp.json"
  try {
    if (Invoke-CurlDownload -Url $GraphifyPypiUrl -OutFile $pypiFile -TimeoutSec 15) {
      $raw = Get-Content -LiteralPath $pypiFile -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($raw -and $raw.info -and $raw.info.version) {
        $ver = ([string]$raw.info.version).Trim() -replace '^[vV]', ''
        return @{
          version    = $ver
          tag        = "v$ver"
          releaseUrl = "$GraphifyRepoUrl/releases"
          source     = 'pypi'
        }
      }
    }
  } catch {}
  finally {
    Remove-Item -LiteralPath $pypiFile -Force -ErrorAction SilentlyContinue
  }
  return $null
}

function Sync-GraphifyToolchain {
  try {
    New-Item -ItemType Directory -Force -Path $ToolsRoot, $UvToolsDir, $UvBinDir, $UvPythonDir | Out-Null
  } catch {
    Write-Log ("创建 Graphify 纯 ASCII 目录失败：" + $_.Exception.Message) 'WARN'
    return @{ ok = $false; installed = $false; version = $null; latestVersion = $null; updateAvailable = $false; userSkipped = $false; releaseUrl = "$GraphifyRepoUrl/releases"; updated = $false; exePath = $GraphifyExe; extras = @('chinese', 'sql', 'pdf'); clustering = 'louvain' }
  }

  $installedBefore = Test-Path -LiteralPath $GraphifyExe
  $localVer = Get-InstalledGraphifyVersion
  $cmpLocal = if ($localVer) { $localVer } else { '0.0.0' }
  $remote = Get-RemoteGraphifyRelease
  $latestVer = if ($remote) { $remote.version } else { $null }
  $releaseUrl = if ($remote) { $remote.releaseUrl } else { "$GraphifyRepoUrl/releases" }
  $hasRemoteNewer = ($null -ne $remote) -and $remote.version -and ((Compare-SemVer $remote.version $cmpLocal) -gt 0)

  $shouldRunUv = $false
  $updated = $false
  $updateAvailable = $false
  $userSkipped = $false

  if (-not $installedBefore) {
    if ($CheckUpdatesOnly) {
      $updateAvailable = ($null -ne $remote)
      Write-Log "Graphify 尚未在本地安装（远程最新版 v$latestVer，仅检查模式不下载）：$releaseUrl"
    } else {
      $shouldRunUv = $true
    }
  } elseif ($hasRemoteNewer) {
    $updateAvailable = $true
    $confirmed = Confirm-GitHubReleaseUpdate `
      -ComponentKey 'graphify' `
      -ComponentName 'Graphify (跨模态知识图谱 CLI)' `
      -CurrentVersion $cmpLocal `
      -LatestVersion $remote.version `
      -ReleaseUrl $releaseUrl
    if ($confirmed) {
      $shouldRunUv = $true
    } else {
      $userSkipped = (-not $CheckUpdatesOnly)
    }
  } elseif ($remote) {
    Write-Log "Graphify 已是最新版本（v$cmpLocal）"
  } else {
    Write-Log "Graphify 远程版本检查失败，保留本地版本（v$cmpLocal，避免无确认静默升级）" 'WARN'
  }

  $installOk = $false
  if ($shouldRunUv) {
    $uvExe = $null
    $uvCmd = Get-Command uv -ErrorAction SilentlyContinue
    if ($uvCmd -and $uvCmd.Source) { $uvExe = $uvCmd.Source }
    if (-not $uvExe) {
      foreach ($cand in @(
        (Join-Path $env:USERPROFILE '.local\bin\uv.exe'),
        (Join-Path $env:LOCALAPPDATA 'Programs\uv\uv.exe'),
        (Join-Path $env:USERPROFILE '.cargo\bin\uv.exe')
      )) {
        if (Test-Path -LiteralPath $cand) { $uvExe = $cand; break }
      }
    }
    if (-not $uvExe) {
      Write-Log '未找到 uv.exe，无法安装/更新 Graphify' 'WARN'
      return @{ ok = $false; installed = $installedBefore; version = $localVer; latestVersion = $latestVer; updateAvailable = $updateAvailable; userSkipped = $userSkipped; releaseUrl = $releaseUrl; updated = $false; exePath = $GraphifyExe; extras = @('chinese', 'sql', 'pdf'); clustering = 'louvain' }
    }

    $oldVars = @{
      UV_TOOL_DIR           = $env:UV_TOOL_DIR
      UV_TOOL_BIN_DIR       = $env:UV_TOOL_BIN_DIR
      UV_PYTHON_INSTALL_DIR = $env:UV_PYTHON_INSTALL_DIR
      UV_SYSTEM_CERTS       = $env:UV_SYSTEM_CERTS
      PYTHONUTF8            = $env:PYTHONUTF8
      HTTP_PROXY            = $env:HTTP_PROXY
      HTTPS_PROXY           = $env:HTTPS_PROXY
    }

    $stamp = [guid]::NewGuid().ToString('N').Substring(0, 8)
    $outFile = Join-Path $env:TEMP "ag-gr-inst-$stamp.out"
    $errFile = Join-Path $env:TEMP "ag-gr-inst-$stamp.err"

    try {
      $env:UV_TOOL_DIR           = $UvToolsDir
      $env:UV_TOOL_BIN_DIR       = $UvBinDir
      $env:UV_PYTHON_INSTALL_DIR = $UvPythonDir
      $env:UV_SYSTEM_CERTS       = 'true'
      $env:PYTHONUTF8            = '1'
      $px = Get-UnifiedProxyInfo
      if ($px.enabled -and $px.host -and $px.port) {
        $pxHttp = "http://$($px.host):$($px.port)"
        $env:HTTP_PROXY = $pxHttp
        $env:HTTPS_PROXY = $pxHttp
      }

      Write-Log "正在通过 uv 同步 Graphify 档位 1（纯 ASCII $UvToolsDir，Python 3.12 + [chinese,sql,pdf]）..."
      $uvArgs = @('tool', 'install', '--python', '3.12')
      if ($installedBefore) { $uvArgs += '--upgrade' }
      $uvArgs += 'graphifyy[chinese,sql,pdf]'
      $p = Start-Process -FilePath $uvExe -ArgumentList $uvArgs -NoNewWindow -Wait -PassThru -RedirectStandardOutput $outFile -RedirectStandardError $errFile
      if ($p.ExitCode -eq 0 -and (Test-Path -LiteralPath $GraphifyExe)) {
        $installOk = $true
        $updated = $installedBefore
        $updateAvailable = $false
        $userSkipped = $false
        Add-UserPathEntry $UvBinDir | Out-Null
      } else {
        $errTail = Get-Content -LiteralPath $errFile -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
        if (-not $errTail) { $errTail = Get-Content -LiteralPath $outFile -Raw -Encoding UTF8 -ErrorAction SilentlyContinue }
        $shortErr = if ($errTail) { (($errTail.Trim() -split "`r?`n") | Select-Object -Last 3) -join ' | ' } else { "ExitCode=$($p.ExitCode)" }
        Write-Log "Graphify 同步失败：$shortErr" 'WARN'
      }
    } catch {
      Write-Log ("Graphify 同步异常：" + $_.Exception.Message) 'WARN'
    } finally {
      foreach ($k in $oldVars.Keys) {
        if ($null -eq $oldVars[$k]) { Remove-Item "Env:$k" -ErrorAction SilentlyContinue }
        else { [Environment]::SetEnvironmentVariable($k, $oldVars[$k], 'Process') }
      }
      Remove-Item -LiteralPath $outFile -Force -ErrorAction SilentlyContinue
      Remove-Item -LiteralPath $errFile -Force -ErrorAction SilentlyContinue
    }
  }

  $installed = Test-Path -LiteralPath $GraphifyExe
  $grVer = Get-InstalledGraphifyVersion
  if ($installed -and $installOk) {
    Write-Log "Graphify 同步就绪（graphifyy v$grVer，聚类=内置 Louvain）"
  }

  return @{
    ok              = [bool]($installOk -or $installed)
    installed       = [bool]$installed
    version         = $grVer
    latestVersion   = $latestVer
    updateAvailable = $updateAvailable
    userSkipped     = $userSkipped
    releaseUrl      = $releaseUrl
    updated         = $updated
    exePath         = $GraphifyExe
    extras          = @('chinese', 'sql', 'pdf')
    clustering      = 'louvain'
  }
}

function Test-ForgePluginStrict {
  $manifestPath = Join-Path $ForgePluginDir 'plugin.json'
  if (-not (Test-Path -LiteralPath $manifestPath)) {
    return @{ exists = $false; strictValid = $false; errorCount = 0; warningCount = 0; summary = 'ag-forge 插件尚未创建' }
  }
  $agyCmd = $null
  $cmdObj = Get-Command agy -ErrorAction SilentlyContinue
  if ($cmdObj -and $cmdObj.Source) { $agyCmd = $cmdObj.Source }
  if (-not $agyCmd) {
    foreach ($cand in @(
      (Join-Path $InstallDir 'bin\agy.cmd'),
      (Join-Path $env:APPDATA 'Antigravity\bin\agy.cmd')
    )) {
      if (Test-Path -LiteralPath $cand) { $agyCmd = $cand; break }
    }
  }
  if (-not $agyCmd) {
    Write-Log '未找到 agy CLI，跳过 ag-forge strict 校验' 'WARN'
    return @{ exists = $true; strictValid = $false; errorCount = 1; warningCount = 0; summary = '未找到 agy CLI' }
  }

  $stamp = [guid]::NewGuid().ToString('N').Substring(0, 8)
  $outFile = Join-Path $env:TEMP "ag-val-$stamp.out"
  $errFile = Join-Path $env:TEMP "ag-val-$stamp.err"
  try {
    if ($agyCmd -match '\.(cmd|bat)$') {
      $argStr = "/c `"`"$agyCmd`" plugin validate --strict `"$ForgePluginDir`" --json`""
      $p = Start-Process -FilePath $env:ComSpec -ArgumentList $argStr -NoNewWindow -Wait -PassThru -RedirectStandardOutput $outFile -RedirectStandardError $errFile
    } else {
      $p = Start-Process -FilePath $agyCmd -ArgumentList @('plugin', 'validate', '--strict', $ForgePluginDir, '--json') -NoNewWindow -Wait -PassThru -RedirectStandardOutput $outFile -RedirectStandardError $errFile
    }
    $outText = Get-Content -LiteralPath $outFile -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
    $errText = Get-Content -LiteralPath $errFile -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
    $errCount = 0
    $warnCount = 0
    $valid = ($p.ExitCode -eq 0)
    if ($outText) {
      try {
        $j = $outText | ConvertFrom-Json
        if ($j) {
          if ($null -ne $j.errors) { $errCount = @($j.errors).Count }
          if ($null -ne $j.warnings) { $warnCount = @($j.warnings).Count }
          if ($j.findings) {
            $errCount = @($j.findings | Where-Object { $_.level -eq 'error' -or $_.severity -eq 'error' }).Count
            $warnCount = @($j.findings | Where-Object { $_.level -eq 'warning' -or $_.severity -eq 'warning' }).Count
          }
        }
      } catch {}
    }
    if ($valid) {
      Write-Log "ag-forge strict 校验通过（errors=$errCount, warnings=$warnCount）"
    } else {
      $detail = if ($outText) { $outText.Trim() } elseif ($errText) { $errText.Trim() } else { "ExitCode=$($p.ExitCode)" }
      $short = (($detail -split "`r?`n") | Select-Object -First 4) -join ' '
      Write-Log "ag-forge strict 校验未通过（ExitCode=$($p.ExitCode)）：$short" 'WARN'
    }
    return @{
      exists       = $true
      strictValid  = $valid
      errorCount   = $errCount
      warningCount = $warnCount
      summary      = if ($valid) { 'strict passed' } else { "exit $($p.ExitCode)" }
    }
  } catch {
    Write-Log ("ag-forge 校验异常：" + $_.Exception.Message) 'WARN'
    return @{ exists = $true; strictValid = $false; errorCount = 1; warningCount = 0; summary = $_.Exception.Message }
  } finally {
    Remove-Item -LiteralPath $outFile -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $errFile -Force -ErrorAction SilentlyContinue
  }
}

function Get-CurrentContextViewerSnapshot {
  if ($script:LastContextViewerCheck) {
    return $script:LastContextViewerCheck
  }
  $cvDir = Get-ContextViewerDir
  $localVer = if ($cvDir) { Get-ContextViewerVersion $cvDir } else { $null }
  $prevLatest = $null
  $prevUrl = "$CvRepoUrl/releases"
  $prevSkipped = $false
  if (Test-Path -LiteralPath $ToolchainStatusPath) {
    try {
      $ts = Get-Content -LiteralPath $ToolchainStatusPath -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($ts -and $ts.contextViewer) {
        if ($ts.contextViewer.latestVersion) { $prevLatest = [string]$ts.contextViewer.latestVersion }
        if ($ts.contextViewer.releaseUrl) { $prevUrl = [string]$ts.contextViewer.releaseUrl }
        if ($null -ne $ts.contextViewer.userSkipped) { $prevSkipped = [bool]$ts.contextViewer.userSkipped }
      }
    } catch {}
  }
  $updAvail = $false
  if ($prevLatest -and $localVer) {
    $updAvail = ((Compare-SemVer $prevLatest $localVer) -gt 0)
  } elseif ($prevLatest -and -not $cvDir) {
    $updAvail = $true
  }
  return @{
    ok              = [bool]$cvDir
    installed       = [bool]$cvDir
    updated         = $false
    skipped         = $updAvail
    userSkipped     = ($updAvail -and $prevSkipped)
    updateAvailable = $updAvail
    version         = $localVer
    latestVersion   = $prevLatest
    releaseUrl      = $prevUrl
    dir             = $cvDir
  }
}

function Save-ToolchainStatusObject {
  param([hashtable]$StatusObj)
  try {
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    $json = ($StatusObj | ConvertTo-Json -Depth 8) -replace '\\u003c', '<' -replace '\\u003e', '>'
    New-Item -ItemType Directory -Force -Path $MaintDir | Out-Null
    $tmp = "$ToolchainStatusPath.tmp-" + [guid]::NewGuid().ToString('N')
    [IO.File]::WriteAllText($tmp, $json, $utf8NoBom)
    Move-Item -LiteralPath $tmp -Destination $ToolchainStatusPath -Force
  } catch {
    Write-Log ("写入 toolchain-status.json 失败：" + $_.Exception.Message) 'WARN'
  }
}

function Test-NodeBinarySupported {
  param([string]$NodeExePath)
  if (-not $NodeExePath -or -not (Test-Path -LiteralPath $NodeExePath)) { return $null }
  try {
    $ver = (& $NodeExePath -v 2>$null | Select-Object -First 1)
    if ($LASTEXITCODE -ne 0 -or -not $ver) { return $null }
    $verText = ([string]$ver).Trim()
    if ($verText -match '^v?(\d+)\.(\d+)') {
      $maj = [int]$Matches[1]
      $min = [int]$Matches[2]
      if ($maj -gt 22 -or ($maj -eq 22 -and $min -ge 13)) { return $verText }
    }
  } catch {}
  return $null
}

function Get-WindowsAgyNodeStatus {
  $appData = $env:APPDATA
  $userProfile = $env:USERPROFILE
  $nonAscii = (($userProfile -match '[^\x00-\x7F]') -or ($appData -match '[^\x00-\x7F]'))
  if (-not $appData) {
    return @{
      healthy              = $null
      nonAsciiProfile      = $nonAscii
      exeExists            = $false
      cmdExists            = $false
      activeRunner         = $null
      version              = $null
      electronRunAsNodeBug = $false
      repaired             = $false
      source               = $null
    }
  }
  $binDir = Join-Path $appData 'Antigravity\bin'
  $exePath = Join-Path $binDir 'agy-node.exe'
  $cmdPath = Join-Path $binDir 'agy-node.cmd'
  $exeExists = Test-Path -LiteralPath $exePath
  $cmdExists = Test-Path -LiteralPath $cmdPath

  if (-not $exeExists -and -not $cmdExists) {
    return @{
      healthy              = $null
      nonAsciiProfile      = $nonAscii
      exeExists            = $false
      cmdExists            = $false
      activeRunner         = $null
      version              = $null
      electronRunAsNodeBug = $false
      repaired             = $false
      source               = $null
    }
  }

  if ($exeExists) {
    $exeVer = Test-NodeBinarySupported -NodeExePath $exePath
    return @{
      healthy              = [bool]$exeVer
      nonAsciiProfile      = $nonAscii
      exeExists            = $true
      cmdExists            = $cmdExists
      activeRunner         = 'agy-node.exe'
      version              = $exeVer
      electronRunAsNodeBug = $false
      repaired             = $false
      source               = $null
    }
  }

  $cmdVer = $null
  $cmdSupported = $false
  $electronBug = $false
  if ($cmdExists -and ($cmdPath -notmatch '[\r\n]')) {
    try {
      $rawOut = (& $cmdPath -v 2>&1 | Out-String)
      if ($rawOut -match 'ELECTRON_RUN_AS_NODE') { $electronBug = $true }
      if ($LASTEXITCODE -eq 0 -and $rawOut -match '(v?(\d+)\.(\d+)\.\d+)') {
        $cmdVer = $Matches[1]
        $maj = [int]$Matches[2]
        $min = [int]$Matches[3]
        $cmdSupported = ($maj -gt 22 -or ($maj -eq 22 -and $min -ge 13))
      }
    } catch {}
  }

  $cmdHealthy = ($null -ne $cmdVer) -and $cmdSupported -and (-not $electronBug) -and (-not $nonAscii)
  return @{
    healthy              = $cmdHealthy
    nonAsciiProfile      = $nonAscii
    exeExists            = $false
    cmdExists            = $true
    activeRunner         = 'agy-node.cmd'
    version              = $cmdVer
    electronRunAsNodeBug = $electronBug
    repaired             = $false
    source               = $null
  }
}

function Ensure-WindowsAgyNodeRuntime {
  $st = Get-WindowsAgyNodeStatus
  if ($st.healthy -eq $true) { return $st }
  if (-not $env:APPDATA) { return $st }

  $binDir = Join-Path $env:APPDATA 'Antigravity\bin'
  $exePath = Join-Path $binDir 'agy-node.exe'

  # 在非 ASCII 用户目录、已有损坏/旧版 agy-node.exe 或原厂 agy-node.cmd 探测异常时补齐/覆盖 agy-node.exe（客户端重启不会覆写 .exe）
  if (-not ($st.nonAsciiProfile -or $st.electronRunAsNodeBug -or ($st.exeExists -and -not $st.healthy) -or ($st.cmdExists -and -not $st.healthy))) {
    return $st
  }

  $candidates = @()
  $cgNode = Join-Path $CodeGraphCurrent 'node.exe'
  if ($cgNode -match '^[\x20-\x7E]+$' -and (Test-Path -LiteralPath $cgNode)) {
    $candidates += $cgNode
  }
  try {
    $whereOut = (& where.exe node.exe 2>$null)
    if ($LASTEXITCODE -eq 0 -and $whereOut) {
      foreach ($line in @($whereOut)) {
        $p = ([string]$line).Trim()
        if ($p -and $p -match '^[\x20-\x7E]+$' -and $p -match '(?:^|[\\/])node\.exe$' -and (Test-Path -LiteralPath $p)) {
          $candidates += $p
        }
      }
    }
  } catch {}

  $picked = $null
  $seen = @{}
  foreach ($cand in $candidates) {
    $key = $cand.ToLowerInvariant()
    if ($seen.ContainsKey($key)) { continue }
    $seen[$key] = $true
    if (Test-NodeBinarySupported -NodeExePath $cand) {
      $picked = $cand
      break
    }
  }
  if (-not $picked) {
    Write-Log '检测到 agy-node 运行时存在非 ASCII / LF 批处理异常，但未找到纯 ASCII 路径的独立 node.exe (>=22.13) 可用于补齐 agy-node.exe。' 'WARN'
    return $st
  }

  $tmpPath = $null
  try {
    if (Test-Path -LiteralPath $exePath) {
      $item = Get-Item -LiteralPath $exePath -Force -ErrorAction SilentlyContinue
      if ($item -and ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Write-Log '跳过写入 agy-node.exe：目标路径为符号链接/重解析点。' 'WARN'
        return $st
      }
    }
    New-Item -ItemType Directory -Force -Path $binDir | Out-Null
    $tmpPath = Join-Path $binDir (".agy-node." + [Guid]::NewGuid().ToString('N') + '.tmp')
    Copy-Item -LiteralPath $picked -Destination $tmpPath -Force
    Move-Item -LiteralPath $tmpPath -Destination $exePath -Force
    $after = Get-WindowsAgyNodeStatus
    if ($after.healthy -eq $true) {
      $after.repaired = $true
      $after.source = $picked
      Write-Log "已自动部署 agy-node.exe ($($after.version)) 至 $exePath（来源：$picked），修复内置 chrome_devtools 等 MCP 启动异常。"
      return $after
    }
    try {
      if (Test-Path -LiteralPath $exePath) { Remove-Item -LiteralPath $exePath -Force -ErrorAction SilentlyContinue }
    } catch {}
    Write-Log "自动部署 agy-node.exe 后校验未通过，已清理无效目标文件：$exePath" 'WARN'
  } catch {
    Write-Log ("自动部署 agy-node.exe 失败：" + $_.Exception.Message) 'WARN'
    try {
      if ($tmpPath -and (Test-Path -LiteralPath $tmpPath)) { Remove-Item -LiteralPath $tmpPath -Force -ErrorAction SilentlyContinue }
    } catch {}
  }
  return $st
}

function Invoke-SyncForge {
  Write-Log '开始检查并同步 AI 工程套件（Forge Hub + CodeGraph + Graphify 档位 1 + ag-forge strict 校验）...'
  Optimize-UnifiedModulesConfig | Out-Null
  Restore-ProxyFiles
  Repair-Shortcuts

  $hub = if (-not $SkipSelfUpdate) {
    Sync-ForgeHubRelease
  } else {
    $hubVer = Get-InstalledForgeHubVersion
    @{
      ok              = $true
      installed       = $true
      version         = $hubVer
      latestVersion   = $null
      updateAvailable = $false
      updated         = $false
      userSkipped     = $false
      skippedSelfCheck = $true
      releaseUrl      = "$ForgeHubRepoUrl/releases"
    }
  }
  $cg = Sync-CodeGraphToolchain
  $agyNode = Ensure-WindowsAgyNodeRuntime
  $gr = Sync-GraphifyToolchain
  $cvInfo = Get-CurrentContextViewerSnapshot
  $val = Test-ForgePluginStrict
  $px = Get-UnifiedProxyInfo
  $policy = Get-ForgeUpdatePolicy

  $statusObj = @{
    tier          = 1
    toolsRoot     = $ToolsRoot
    updatedAt     = (Get-Date).ToString('o')
    forgeHub      = $hub
    contextViewer = $cvInfo
    codegraph     = $cg
    agyNode       = $agyNode
    graphify      = $gr
    agForge       = $val
    updatePolicy  = $policy
    agHostBridge  = @{
      dir    = $HostBridgeDir
      exists = (Test-Path -LiteralPath (Join-Path $HostBridgeDir 'SKILL.md'))
    }
    proxy         = @{
      enabled  = [bool]$px.enabled
      proxyUrl = $px.proxyUrl
    }
  }
  Save-ToolchainStatusObject -StatusObj $statusObj
  Write-StatusFiles
  Write-Log ("AI 工程套件检查/同步完成：ForgeHub=v$($hub.version) | CodeGraph=$($cg.installed)(v$($cg.version)) | Graphify=$($gr.installed)(v$($gr.version)) | agy-node=$($agyNode.healthy) | ag-forge校验=$($val.strictValid)")
  $pendingNames = @()
  foreach ($pair in @(@('ForgeHub', $hub), @('context-viewer', $cvInfo), @('CodeGraph', $cg), @('Graphify', $gr))) {
    if ($pair[1] -and $pair[1].updateAvailable) {
      $pendingNames += "$($pair[0])(v$($pair[1].version) -> v$($pair[1].latestVersion))"
    }
  }
  if ($pendingNames.Count -gt 0) {
    Write-Log ("以下组件存在 GitHub 新版本尚未应用：" + ($pendingNames -join ', '))
  }
}

function Invoke-CheckUpdatesOnly {
  Write-Log '正在只读检查 GitHub 新版本状态（Forge Hub + context-viewer + CodeGraph + Graphify）...'
  $hub = Sync-ForgeHubRelease
  $cv = Update-ContextViewerFromGitHub
  $cg = Sync-CodeGraphToolchain
  $agyNode = Get-WindowsAgyNodeStatus
  $gr = Sync-GraphifyToolchain
  $val = Test-ForgePluginStrict
  $px = Get-UnifiedProxyInfo
  $policy = Get-ForgeUpdatePolicy

  $statusObj = @{
    tier          = 1
    toolsRoot     = $ToolsRoot
    updatedAt     = (Get-Date).ToString('o')
    forgeHub      = $hub
    contextViewer = $cv
    codegraph     = $cg
    agyNode       = $agyNode
    graphify      = $gr
    agForge       = $val
    updatePolicy  = $policy
    agHostBridge  = @{
      dir    = $HostBridgeDir
      exists = (Test-Path -LiteralPath (Join-Path $HostBridgeDir 'SKILL.md'))
    }
    proxy         = @{
      enabled  = [bool]$px.enabled
      proxyUrl = $px.proxyUrl
    }
  }
  Save-ToolchainStatusObject -StatusObj $statusObj
  Write-StatusFiles

  Write-Host ''
  Write-Host '=== GitHub 组件版本检查摘要（只读，未修改任何本地文件）==='
  foreach ($row in @(
    @('Antigravity Forge Hub', $hub),
    @('antigravity-context-viewer', $cv),
    @('CodeGraph', $cg),
    @('Graphify', $gr)
  )) {
    $name = $row[0]
    $info = $row[1]
    $cur = if ($info.version) { "v$($info.version)" } else { '未安装' }
    $lat = if ($info.latestVersion) { "v$($info.latestVersion)" } else { '查询失败' }
    $flag = if ($info.updateAvailable) { '[有新版本 - 需交互确认]' } elseif ($info.latestVersion) { '[已是最新]' } else { '[未知]' }
    Write-Host ("  - {0}: 本地={1} | 远程={2} {3}" -f $name, $cur, $lat, $flag)
  }
}

function Invoke-WithOpLock {
  param(
    [scriptblock]$Action,
    [int]$WaitMs = 0
  )
  $mutex = $null
  $acquired = $false
  try {
    $mutex = New-Object System.Threading.Mutex($false, 'Local\AntigravityMaintenanceOpLock')
    try {
      $acquired = $mutex.WaitOne($WaitMs)
    } catch [System.Threading.AbandonedMutexException] {
      $acquired = $true
    }
    if (-not $acquired) { return $false }
    Load-State
    Load-Settings
    & $Action
    return $true
  } finally {
    if ($acquired -and $mutex) {
      try { $mutex.ReleaseMutex() } catch {}
    }
    if ($mutex) {
      try { $mutex.Dispose() } catch {}
    }
  }
}

function Invoke-CycleSafe {
  $waitMs = if ($Once -or $ApplyOnly) { 60000 } else { 0 }
  try {
    $ran = Invoke-WithOpLock -WaitMs $waitMs -Action {
      Disable-KnownBadSwarm
      Invoke-Cycle
    }
    if (-not $ran -and $VerboseConsole) {
      Write-Log '检测到另一个维护操作正在执行，请稍候重试' 'WARN'
    }
  } catch {
    $msg = $_.Exception.Message
    Write-Log "守护循环异常：$msg" 'ERROR'
  }
}

Load-State
Load-Settings
if ($WriteStatusFiles) {
  Write-StatusFiles
  exit 0
}
Write-Log ("守护启动（Once=$Once ApplyOnly=$ApplyOnly Restore=$Restore UpdatePlugin=$UpdatePlugin PluginOnly=$PluginOnly SyncProxy=$SyncProxy SyncForge=$SyncForge SyncHub=$SyncHub CheckUpdatesOnly=$CheckUpdatesOnly SkipSelfUpdate=$SkipSelfUpdate AutoApproveUpdates=$AutoApproveUpdates Mode=$($Settings.localizationMode)）")

if ($AutoRestartStatus) {
  if ($Settings.autoRestartAfterLocalize) { Write-Host '已开启' } else { Write-Host '已关闭' }
  exit 0
}

if ($ToggleAutoRestart) {
  $Settings.autoRestartAfterLocalize = -not $Settings.autoRestartAfterLocalize
  Save-Settings
  if ($Settings.autoRestartAfterLocalize) {
    Write-Host '更新后自动重启生效：已开启'
  } else {
    Write-Host '更新后自动重启生效：已关闭'
  }
  exit 0
}

if ($ToggleLocalizationMode) {
  if ($Settings.localizationMode -eq 'plugin') {
    $Settings.localizationMode = 'community'
    Save-Settings
    Write-Host '已切换为【社区最新+插件去重】（推荐）：宿主界面由社区最新汉化单引擎接管，自动关闭插件重复旧版汉化，插件面板仍为中文。'
  } else {
    $Settings.localizationMode = 'plugin'
    Save-Settings
    Write-Host '已切换为【纯插件内置汉化】：完全由 antigravity-context-viewer 独立管理汉化、监控与免TUN（可在插件内直接切中/英文）。'
  }
  Write-Host '提示：选择菜单 1 即可立即按新模式重新应用优化。'
  exit 0
}

if ($CheckUpdatesOnly) {
  Invoke-WithOpLock -WaitMs 60000 -Action { Invoke-CheckUpdatesOnly } | Out-Null
  exit 0
}

if ($SyncHub) {
  Invoke-WithOpLock -WaitMs 60000 -Action {
    Sync-ForgeHubRelease | Out-Null
    Write-StatusFiles
  } | Out-Null
  exit 0
}

if ($SyncProxy) {
  Invoke-WithOpLock -WaitMs 60000 -Action {
    Optimize-UnifiedModulesConfig | Out-Null
    Restore-ProxyFiles
    Repair-Shortcuts
    Write-StatusFiles
    Test-ProxyConnectivity
  } | Out-Null
  exit 0
}

if ($Restore) {
  Invoke-WithOpLock -WaitMs 60000 -Action { Invoke-RestoreBackup } | Out-Null
  exit 0
}

if ($PluginOnly) {
  Invoke-WithOpLock -WaitMs 60000 -Action {
    $beforeHash = Get-Sha256 $Asar
    $ok = Invoke-InstallContextViewer -CheckUpdate:$UpdatePlugin -Force
    $afterHash = Get-Sha256 $Asar
    if ($ok -and $afterHash) {
      $State.appliedHash = $afterHash
      $State.restoredHash = $null
      Save-State
      if ($afterHash -ne $beforeHash -and (Get-AppProcess)) {
        Write-Log '顶端监控插件及汉化/免TUN优化已写入磁盘，请完全退出并重启 Antigravity 生效'
      }
    }
    Test-ProxyConnectivity
  } | Out-Null
  exit 0
}

if ($SyncForge) {
  Invoke-WithOpLock -WaitMs 60000 -Action { Invoke-SyncForge } | Out-Null
  exit 0
}

Invoke-CycleSafe
if ($Once) { exit 0 }

while ($true) {
  Start-Sleep -Seconds 30
  Invoke-CycleSafe
}

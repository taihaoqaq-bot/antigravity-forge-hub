param(
  [string]$ToolsRoot = '',
  [string]$ProxyUrl = '',
  [switch]$NoDesktopShortcut,
  [switch]$NoStartupGuard,
  [switch]$SkipToolchainSync,
  [switch]$StandaloneHostBridge
)

$ErrorActionPreference = 'Stop'
$utf8Bom   = New-Object System.Text.UTF8Encoding($true)
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$cp936     = [Text.Encoding]::GetEncoding(936)

function Resolve-ToolsRoot {
  param([string]$Requested)
  $raw = if ($Requested -and $Requested.Trim()) {
    $Requested.Trim()
  } elseif ($env:AG_TOOLS_ROOT -and $env:AG_TOOLS_ROOT.Trim()) {
    $env:AG_TOOLS_ROOT.Trim()
  } else {
    'C:\Tools'
  }
  $raw = $raw.TrimEnd('\', '/')
  if ($raw -match '[^\u0000-\u007F]') {
    Write-Warning "检测到工具目录 '$raw' 含非 ASCII 字符；强烈建议使用纯 ASCII 路径（例如 C:\Tools）以免 Graphify/uv 异常。"
  }
  return $raw
}

$RepoRoot = $PSScriptRoot
$ResolvedTools = Resolve-ToolsRoot -Requested $ToolsRoot
if ($ResolvedTools -ine 'C:\Tools') {
  [Environment]::SetEnvironmentVariable('AG_TOOLS_ROOT', $ResolvedTools, 'User')
  $env:AG_TOOLS_ROOT = $ResolvedTools
  Write-Host "[成功] 已写入用户环境变量 AG_TOOLS_ROOT=$ResolvedTools"
} elseif (-not $env:AG_TOOLS_ROOT) {
  $env:AG_TOOLS_ROOT = $ResolvedTools
}

if ($ProxyUrl -and $ProxyUrl.Trim()) {
  [Environment]::SetEnvironmentVariable('AG_PROXY_URL', $ProxyUrl.Trim(), 'User')
  $env:AG_PROXY_URL = $ProxyUrl.Trim()
  Write-Host "[成功] 已写入用户环境变量 AG_PROXY_URL=$($ProxyUrl.Trim())"
}

$MaintDir = Join-Path $env:LOCALAPPDATA 'Antigravity-maintenance'
New-Item -ItemType Directory -Force -Path $MaintDir | Out-Null

foreach ($hostFile in @('maintain.ps1', 'guard-supervisor.ps1', 'stage-localize.js')) {
  $src = Join-Path $RepoRoot ("host\" + $hostFile)
  $dst = Join-Path $MaintDir $hostFile
  if (Test-Path -LiteralPath $dst) {
    Copy-Item -LiteralPath $dst -Destination ($dst + '.pre-install.bak') -Force
  }
  Copy-Item -LiteralPath $src -Destination $dst -Force
}
Write-Host "[成功] 已部署通用宿主维护脚本至 $MaintDir"

if (-not $NoDesktopShortcut) {
  $tmplPath = Join-Path $RepoRoot 'host\Antigravity-Maintenance.bat.tmpl'
  $tmplText = [IO.File]::ReadAllText($tmplPath, [Text.Encoding]::UTF8)
  $batNorm  = ($tmplText -replace "`r?`n", "`r`n")
  if (-not $batNorm.EndsWith("`r`n")) { $batNorm += "`r`n" }
  $desktopDir = [Environment]::GetFolderPath('Desktop')
  if (-not $desktopDir) { $desktopDir = Join-Path $env:USERPROFILE 'Desktop' }
  $batDst = Join-Path $desktopDir 'Antigravity汉化维护.bat'
  [IO.File]::WriteAllText($batDst, $batNorm, $cp936)
  Write-Host "[成功] 已生成桌面维护脚本：$batDst（CP936 CRLF）"
}

function Sync-DirectorySafe {
  param([string]$Src, [string]$Dst)
  New-Item -ItemType Directory -Force -Path $Dst | Out-Null
  Get-ChildItem -LiteralPath $Dst -Force -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force
  Copy-Item -Path (Join-Path $Src '*') -Destination $Dst -Recurse -Force
}

$ConfigRoot = Join-Path $env:USERPROFILE '.gemini\config'
$PluginDst  = Join-Path $ConfigRoot 'plugins\ag-forge'
$SkillDst   = Join-Path $ConfigRoot 'skills\ag-host-bridge'

Sync-DirectorySafe -Src (Join-Path $RepoRoot 'plugins\ag-forge') -Dst $PluginDst

$toolsSlash = ($ResolvedTools -replace '\\', '/').TrimEnd('/')
foreach ($tplRel in @('mcp_config.json', 'sidecars\forge-panel\sidecar.json')) {
  $tplPath = Join-Path $PluginDst $tplRel
  if (Test-Path -LiteralPath $tplPath) {
    $tplText = [IO.File]::ReadAllText($tplPath, [Text.Encoding]::UTF8)
    $tplRendered = $tplText.Replace('C:/Tools', $toolsSlash)
    [IO.File]::WriteAllText($tplPath, $tplRendered, $utf8NoBom)
  }
}
Write-Host "[成功] 已安装研发工作台插件至 $PluginDst"

$BundledHostBridge   = Join-Path $PluginDst 'skills\ag-host-bridge\SKILL.md'
$StandaloneBridgeSrc = Join-Path $RepoRoot 'plugins\ag-forge\skills\ag-host-bridge'
if ((Test-Path -LiteralPath $BundledHostBridge) -and (-not $StandaloneHostBridge)) {
  if (Test-Path -LiteralPath $SkillDst) {
    Remove-Item -LiteralPath $SkillDst -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host "[信息] ag-host-bridge 已内置打包进 ag-forge 插件，已移除冗余独立副本：$SkillDst"
  } else {
    Write-Host "[信息] 只读宿主诊断技能 ag-host-bridge 已内置于 ag-forge 插件，跳过独立副本安装。"
  }
} elseif (Test-Path -LiteralPath $StandaloneBridgeSrc) {
  Sync-DirectorySafe -Src $StandaloneBridgeSrc -Dst $SkillDst
  Write-Host "[成功] 已安装只读宿主诊断技能至 $SkillDst"
}

$LegacyPowertoolsDir = Join-Path $ConfigRoot 'plugins\agy-powertools'
if (Test-Path -LiteralPath $LegacyPowertoolsDir) {
  Write-Host '[提示] 检测到旧版 Agy Powertools 插件目录。AG Forge v2.3.5 已融合其完整能力，建议在 Antigravity「自定义 -> 插件 -> Agy Powertools」关闭或卸载旧版插件；AG Forge 将在 3 秒内自动无缝接管并保留现有代理与界面设置。'
}

if (-not $NoStartupGuard) {
  try {
    $startup = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\Antigravity maintenance.lnk'
    $shell = New-Object -ComObject WScript.Shell
    $s = $shell.CreateShortcut($startup)
    $s.TargetPath = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $s.Arguments = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + (Join-Path $MaintDir 'guard-supervisor.ps1') + '"'
    $s.WorkingDirectory = $MaintDir
    $s.Save()
    Write-Host "[成功] 已配置开机自启守护快捷方式：$startup"
  } catch {
    Write-Warning ("创建开机自启快捷方式失败：" + $_.Exception.Message)
  }
}

$maintScript = Join-Path $MaintDir 'maintain.ps1'
if (-not $SkipToolchainSync) {
  Write-Host '[信息] 正在运行 maintain.ps1 -SyncForge -SkipSelfUpdate -VerboseConsole（部署 CodeGraph + Graphify 并校验 ag-forge）...'
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $maintScript -SyncForge -SkipSelfUpdate -VerboseConsole
} else {
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $maintScript -WriteStatusFiles
  Write-Host '[信息] 已跳过工具链联网同步（-SkipToolchainSync）；后续可在桌面 .bat 选择 [9] 完成同步。'
}

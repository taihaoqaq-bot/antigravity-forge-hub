param(
  [switch]$RemoveTools,
  [switch]$RemoveMaintenance
)

$ErrorActionPreference = 'Stop'
$ConfigRoot = Join-Path $env:USERPROFILE '.gemini\config'
$PluginDst  = Join-Path $ConfigRoot 'plugins\ag-forge'
$SkillDst   = Join-Path $ConfigRoot 'skills\ag-host-bridge'
$DesktopDir = [Environment]::GetFolderPath('Desktop')
if (-not $DesktopDir) { $DesktopDir = Join-Path $env:USERPROFILE 'Desktop' }
$DesktopBat = Join-Path $DesktopDir 'Antigravity汉化维护.bat'
$StartupLnk = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\Antigravity maintenance.lnk'
$MaintDir   = Join-Path $env:LOCALAPPDATA 'Antigravity-maintenance'
$ToolsRoot  = if ($env:AG_TOOLS_ROOT -and $env:AG_TOOLS_ROOT.Trim()) { $env:AG_TOOLS_ROOT.Trim().TrimEnd('\') } else { 'C:\Tools' }

foreach ($p in @($PluginDst, $SkillDst, $DesktopBat, $StartupLnk)) {
  if ($p -and (Test-Path -LiteralPath $p)) {
    Remove-Item -LiteralPath $p -Recurse -Force
    Write-Host "[已移除] $p"
  }
}

if ($RemoveTools -and (Test-Path -LiteralPath $ToolsRoot)) {
  Remove-Item -LiteralPath $ToolsRoot -Recurse -Force
  Write-Host "[已移除工具目录] $ToolsRoot"
}

if ($RemoveMaintenance -and (Test-Path -LiteralPath $MaintDir)) {
  Write-Warning "请先确保后台 maintain.ps1 / guard-supervisor.ps1 进程已退出，再清理 $MaintDir"
  Remove-Item -LiteralPath $MaintDir -Recurse -Force -ErrorAction SilentlyContinue
  Write-Host "[已尝试清理维护目录] $MaintDir"
}

Write-Host '[完成] 卸载已完成（Antigravity.exe 与 app.asar.bak 均保留未动）。'

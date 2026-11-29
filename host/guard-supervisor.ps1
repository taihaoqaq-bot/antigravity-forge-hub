$ErrorActionPreference = 'SilentlyContinue'

$MaintScript = Join-Path $PSScriptRoot 'maintain.ps1'
$PowerShellExe = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'

# 只允许一个 supervisor 实例
try {
  $SupervisorMutex = New-Object System.Threading.Mutex($false, 'Local\AntigravityMaintenanceSupervisor')
  if (-not $SupervisorMutex.WaitOne(0)) { exit 0 }
} catch {}

function Get-MaintainGuard {
  Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    $_.Name -match 'powershell' -and $_.CommandLine -and $_.CommandLine -like "*$MaintScript*"
  }
}

while ($true) {
  $guard = Get-MaintainGuard
  if ($guard) {
    Start-Sleep -Seconds 15
    continue
  }

  # 守护不在就拉起来；如果它因单实例互斥量立即退出，下一轮重新检查
  $proc = Start-Process -FilePath $PowerShellExe `
    -ArgumentList '-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $MaintScript + '"') `
    -PassThru -WindowStyle Hidden
  $proc.WaitForExit()
  Start-Sleep -Seconds 5
}

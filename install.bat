@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
set "EC=%errorlevel%"
echo.
if not "%EC%"=="0" (
  echo [ERROR] Installation exited with code %EC%.
) else (
  echo [DONE] Installation finished.
)
pause
exit /b %EC%

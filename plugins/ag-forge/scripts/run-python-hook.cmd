@echo off
setlocal
set "SCRIPT_NAME=%~1"
set "FALLBACK_MODE=%~2"
if "%SCRIPT_NAME%"=="" exit /b 0
set "SCRIPT_PATH=%~dp0%SCRIPT_NAME%"
if not exist "%SCRIPT_PATH%" goto :fallback

where py.exe >nul 2>&1
if not errorlevel 1 goto :run_py
where python.exe >nul 2>&1
if not errorlevel 1 goto :run_python
where python3.exe >nul 2>&1
if not errorlevel 1 goto :run_python3
goto :fallback

:run_py
py.exe -X utf8 "%SCRIPT_PATH%"
exit /b %ERRORLEVEL%

:run_python
python.exe -X utf8 "%SCRIPT_PATH%"
exit /b %ERRORLEVEL%

:run_python3
python3.exe -X utf8 "%SCRIPT_PATH%"
exit /b %ERRORLEVEL%

:fallback
if /i "%FALLBACK_MODE%"=="allow" goto :emit_allow
if /i "%FALLBACK_MODE%"=="empty" goto :emit_empty
exit /b 0

:emit_allow
echo {"decision":"allow"}
exit /b 0

:emit_empty
echo {}
exit /b 0

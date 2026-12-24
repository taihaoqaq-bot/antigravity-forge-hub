@echo off
setlocal DisableDelayedExpansion
title AG Forge - Restarting Antigravity
echo Restarting Antigravity...
set "WORKER=%~dp0relaunch-worker.mjs"
set "JOB=%~1"
if "%JOB%"=="" set "JOB=%USERPROFILE%\.gemini\antigravity\plugin_data\ag-forge\relaunch-job.json"
if not exist "%JOB%" exit /b 2
set "AGY_RELAUNCH_FROM_CMD=1"
set "TOOLS_ROOT=%AG_TOOLS_ROOT%"
if "%TOOLS_ROOT%"=="" set "TOOLS_ROOT=C:\Tools"
if "%TOOLS_ROOT:~-1%"=="\" set "TOOLS_ROOT=%TOOLS_ROOT:~0,-1%"
where node.exe >nul 2>&1
if not errorlevel 1 goto :run_node
if exist "%TOOLS_ROOT%\codegraph\current\node.exe" goto :run_tools_node
if exist "%APPDATA%\Antigravity\bin\agy-node.exe" goto :run_agynode_exe
if exist "%APPDATA%\Antigravity\bin\agy-node.cmd" call :try_agynode_cmd
if defined AGY_NODE_CMD_OK goto :run_agynode_cmd
if exist "%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" goto :run_local_agy
if exist "%ProgramFiles%\Antigravity\Antigravity.exe" goto :run_prog_agy
if exist "%ProgramFiles(x86)%\Antigravity\Antigravity.exe" goto :run_prog86_agy
exit /b 1

:run_node
node.exe "%WORKER%" "%JOB%"
if not errorlevel 1 exit /b 0
if not exist "%JOB%" exit /b %ERRORLEVEL%
if exist "%TOOLS_ROOT%\codegraph\current\node.exe" goto :run_tools_node
if exist "%APPDATA%\Antigravity\bin\agy-node.exe" goto :run_agynode_exe
if exist "%APPDATA%\Antigravity\bin\agy-node.cmd" call :try_agynode_cmd
if defined AGY_NODE_CMD_OK goto :run_agynode_cmd
if exist "%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" goto :run_local_agy
if exist "%ProgramFiles%\Antigravity\Antigravity.exe" goto :run_prog_agy
if exist "%ProgramFiles(x86)%\Antigravity\Antigravity.exe" goto :run_prog86_agy
exit /b 1

:run_tools_node
"%TOOLS_ROOT%\codegraph\current\node.exe" "%WORKER%" "%JOB%"
if not errorlevel 1 exit /b 0
if not exist "%JOB%" exit /b %ERRORLEVEL%
if exist "%APPDATA%\Antigravity\bin\agy-node.exe" goto :run_agynode_exe
if exist "%APPDATA%\Antigravity\bin\agy-node.cmd" call :try_agynode_cmd
if defined AGY_NODE_CMD_OK goto :run_agynode_cmd
if exist "%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" goto :run_local_agy
if exist "%ProgramFiles%\Antigravity\Antigravity.exe" goto :run_prog_agy
if exist "%ProgramFiles(x86)%\Antigravity\Antigravity.exe" goto :run_prog86_agy
exit /b 1

:run_agynode_exe
"%APPDATA%\Antigravity\bin\agy-node.exe" "%WORKER%" "%JOB%"
if not errorlevel 1 exit /b 0
if not exist "%JOB%" exit /b %ERRORLEVEL%
if exist "%APPDATA%\Antigravity\bin\agy-node.cmd" call :try_agynode_cmd
if defined AGY_NODE_CMD_OK goto :run_agynode_cmd
if exist "%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" goto :run_local_agy
if exist "%ProgramFiles%\Antigravity\Antigravity.exe" goto :run_prog_agy
if exist "%ProgramFiles(x86)%\Antigravity\Antigravity.exe" goto :run_prog86_agy
exit /b 1

:try_agynode_cmd
set "AGY_NODE_CMD_OK="
setlocal
call "%APPDATA%\Antigravity\bin\agy-node.cmd" -v >nul 2>&1
if errorlevel 1 endlocal & exit /b 0
endlocal & set "AGY_NODE_CMD_OK=1"
exit /b 0

:run_agynode_cmd
call "%APPDATA%\Antigravity\bin\agy-node.cmd" "%WORKER%" "%JOB%"
exit /b %ERRORLEVEL%

:run_local_agy
set "ELECTRON_RUN_AS_NODE=1"
"%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" "%WORKER%" "%JOB%"
exit /b %ERRORLEVEL%

:run_prog_agy
set "ELECTRON_RUN_AS_NODE=1"
"%ProgramFiles%\Antigravity\Antigravity.exe" "%WORKER%" "%JOB%"
exit /b %ERRORLEVEL%

:run_prog86_agy
set "ELECTRON_RUN_AS_NODE=1"
"%ProgramFiles(x86)%\Antigravity\Antigravity.exe" "%WORKER%" "%JOB%"
exit /b %ERRORLEVEL%

@echo off
setlocal
set "AGY_FAST_AUTO_UPDATE=off"
set "NODE_USE_ENV_PROXY=0"
for %%I in ("%~dp0..") do set "AG_PLUGIN_DIR=%%~fI"
set "PLUGIN_ROOT=%AG_PLUGIN_DIR%"
set "AGY_PLUGIN_ROOT=%AG_PLUGIN_DIR%"
set "ENTRY=%AG_PLUGIN_DIR%\fast\mcp-server.mjs"
set "TOOLS_ROOT=%AG_TOOLS_ROOT%"
if "%TOOLS_ROOT%"=="" set "TOOLS_ROOT=C:\Tools"
if "%TOOLS_ROOT:~-1%"=="\" set "TOOLS_ROOT=%TOOLS_ROOT:~0,-1%"

if exist "%TOOLS_ROOT%\codegraph\current\node.exe" goto :run_tools_node
if exist "C:\Tools\codegraph\current\node.exe" goto :run_default_tools_node
for /f "delims=" %%I in ('where node.exe 2^>nul') do (
  set "PATH_NODE=%%I"
  goto :run_path_node
)
if exist "%APPDATA%\Antigravity\bin\agy-node.exe" goto :run_agynode_exe
if exist "%APPDATA%\Antigravity\bin\agy-node.cmd" goto :run_agynode_cmd
if exist "%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" goto :run_local_agy
if exist "%ProgramFiles%\Antigravity\Antigravity.exe" goto :run_prog_agy
if exist "%ProgramFiles(x86)%\Antigravity\Antigravity.exe" goto :run_prog86_agy
echo [ag-forge] Node.js runtime not found for built-in agy-fast MCP server. 1>&2
exit /b 1

:run_tools_node
"%TOOLS_ROOT%\codegraph\current\node.exe" "%ENTRY%" %*
exit /b %ERRORLEVEL%

:run_default_tools_node
"C:\Tools\codegraph\current\node.exe" "%ENTRY%" %*
exit /b %ERRORLEVEL%

:run_path_node
"%PATH_NODE%" "%ENTRY%" %*
exit /b %ERRORLEVEL%

:run_agynode_exe
"%APPDATA%\Antigravity\bin\agy-node.exe" "%ENTRY%" %*
exit /b %ERRORLEVEL%

:run_agynode_cmd
call "%APPDATA%\Antigravity\bin\agy-node.cmd" "%ENTRY%" %*
exit /b %ERRORLEVEL%

:run_local_agy
set "ELECTRON_RUN_AS_NODE=1"
"%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" "%ENTRY%" %*
exit /b %ERRORLEVEL%

:run_prog_agy
set "ELECTRON_RUN_AS_NODE=1"
"%ProgramFiles%\Antigravity\Antigravity.exe" "%ENTRY%" %*
exit /b %ERRORLEVEL%

:run_prog86_agy
set "ELECTRON_RUN_AS_NODE=1"
"%ProgramFiles(x86)%\Antigravity\Antigravity.exe" "%ENTRY%" %*
exit /b %ERRORLEVEL%

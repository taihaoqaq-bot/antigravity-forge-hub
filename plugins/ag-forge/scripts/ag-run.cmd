@echo off
setlocal
for %%I in ("%~dp0..") do set "AG_PLUGIN_DIR=%%~fI"
set "MODE=%~1"
if "%MODE%"=="" exit /b 1
shift /1

set "TOOLS_ROOT=%AG_TOOLS_ROOT%"
if "%TOOLS_ROOT%"=="" set "TOOLS_ROOT=C:\Tools"
if "%TOOLS_ROOT:~-1%"=="\" set "TOOLS_ROOT=%TOOLS_ROOT:~0,-1%"

if /i "%MODE%"=="codegraph-mcp" goto :mode_codegraph

set "NODE_USE_ENV_PROXY=0"
set "PLUGIN_ROOT=%AG_PLUGIN_DIR%"
set "AGY_PLUGIN_ROOT=%AG_PLUGIN_DIR%"
set "FALLBACK_MODE="

if /i "%MODE%"=="sidecar" goto :mode_sidecar
if /i "%MODE%"=="fast-mcp" goto :mode_fast_mcp
if /i "%MODE%"=="hook-session" goto :mode_hook_session
if /i "%MODE%"=="hook-guard" goto :mode_hook_guard
echo [ag-forge] Unknown ag-run mode: %MODE% 1>&2
exit /b 1

:mode_sidecar
set "CODEGRAPH_TELEMETRY=0"
set "ENTRY=%AG_PLUGIN_DIR%\sidecars\forge-panel\main.mjs"
goto :find_node

:mode_fast_mcp
set "AGY_FAST_AUTO_UPDATE=off"
set "ENTRY=%AG_PLUGIN_DIR%\fast\mcp-server.mjs"
goto :find_node

:mode_hook_session
set "AGY_FAST_AUTO_UPDATE=off"
set "ENTRY=%AG_PLUGIN_DIR%\lib\session-hook.mjs"
set "FALLBACK_MODE=empty"
goto :find_node

:mode_hook_guard
set "ENTRY=%AG_PLUGIN_DIR%\lib\host-guard.mjs"
set "FALLBACK_MODE=allow"
goto :find_node

:find_node
if not exist "%ENTRY%" goto :node_missing
if exist "%TOOLS_ROOT%\codegraph\current\node.exe" goto :run_tools_node
if exist "C:\Tools\codegraph\current\node.exe" goto :run_default_tools_node
for /f "delims=" %%I in ('where node.exe 2^>nul') do set "PATH_NODE=%%I"& goto :run_path_node
if exist "%APPDATA%\Antigravity\bin\agy-node.exe" goto :run_agynode_exe
if exist "%APPDATA%\Antigravity\bin\agy-node.cmd" goto :run_agynode_cmd
if exist "%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" goto :run_local_agy
if exist "%ProgramFiles%\Antigravity\Antigravity.exe" goto :run_prog_agy
if exist "%ProgramFiles(x86)%\Antigravity\Antigravity.exe" goto :run_prog86_agy
goto :node_missing

:run_tools_node
"%TOOLS_ROOT%\codegraph\current\node.exe" "%ENTRY%" %1 %2 %3 %4 %5 %6 %7 %8 %9
exit /b %ERRORLEVEL%

:run_default_tools_node
"C:\Tools\codegraph\current\node.exe" "%ENTRY%" %1 %2 %3 %4 %5 %6 %7 %8 %9
exit /b %ERRORLEVEL%

:run_path_node
"%PATH_NODE%" "%ENTRY%" %1 %2 %3 %4 %5 %6 %7 %8 %9
exit /b %ERRORLEVEL%

:run_agynode_exe
"%APPDATA%\Antigravity\bin\agy-node.exe" "%ENTRY%" %1 %2 %3 %4 %5 %6 %7 %8 %9
exit /b %ERRORLEVEL%

:run_agynode_cmd
call "%APPDATA%\Antigravity\bin\agy-node.cmd" "%ENTRY%" %1 %2 %3 %4 %5 %6 %7 %8 %9
exit /b %ERRORLEVEL%

:run_local_agy
set "ELECTRON_RUN_AS_NODE=1"
"%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" "%ENTRY%" %1 %2 %3 %4 %5 %6 %7 %8 %9
exit /b %ERRORLEVEL%

:run_prog_agy
set "ELECTRON_RUN_AS_NODE=1"
"%ProgramFiles%\Antigravity\Antigravity.exe" "%ENTRY%" %1 %2 %3 %4 %5 %6 %7 %8 %9
exit /b %ERRORLEVEL%

:run_prog86_agy
set "ELECTRON_RUN_AS_NODE=1"
"%ProgramFiles(x86)%\Antigravity\Antigravity.exe" "%ENTRY%" %1 %2 %3 %4 %5 %6 %7 %8 %9
exit /b %ERRORLEVEL%

:node_missing
if /i "%FALLBACK_MODE%"=="allow" goto :emit_allow
if /i "%FALLBACK_MODE%"=="empty" goto :emit_empty
echo [ag-forge] Node.js runtime not found for mode: %MODE%. 1>&2
exit /b 1

:emit_allow
echo {"decision":"allow"}
exit /b 0

:emit_empty
echo {}
exit /b 0

:mode_codegraph
set "CODEGRAPH_TELEMETRY=0"
if exist "%TOOLS_ROOT%\codegraph\current\node.exe" if exist "%TOOLS_ROOT%\codegraph\current\lib\dist\bin\codegraph.js" goto :run_tools_cg
if exist "C:\Tools\codegraph\current\node.exe" if exist "C:\Tools\codegraph\current\lib\dist\bin\codegraph.js" goto :run_default_cg
for /f "delims=" %%I in ('where codegraph.exe 2^>nul') do set "PATH_CG_EXE=%%I"& goto :run_path_cg_exe
for /f "delims=" %%I in ('where codegraph.cmd 2^>nul') do set "PATH_CG_CMD=%%I"& goto :run_path_cg_cmd
echo [ag-forge] CodeGraph is not installed yet. Run install.ps1 or install CodeGraph globally to enable codegraph_explore MCP. 1>&2
exit /b 1

:run_tools_cg
"%TOOLS_ROOT%\codegraph\current\node.exe" --liftoff-only --disable-warning=ExperimentalWarning --max-semi-space-size=16 "%TOOLS_ROOT%\codegraph\current\lib\dist\bin\codegraph.js" serve --mcp --no-telemetry
exit /b %ERRORLEVEL%

:run_default_cg
"C:\Tools\codegraph\current\node.exe" --liftoff-only --disable-warning=ExperimentalWarning --max-semi-space-size=16 "C:\Tools\codegraph\current\lib\dist\bin\codegraph.js" serve --mcp --no-telemetry
exit /b %ERRORLEVEL%

:run_path_cg_exe
"%PATH_CG_EXE%" serve --mcp --no-telemetry
exit /b %ERRORLEVEL%

:run_path_cg_cmd
call "%PATH_CG_CMD%" serve --mcp --no-telemetry
exit /b %ERRORLEVEL%

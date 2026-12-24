@echo off
setlocal DisableDelayedExpansion
for %%I in ("%~dp0..") do set "AG_PLUGIN_DIR=%%~fI"
set "MODE=%~1"
if "%MODE%"=="" exit /b 1
shift /1

set "EXTRA_ARGS="
:collect_args
if "%~1"=="" goto :args_done
set "EXTRA_ARGS=%EXTRA_ARGS% %1"
shift /1
goto :collect_args
:args_done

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
if /i "%MODE%"=="doctor" goto :mode_doctor
if /i "%MODE%"=="search-log" goto :mode_search_log
echo [ag-forge] Unknown ag-run mode: %MODE% 1>&2
exit /b 1

:mode_sidecar
set "CODEGRAPH_TELEMETRY=0"
set "ENTRY=%AG_PLUGIN_DIR%\sidecars\forge-panel\main.mjs"
goto :resolve_runner

:mode_fast_mcp
set "AGY_FAST_AUTO_UPDATE=off"
set "ENTRY=%AG_PLUGIN_DIR%\fast\mcp-server.mjs"
goto :resolve_runner

:mode_hook_session
set "AGY_FAST_AUTO_UPDATE=off"
set "ENTRY=%AG_PLUGIN_DIR%\lib\session-hook.mjs"
set "FALLBACK_MODE=empty"
goto :resolve_runner

:mode_hook_guard
set "ENTRY=%AG_PLUGIN_DIR%\lib\host-guard.mjs"
set "FALLBACK_MODE=allow"
goto :resolve_runner

:mode_doctor
set "ENTRY=%AG_PLUGIN_DIR%\lib\forge-doctor.mjs"
goto :resolve_runner

:mode_search_log
set "ENTRY=%AG_PLUGIN_DIR%\lib\spill-index.mjs"
goto :resolve_runner

:resolve_runner
if not exist "%ENTRY%" goto :node_missing
set "RUNNER="
set "RUNNER_KIND=node"
set "CACHE_DIR=%LOCALAPPDATA%\ag-forge"
set "CACHE_FILE=%CACHE_DIR%\runtime.cache"

if not "%AG_FORGE_NODE%"=="" if exist "%AG_FORGE_NODE%" set "RUNNER=%AG_FORGE_NODE%"& goto :exec_runner

if not exist "%CACHE_FILE%" goto :probe_runtime
set "CACHED_LINE="
set /p CACHED_LINE=<"%CACHE_FILE%"
if "%CACHED_LINE%"=="" goto :probe_runtime
for /f "tokens=1,* delims=|" %%A in ("%CACHED_LINE%") do set "CACHED_KIND=%%A"& set "CACHED_PATH=%%B"
if "%CACHED_PATH%"=="" goto :probe_runtime
if not exist "%CACHED_PATH%" goto :probe_runtime
if /i "%CACHED_KIND%"=="cmd" goto :probe_runtime
if /i "%CACHED_KIND%"=="cmd2" if exist "%APPDATA%\Antigravity\bin\agy-node.exe" goto :probe_runtime
set "RUNNER_KIND=%CACHED_KIND%"
set "RUNNER=%CACHED_PATH%"
goto :exec_runner

:probe_runtime
for /f "delims=" %%I in ('where node.exe 2^>nul') do call :try_node "%%I"& if defined RUNNER goto :save_cache
if exist "%TOOLS_ROOT%\codegraph\current\node.exe" call :try_node "%TOOLS_ROOT%\codegraph\current\node.exe"
if defined RUNNER goto :save_cache
if exist "%APPDATA%\Antigravity\bin\agy-node.exe" call :try_node "%APPDATA%\Antigravity\bin\agy-node.exe"
if defined RUNNER goto :save_cache
if exist "%APPDATA%\Antigravity\bin\agy-node.cmd" call :try_cmd "%APPDATA%\Antigravity\bin\agy-node.cmd"
if defined RUNNER goto :save_cache
if exist "%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" set "RUNNER=%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe"& set "RUNNER_KIND=electron"& goto :save_cache
if exist "%ProgramFiles%\Antigravity\Antigravity.exe" set "RUNNER=%ProgramFiles%\Antigravity\Antigravity.exe"& set "RUNNER_KIND=electron"& goto :save_cache
if exist "%ProgramFiles(x86)%\Antigravity\Antigravity.exe" set "RUNNER=%ProgramFiles(x86)%\Antigravity\Antigravity.exe"& set "RUNNER_KIND=electron"& goto :save_cache
goto :node_missing

:try_node
if defined RUNNER exit /b 0
"%~1" -e "const p=process.versions.node.split('.').map(Number);process.exit(p[0]>22||(p[0]===22&&p[1]>=13)?0:1)" >nul 2>&1
if not errorlevel 1 set "RUNNER=%~1"& set "RUNNER_KIND=node"
exit /b 0

:try_cmd
if defined RUNNER exit /b 0
setlocal
call "%~1" -e "const p=process.versions.node.split('.').map(Number);process.exit(p[0]>22||(p[0]===22&&p[1]>=13)?0:1)" >nul 2>&1
if errorlevel 1 endlocal & exit /b 0
endlocal & set "RUNNER=%~1"& set "RUNNER_KIND=cmd2"
exit /b 0

:save_cache
if "%LOCALAPPDATA%"=="" goto :exec_runner
if not exist "%CACHE_DIR%" mkdir "%CACHE_DIR%" >nul 2>&1
>"%CACHE_FILE%" echo %RUNNER_KIND%^|%RUNNER%
goto :exec_runner

:exec_runner
if /i "%RUNNER_KIND%"=="cmd2" goto :exec_cmd
if /i "%RUNNER_KIND%"=="cmd" goto :exec_cmd
if /i "%RUNNER_KIND%"=="electron" set "ELECTRON_RUN_AS_NODE=1"
"%RUNNER%" "%ENTRY%"%EXTRA_ARGS%
exit /b %ERRORLEVEL%

:exec_cmd
call "%RUNNER%" "%ENTRY%"%EXTRA_ARGS%
exit /b %ERRORLEVEL%

:node_missing
if /i "%FALLBACK_MODE%"=="allow" goto :emit_guard_fallback
if /i "%FALLBACK_MODE%"=="empty" goto :emit_empty
echo [ag-forge] Node.js ^>= 22.13 runtime not found for mode: %MODE%. 1>&2
exit /b 1

:emit_guard_fallback
if "%AG_FORGE_GUARD_FAIL_CLOSED%"=="1" goto :emit_fail_closed
echo {"decision":"allow"}
exit /b 0

:emit_fail_closed
echo {"decision":"deny","reason":"AG Forge host-guard fail-closed: Node.js >= 22.13 runtime not found."}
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

@echo off
setlocal
set "TOOLS_ROOT=%AG_TOOLS_ROOT%"
if "%TOOLS_ROOT%"=="" set "TOOLS_ROOT=C:\Tools"
if "%TOOLS_ROOT:~-1%"=="\" set "TOOLS_ROOT=%TOOLS_ROOT:~0,-1%"

if exist "%TOOLS_ROOT%\codegraph\current\node.exe" if exist "%TOOLS_ROOT%\codegraph\current\lib\dist\bin\codegraph.js" goto :run_tools_cg
if exist "C:\Tools\codegraph\current\node.exe" if exist "C:\Tools\codegraph\current\lib\dist\bin\codegraph.js" goto :run_default_cg
for /f "delims=" %%I in ('where codegraph.exe 2^>nul') do (
  set "PATH_CG_EXE=%%I"
  goto :run_path_exe
)
for /f "delims=" %%I in ('where codegraph.cmd 2^>nul') do (
  set "PATH_CG_CMD=%%I"
  goto :run_path_cmd
)
echo [ag-forge] CodeGraph is not installed yet. Run install.ps1 or install CodeGraph globally to enable codegraph_explore MCP. 1>&2
exit /b 1

:run_tools_cg
"%TOOLS_ROOT%\codegraph\current\node.exe" --liftoff-only --disable-warning=ExperimentalWarning --max-semi-space-size=16 "%TOOLS_ROOT%\codegraph\current\lib\dist\bin\codegraph.js" serve --mcp --no-telemetry
exit /b %ERRORLEVEL%

:run_default_cg
"C:\Tools\codegraph\current\node.exe" --liftoff-only --disable-warning=ExperimentalWarning --max-semi-space-size=16 "C:\Tools\codegraph\current\lib\dist\bin\codegraph.js" serve --mcp --no-telemetry
exit /b %ERRORLEVEL%

:run_path_exe
"%PATH_CG_EXE%" serve --mcp --no-telemetry
exit /b %ERRORLEVEL%

:run_path_cmd
call "%PATH_CG_CMD%" serve --mcp --no-telemetry
exit /b %ERRORLEVEL%

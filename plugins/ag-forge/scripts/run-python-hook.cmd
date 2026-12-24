@echo off
setlocal DisableDelayedExpansion
rem Backward-compatible forwarding shim for running sessions upgrading from v2.1.x to v2.2.0+
if /i "%~1"=="hook_host_guard.py" goto :fwd_guard
if /i "%~1"=="hook_session_probe.py" goto :fwd_session
if /i "%~2"=="allow" echo {"decision":"allow"} & exit /b 0
echo {}
exit /b 0

:fwd_guard
call "%~dp0ag-run.cmd" hook-guard
exit /b %ERRORLEVEL%

:fwd_session
call "%~dp0ag-run.cmd" hook-session
exit /b %ERRORLEVEL%

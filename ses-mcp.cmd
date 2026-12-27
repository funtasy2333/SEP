@echo off
setlocal DisableDelayedExpansion
set "SES_NODE=%~dp0.ses-runtime\node.exe"
if not exist "%SES_NODE%" set "SES_NODE=node.exe"
"%SES_NODE%" "%~dp0scripts\ses-mcp.cjs"
exit /b %errorlevel%

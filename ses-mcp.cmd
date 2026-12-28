@echo off
setlocal DisableDelayedExpansion
if exist "%~dp0.ses-update\lock" (
  >&2 echo SES upgrade in progress. Reconnect after upgrade or rollback.
  exit /b 1
)
set "SES_NODE=%~dp0.ses-runtime\node.exe"
if not exist "%SES_NODE%" set "SES_NODE=node.exe"
"%SES_NODE%" "%~dp0scripts\ses-mcp.cjs"
exit /b %errorlevel%

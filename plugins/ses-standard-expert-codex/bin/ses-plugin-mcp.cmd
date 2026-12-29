@echo off
setlocal DisableDelayedExpansion
node.exe "%~dp0..\scripts\ses-plugin-mcp.cjs" %*
exit /b %errorlevel%

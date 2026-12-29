@echo off
setlocal DisableDelayedExpansion
node.exe "%~dp0..\scripts\ses-batch.cjs" %*
exit /b %errorlevel%

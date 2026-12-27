@echo off
setlocal
cd /d "%~dp0"
if exist "runtime\node.exe" (
  "runtime\node.exe" --disable-warning=ExperimentalWarning tools\launch.mjs model %*
) else (
  node --disable-warning=ExperimentalWarning tools\cli\src\main.ts %*
)
exit /b %errorlevel%

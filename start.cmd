@echo off
setlocal
cd /d "%~dp0"
if exist "runtime\node.exe" (
  "runtime\node.exe" --disable-warning=ExperimentalWarning tools\launch.mjs
  if errorlevel 1 goto :fail
  exit /b 0
)
where node.exe >nul 2>nul || goto :node
if not exist node_modules\@partscope\store\package.json call npm.cmd ci --no-audit --no-fund
if errorlevel 1 goto :fail
if not exist apps\workshop\web\index.html call npm.cmd run build:workshop
if errorlevel 1 goto :fail
if not exist apps\web\dist\index.html call npm.cmd run build
if errorlevel 1 goto :fail
node.exe --disable-warning=ExperimentalWarning tools\launch.mjs
if errorlevel 1 goto :fail
exit /b 0
:node
echo Please install Node.js 26.15.1 or newer and npm 11, or use the Windows portable archive.
:fail
if not defined PS_NO_OPEN pause
exit /b 1

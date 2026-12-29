@echo off
setlocal
cd /d "%~dp0"
set "RADAR_NODE=node"
where.exe node.exe >nul 2>nul
if errorlevel 1 if exist "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe" set "RADAR_NODE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
"%RADAR_NODE%" -e "process.exit(typeof require('node:sqlite').StatementSync.prototype.iterate==='function'?0:1)" >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 LTS from https://nodejs.org/ and try again.
  pause
  exit /b 1
)
"%RADAR_NODE%" server.mjs --open
if errorlevel 1 pause

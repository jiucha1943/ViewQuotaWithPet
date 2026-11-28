@echo off
if not exist "%~dp0node_modules\electron\dist\electron.exe" (
  echo Please run npm ci in this directory first.
  pause
  exit /b 1
)
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0"

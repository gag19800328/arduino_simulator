@echo off
setlocal
chcp 65001 >nul
set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"
cd /d "%ROOT_DIR%"

if not exist "dist\index.html" (
  echo [ERROR] dist\index.html not found. Please run: npm.cmd run build
  pause
  exit /b 1
)

if not exist "tools\arduino-cli\arduino-cli.exe" (
  echo [Setup] Downloading Arduino CLI and Arduino AVR core...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT_DIR%\scripts\setup-arduino-cli.ps1"
)

rem Copy server scripts to TEMP to avoid Node.js 22.12.0 CJK path issue
set "RUN_DIR=%TEMP%\arduino_scratch_server"
if not exist "%RUN_DIR%" mkdir "%RUN_DIR%"
copy /y "%ROOT_DIR%\scripts\serve-standalone.mjs" "%RUN_DIR%\serve-standalone.mjs" >nul
copy /y "%ROOT_DIR%\scripts\arduino-cli-service.mjs" "%RUN_DIR%\arduino-cli-service.mjs" >nul
node "%RUN_DIR%\serve-standalone.mjs" --root "%ROOT_DIR%" %*
pause

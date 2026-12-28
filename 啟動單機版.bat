@echo off
chcp 65001 >nul
cd /d "%~dp0"

if not exist "dist\index.html" (
  echo [提示] 找不到已建置的 dist\index.html，請先執行 npm.cmd run build。
  pause
  exit /b 1
)

if not exist "tools\arduino-cli\arduino-cli.exe" (
  echo [首次啟動] 正在下載 Arduino CLI 與 Arduino AVR 核心...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup-arduino-cli.ps1"
)

rem 將啟動腳本複製到 TEMP 執行，避免 Node.js 22.12.0 在中文路徑載入模組失敗
set "RUN_DIR=%TEMP%\arduino_scratch_server"
if not exist "%RUN_DIR%" mkdir "%RUN_DIR%"
copy /y "%~dp0scripts\serve-standalone.mjs" "%RUN_DIR%\serve-standalone.mjs" >nul
copy /y "%~dp0scripts\arduino-cli-service.mjs" "%RUN_DIR%\arduino-cli-service.mjs" >nul
node "%RUN_DIR%\serve-standalone.mjs" --root "%~dp0."
pause

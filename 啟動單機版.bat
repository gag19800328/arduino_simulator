@echo off
chcp 65001 >nul
cd /d "%~dp0"

if not exist "dist\index.html" (
  echo [提示] 找不到已建置的 dist\index.html，請先確認已執行建置。
  pause
  exit /b 1
)

rem Copy lightweight launcher to TEMP so even Node.js 22.12.0 runs cleanly under CJK folder paths
copy /y "%~dp0scripts\serve-standalone.mjs" "%TEMP%\arduino_scratch_server.mjs" >nul
node "%TEMP%\arduino_scratch_server.mjs" "%~dp0dist"
pause

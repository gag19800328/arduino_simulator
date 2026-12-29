@echo off
setlocal
chcp 65001 >nul
set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"
cd /d "%ROOT_DIR%"

rem 1. Locate system Node.js or portable tools\node\node.exe (auto-download if missing)
set "NODE_EXE="
if exist "%ROOT_DIR%\tools\node\node.exe" (
  set "NODE_EXE=%ROOT_DIR%\tools\node\node.exe"
) else (
  where node >nul 2>nul
  if not errorlevel 1 (
    set "NODE_EXE=node"
  )
)

if "%NODE_EXE%"=="" (
  echo [Setup] Node.js is not installed. Downloading portable node.exe ^(no admin rights required^)...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT_DIR%\scripts\setup-portable-node.ps1"
  if exist "%ROOT_DIR%\tools\node\node.exe" (
    set "NODE_EXE=%ROOT_DIR%\tools\node\node.exe"
  ) else (
    echo [ERROR] Failed to prepare portable node.exe. Please check your internet connection.
    pause
    exit /b 1
  )
)

rem 2. Ensure dist\index.html exists (prebuilt in repo; auto-build if npm is available)
if not exist "dist\index.html" (
  where npm.cmd >nul 2>nul
  if not errorlevel 1 (
    if not exist "node_modules" (
      echo [Setup] Installing npm dependencies...
      call npm.cmd install
    )
    echo [Setup] Building frontend dist...
    call npm.cmd run build
  )
)

if not exist "dist\index.html" (
  echo [ERROR] dist\index.html not found. Please pull the latest repository with dist/ included or run: npm.cmd run build
  pause
  exit /b 1
)

rem 3. Download portable Arduino CLI if missing (non-fatal if offline: simulator still works)
if not exist "tools\arduino-cli\arduino-cli.exe" (
  echo [Setup] Downloading Arduino CLI and Arduino AVR core...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT_DIR%\scripts\setup-arduino-cli.ps1"
)

rem 4. Copy server scripts to TEMP to avoid Node.js 22.12.0 CJK path issue
set "RUN_DIR=%TEMP%\arduino_scratch_server"
if not exist "%RUN_DIR%" mkdir "%RUN_DIR%"
copy /y "%ROOT_DIR%\scripts\serve-standalone.mjs" "%RUN_DIR%\serve-standalone.mjs" >nul
copy /y "%ROOT_DIR%\scripts\arduino-cli-service.mjs" "%RUN_DIR%\arduino-cli-service.mjs" >nul
"%NODE_EXE%" "%RUN_DIR%\serve-standalone.mjs" --root "%ROOT_DIR%" %*
pause

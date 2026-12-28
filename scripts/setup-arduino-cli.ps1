# 下載 Arduino CLI 到專案 tools/arduino-cli，並安裝 Arduino AVR 核心與常用程式庫。
# 用法：powershell -ExecutionPolicy Bypass -File scripts\setup-arduino-cli.ps1
param(
  [string]$Version = '1.6.1',
  [string[]]$Cores = @('arduino:avr'),
  [string[]]$Libraries = @('Servo')
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$projectRoot = Split-Path -Parent $PSScriptRoot
$toolDir = Join-Path $projectRoot 'tools\arduino-cli'
$cliExe = Join-Path $toolDir 'arduino-cli.exe'

# Arduino 工具鏈（avr-gcc）在 Windows 對非 ASCII 路徑支援不佳，
# 若專案路徑含中文等字元，核心資料改放在 %LOCALAPPDATA%\ArduinoScratch。
function Test-AsciiPath([string]$p) { return ($p -match '^[\x00-\x7F]*$') }
if (Test-AsciiPath $projectRoot) {
  $dataRoot = Join-Path $toolDir 'data'
} else {
  $dataRoot = Join-Path $env:LOCALAPPDATA 'ArduinoScratch\arduino-data'
}

New-Item -ItemType Directory -Force -Path $toolDir | Out-Null
New-Item -ItemType Directory -Force -Path $dataRoot | Out-Null

if (-not (Test-Path $cliExe)) {
  $url = "https://github.com/arduino/arduino-cli/releases/download/v$Version/arduino-cli_${Version}_Windows_64bit.zip"
  $zip = Join-Path $env:TEMP "arduino-cli_${Version}.zip"
  Write-Host "[1/3] 下載 Arduino CLI v$Version ..."
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
  Expand-Archive -Path $zip -DestinationPath $toolDir -Force
  Remove-Item $zip -Force
} else {
  Write-Host "[1/3] 已存在 Arduino CLI：$cliExe"
}

$env:ARDUINO_DIRECTORIES_DATA = Join-Path $dataRoot 'data'
$env:ARDUINO_DIRECTORIES_DOWNLOADS = Join-Path $dataRoot 'staging'
$env:ARDUINO_DIRECTORIES_USER = Join-Path $dataRoot 'user'

& $cliExe version

Write-Host "[2/3] 更新索引並安裝核心：$($Cores -join ', ')"
& $cliExe core update-index
foreach ($core in $Cores) { & $cliExe core install $core }

Write-Host "[3/3] 安裝程式庫：$($Libraries -join ', ')"
foreach ($lib in $Libraries) { & $cliExe lib install $lib }

Write-Host ''
Write-Host "完成！Arduino CLI：$cliExe"
Write-Host "核心資料目錄：$dataRoot"

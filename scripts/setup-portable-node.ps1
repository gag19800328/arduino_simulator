# 下載免安裝版 Node.js (node.exe) 到專案 tools/node，不需系統管理員權限。
# 用法：powershell -ExecutionPolicy Bypass -File scripts\setup-portable-node.ps1
param(
  [string]$Version = '22.24.0'
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$projectRoot = Split-Path -Parent $PSScriptRoot
$nodeDir = Join-Path $projectRoot 'tools\node'
$nodeExe = Join-Path $nodeDir 'node.exe'
$tmpExe = Join-Path $nodeDir 'node.exe.tmp'

if (Test-Path $nodeExe) {
  Write-Host "[Node] 已存在免安裝版 Node.js：$nodeExe"
  & $nodeExe -v
  exit 0
}

$osArch = $env:PROCESSOR_ARCHITEW6432
if (-not $osArch) { $osArch = $env:PROCESSOR_ARCHITECTURE }

if ($osArch -eq 'ARM64') {
  $archTag = 'win-arm64'
} elseif ($osArch -eq 'AMD64' -or [Environment]::Is64BitOperatingSystem) {
  $archTag = 'win-x64'
} else {
  $archTag = 'win-x86'
}

New-Item -ItemType Directory -Force -Path $nodeDir | Out-Null
if (Test-Path $tmpExe) { Remove-Item $tmpExe -Force }

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$zipName = "node-v$Version-$archTag"
$zipUrl = "https://nodejs.org/dist/v$Version/$zipName.zip"
$zipPath = Join-Path $env:TEMP "$zipName.zip"

try {
  Write-Host "[1/2] 下載免安裝版 Node.js v$Version ($archTag) ..."
  Invoke-WebRequest -Uri $zipUrl -OutFile $zipPath -UseBasicParsing

  Write-Host "[2/2] 解壓縮 node.exe 至 $nodeDir ..."
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $archive = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
  try {
    $entryName = "$zipName/node.exe"
    $entry = $archive.Entries | Where-Object {
      $_.FullName -replace '\\', '/' -eq $entryName
    } | Select-Object -First 1

    if (-not $entry) {
      throw "壓縮檔中找不到 $entryName"
    }
    [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $tmpExe, $true)
  } finally {
    $archive.Dispose()
  }
} catch {
  Write-Warning "ZIP 下載或解壓失敗（$($_.Exception.Message)），改為直接下載 node.exe ..."
  if (Test-Path $tmpExe) { Remove-Item $tmpExe -Force }
  $directUrl = "https://nodejs.org/dist/v$Version/$archTag/node.exe"
  Invoke-WebRequest -Uri $directUrl -OutFile $tmpExe -UseBasicParsing
} finally {
  if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
}

Move-Item -Path $tmpExe -Destination $nodeExe -Force
$ver = & $nodeExe -v
Write-Host "完成！免安裝版 Node.js $ver：$nodeExe"

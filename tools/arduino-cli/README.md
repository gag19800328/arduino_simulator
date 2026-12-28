# Arduino CLI（專案內建）

此資料夾存放專案使用的 [Arduino CLI](https://github.com/arduino/arduino-cli)（目前版本 `1.6.1`），供網頁中的「驗證」與「上傳」按鈕呼叫。

- `arduino-cli.exe`（約 43 MB）不納入 Git 版本控制，首次執行 `啟動單機版.bat` 時會自動下載。
- 也可手動安裝／更新：

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup-arduino-cli.ps1
```

腳本會安裝 `arduino:avr` 核心（Uno / Nano / Mega / Leonardo）與 `Servo` 程式庫。

> 由於 Arduino 編譯工具鏈（avr-gcc）在 Windows 上不支援含中文的路徑，若專案位於中文資料夾，核心資料會放在 `%LOCALAPPDATA%\ArduinoScratch\arduino-data`；否則放在本資料夾的 `data/`。

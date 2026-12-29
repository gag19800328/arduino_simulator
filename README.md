# Scratch 3 → Arduino C/C++ 即時轉譯器

以現代網頁技術（**React + TypeScript + Vite + Google Blockly Zelos**）打造的 **Scratch 3 即時轉譯 Arduino C/C++** 工具。
目前支援 **Windows 單機離線執行**，純前端架構設計讓未來部署為**線上網頁版**幾乎零改動！

## 核心功能

- **Scratch 3 風格積木工作區**：採用 Blockly `zelos` 渲染器與繁體中文分類（事件、控制、腳位、元件、序列埠、運算、變數、函式、備註）。
- **即時 Arduino C/C++ 轉譯**：拖拉、修改積木立即更新 `.ino` 程式碼，含語法高亮、行號、自動 `pinMode()` / `Serial.begin(9600)` / `#include <Servo.h>` 與超音波輔助函式產生。
- **智慧 Scratch → Arduino 結構轉換**：使用「當綠旗被點擊時」搭配「重複無限次」時，自動將迴圈前的初始化放入 `setup()`、迴圈內容放入 `loop()`；同時支援直接使用 `setup` / `loop` 起點。
- **匯入標準 Scratch 3 (`.sb3`) 專案**：直接在瀏覽器離線解析 `.sb3` 壓縮檔，選擇角色後轉換成積木並即時轉譯為 Arduino C/C++（舞台外觀等無法對應硬體的積木會保留為註解提示）。
- **專案管理與內建範例**：內建 4 個教學範例（LED 閃爍、按鈕控制 LED、PWM 呼吸燈、超音波倒車雷達），支援複製程式碼、匯出 `.ino`、儲存／開啟 `.json` 專案與自動暫存。
- **內建 Arduino CLI 驗證與上傳**：程式碼面板提供「驗證」與「上傳」按鈕，可選擇開發板（Uno / Nano / Mega 2560 / Leonardo）與連接埠，直接編譯並燒錄到 Arduino，編譯錯誤會標示在對應程式碼行（詳見 [tools/arduino-cli/README.md](tools/arduino-cli/README.md)）。

## 單機版啟動方式

### 方式一：雙擊啟動（推薦，免管理員權限／免預裝 Node.js）
直接雙擊專案目錄中的 **`啟動單機版.bat`**：
- 專案已內附建置完成的 `dist/` 靜態網頁檔，下載後可直接執行，不需先跑 `npm run build`。
- 若電腦尚未安裝 Node.js（或無系統管理員權限），腳本會自動下載免安裝版 `node.exe` 至 `tools/node/`，並自動下載 `arduino-cli.exe` 至 `tools/arduino-cli/`，隨後啟動本機離線伺服器並開啟瀏覽器。

### 方式二：指令啟動
```powershell
# 開發模式（即時熱更新）
npm.cmd run dev

# 建置正式靜態檔（輸出至 dist/）
npm.cmd run build

# 執行單元測試
npm.cmd test
```

> **Windows + Node.js v22.12.0 提醒**：若專案位於含中文路徑的資料夾（如 `D:\程式教育\...`），Node.js `v22.12.0` 已知有 CJK 路徑載入錯誤，建議升級至 Node.js `v22.13+`（或最新 LTS）；直接雙擊 **`啟動單機版.bat`** 已內建自動相容處理，可直接離線開啟使用。

## 未來轉換為線上版

本專案 100% 為純前端靜態 Web App（Vite 已設定 `base: './'`）：
- 執行 `npm.cmd run build` 後，直接將 `dist/` 資料夾部署至 **GitHub Pages、Vercel、Cloudflare Pages 或 Netlify** 即可立刻成為線上版。
- 後續若要擴充**線上直接燒錄 Arduino**，可直接在瀏覽器端串接 Web Serial API；若要加入**互動電路模擬器**，可直接掛載新的右側／底部面板元件，不影響既有轉譯引擎。

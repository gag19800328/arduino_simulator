# Scratch 3 → Arduino C/C++ 即時轉譯器

以現代網頁技術（**React + TypeScript + Vite + Google Blockly Zelos**）打造的 **Scratch 3 即時轉譯 Arduino C/C++ 與硬體電路模擬器**。
支援 **Windows 單機離線執行**，同時內建 **瀏覽器端 WebAssembly `avr-gcc` 編譯器與 Web Serial 燒錄／序列埠監控**，可直接部署為純前端**線上網頁版**！

## 核心功能

- **Scratch 3 風格積木工作區**：採用 Blockly `zelos` 渲染器與繁體中文分類（事件、控制、腳位、元件、序列埠、運算、變數、函式、備註，並支援 FabLab-NKNU 5016B 智慧數控教具板積木）。
- **即時 Arduino C/C++ 轉譯**：拖拉、修改積木立即更新 `.ino` 程式碼，含語法高亮、行號、自動 `pinMode()` / `Serial.begin(9600)` / `#include <Servo.h>` 與超音波輔助函式產生。
- **智慧 Scratch → Arduino 結構轉換**：使用「當綠旗被點擊時」搭配「重複無限次」時，自動將迴圈前的初始化放入 `setup()`、迴圈內容放入 `loop()`；同時支援直接使用 `setup` / `loop` 起點。
- **匯入標準 Scratch 3 (`.sb3`) 專案**：直接在瀏覽器離線按需載入解析 `.sb3` 壓縮檔，選擇角色後轉換成積木並即時轉譯為 Arduino C/C++（舞台外觀等無法對應硬體的積木會保留為註解提示）。
- **專案管理與內建範例**：內建 5 個教學範例（LED 閃爍、按鈕控制 LED、PWM 呼吸燈、超音波倒車雷達警報、5016B 智慧數控教具板綜合示範），支援複製程式碼、匯出 `.ino`、儲存／開啟 `.json` 專案與自動暫存。
- **互動式電路模擬器（獨立分頁／可彈出同步視窗）**：
  - 彈出獨立分頁時採用專屬視窗同步 ID（`BroadcastChannel` + Web Lock 隔離），同時開啟多個編輯器分頁也不會互相干擾，並採按需分塊載入以加速啟動。
  - 支援 Arduino Uno、Arduino Nano、麵包板、電阻、LED（加長 `+` 極腳位方便辨識）、按鈕開關（滑鼠按住即按下、放開即釋放，並含隨機機械彈跳），以及完整 **5016B 教具板** 11 項周邊模組（減速馬達、SG90 伺服馬達、HC-SR04 超音波、低電位蜂鳴器、8 顆 RGB 燈條、8×8 LED 矩陣、OLED SSD1306、霍爾感測器、GY-30 光照度、DHT11 溫濕度、KY-023 搖桿）。
  - 支援元件旋轉、**左右／上下鏡像翻轉**、自由走線折點編輯，並即時偵測短路、輸出衝突與過電流警告。
- **數位儲存示波器 (DSO)**：
  - 電路模擬器內建雙通道高阻抗示波器元件（`CH1`、`CH2`、`GND`）與底部停駐式示波器面板，不會影響原電路負載。
  - 仿照真實示波器功能：10×8 格 CRT 畫面、**DC / AC / GND 耦合**、**1× / 10× 探棒倍率**、1-2-5 `V/div` 與垂直位移、100 µs/div–1 s/div 時基與水平位移、**Auto / Normal / Single** 上升／下降緣觸發（Single 模式可完整捕捉 4–12 ms 按鈕機械彈跳）、**AUTO SET**、自動量測（`Vpp`、`Vmax`、`Vmin`、`Vavg`、`Vrms`、`Freq`、`Duty`）與可拖曳時間 (`Δt` / `1/Δt`)／電壓 (`ΔV`) 游標。
- **程式執行波形與變數視窗（獨立分頁／可彈出同步視窗）**：
  - 聚焦程式執行時的腳位與變數波形，通道列分組為 **程式腳位** 與 **變數曲線**，支援步驟／時間軸切換、滾輪縮放平移與凍結畫面。
  - 右側內建可切換的 **程式變數** 監看面板，同時顯示數值（`int` / `float`）與 `String` 文字變數，即時高亮 `前值 → 現值` 變化，並在游標懸停時顯示對應步驟歷史值。
- **瀏覽器 WASM 編譯 + 本機 Arduino CLI 雙模式**：
  - 內建瀏覽器端 **WebAssembly `avr-gcc` 工具鏈**（支援 Uno / Nano / 5016B / Mega 2560，自動連結 `Board5016B`、`Servo`、`Wire`）與 **Web Serial STK500v1 / STK500v2 燒錄／序列埠監控**，在 Chrome / Edge 無須安裝本機工具即可直接編譯與上傳；當本機 Arduino CLI 未安裝核心時也會自動切換使用。
  - 亦支援搭配本機 `arduino-cli.exe` 進行驗證與上傳，編譯錯誤會標示在對應程式碼行（詳見 [tools/arduino-cli/README.md](tools/arduino-cli/README.md)）。

## 單機版啟動方式

### 方式一：雙擊啟動（推薦，免管理員權限／免預裝 Node.js）
直接雙擊專案目錄中的 **`啟動單機版.bat`**：
- 專案已內附建置完成的 `dist/` 靜態網頁檔，下載後可直接執行，不需先跑 `npm run build`。
- 若電腦尚未安裝 Node.js（或無系統管理員權限），腳本會自動下載免安裝版 `node.exe` 至 `tools/node/`，並可協助下載 `arduino-cli.exe` 至 `tools/arduino-cli/`，隨後啟動本機離線伺服器並開啟瀏覽器。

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

## 線上版部署

本專案 100% 為純前端靜態 Web App（Vite 已設定 `base: './'`）：
- 執行 `npm.cmd run build` 後，直接將 `dist/` 資料夾部署至 **GitHub Pages、Vercel、Cloudflare Pages 或 Netlify** 即可立刻成為線上版。
- 線上版已內建 **WebAssembly `avr-gcc` 編譯**與 **Web Serial API 直接燒錄／序列埠監控**，無須後端伺服器即可完成積木撰寫、電路與示波器模擬、編譯與上傳至實體 Arduino。


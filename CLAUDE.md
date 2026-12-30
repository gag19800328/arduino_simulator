# 開發規則

本專案同時提供兩個版本，**每次修改都要一併維護**：

| 版本 | 來源 | 使用方式 |
| --- | --- | --- |
| 線上版 | GitHub Actions 由 `main` 建置（`.github/workflows/deploy-pages.yml`） | https://gag19800328.github.io/arduino_simulator/ |
| 單機版 | 已提交的 `dist/` + `scripts/serve-standalone.mjs` | 雙擊 `啟動單機版.bat` |

每次修改後：

1. 執行 `npm test` 與 `npm run build`，並把 `dist/` 與原始碼放在同一個 commit。CI 會比對兩者是否一致。
2. 功能有變動時同步更新 `README.md`。
3. 資源一律用相對路徑（Vite `base: './'`）：線上版位於子路徑 `/arduino_simulator/`，單機版位於根路徑。
4. 線上版沒有 `/api/arduino/*` 後端。用到本機 Arduino CLI 的功能，必須在沒有後端時退回瀏覽器 WASM 編譯與 Web Serial。
5. 已儲存的專案與電路（`.json`、localStorage）必須能繼續載入；改變資料格式時在 `circuitValidator.ts` 轉換舊資料並加測試。

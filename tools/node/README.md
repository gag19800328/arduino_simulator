# 免安裝版 Node.js（專案內建）

此資料夾用於存放免安裝版 [Node.js](https://nodejs.org/) 單一執行檔 `node.exe`（不需系統管理員權限安裝），供未安裝 Node.js 的電腦啟動單機版伺服器使用。

- `node.exe` 不納入 Git 版本控制；若系統未安裝 Node.js，首次雙擊 `啟動單機版.bat` 時會自動下載至本資料夾。
- 也可手動下載／更新：

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup-portable-node.ps1
```

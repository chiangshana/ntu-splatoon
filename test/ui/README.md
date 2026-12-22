# 3D 頁的瀏覽器測試

用電腦上的 Chrome 假裝是手機，真的去點 3D 頁：登入、噴漆、丟水彈、開 GPS 走路、主持人結束一局……每一項對不對都會印 PASS 或 FAIL。

`npm test` 測的是後端的計算，這裡測的是「畫面上點下去會不會動」。

## 要先有的東西

- 電腦有裝 **Google Chrome**（用的是你自己的 Chrome，不會另外下載）
- 在這個資料夾裝一次套件（只要第一次）：

```bash
cd test/ui
npm install
```

## 怎麼跑

1. 先清空 demo 資料再開（這些測試會註冊一堆假玩家、結束好幾局，**不要在有真實資料的時候跑**）：

   ```bash
   npm run demo -- --reset --no-open
   ```

2. 另一個終端機視窗，到 `test/ui` 跑：

   ```bash
   ADMIN_KEY=$(cat ../../.data/admin-key) node play3d.cjs
   ADMIN_KEY=$(cat ../../.data/admin-key) node features4.cjs
   ```

   最後印 `ALL … PASSED` 就是全過。`ADMIN_KEY` 一定要帶：測試一開始會用主持人密碼結束這一局，讓地圖從白的開始，沒帶的話會有十幾項 FAIL。

Windows 的話把 `ADMIN_KEY=$(cat ../../.data/admin-key)` 換成先打 `set ADMIN_KEY=`（後面貼 `.data\admin-key` 檔案裡的那串字）。

## 每個檔案在測什麼

| 檔案 | 測什麼 | 幾項 |
| --- | --- | --- |
| `play3d.cjs` | 3D 頁從頭玩一次：進場、點總圖噴漆、顏料一層一層往上長、同一人不能連打、隊友接力、塗滿、超大水彈、選單、建築名稱、校外遮罩、GPS 走路留痕跡、主持人結束一局、大家同時看到結算 | 40 |
| `features4.cjs` | 12/20 加的四個功能：射程圈、拋物線、👓 建築透視、🧭 朝前模式（包含假裝往東走、假裝指南針朝西） | 20 |
| `check2d.cjs` | 2D 頁（`/index.html`）主持人區：大魔王預設「不要」、沒有「隨機挑」；大螢幕的大魔王卡片有藏起來。不會印 PASS，直接把看到的印出來自己看 | — |
| `prod-3d.cjs` | **正式網址**只看不寫：打開、等建築畫出來、截圖。不會按「開始玩」，不會在正式資料庫開角色 | — |
| `shot-*.cjs` | 拍說明書（`docs/img/`）用的截圖，不是測試 | — |

截圖都存在 `test/ui/shots/`（不會放上 GitHub）。

## 小提醒

- `play3d.cjs` 跟 `features4.cjs` 一次跑一個，不要同時跑（兩個都會結束這一局）。
- **不要拿 `play3d.cjs`、`features4.cjs` 去測正式網址**，它們會在正式資料庫開假角色、結束大家正在玩的那局。正式網址只用 `prod-3d.cjs`。
- 要測別的網址可以加 `BASE=`，例如 `BASE=http://localhost:3001 node play3d.cjs`。
- 電腦沒有顯示卡也可以跑，3D 是用 Chrome 內建的軟體繪圖（`--use-angle=swiftshader`），只是比較慢。

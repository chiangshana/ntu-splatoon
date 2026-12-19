# 更新日誌

後端每次改了什麼都記在這裡，最新的在最上面。

## 2026-12-19：放上雲端，有固定網址了

手機版 demo 的網址每次開都不一樣，而且要有人的電腦一直開著。這次放到雲端主機，網址固定了，誰打開都能玩：

- 遊戲：https://ntu-splatoon.onrender.com
- 大螢幕：https://ntu-splatoon.onrender.com/screen.html
- 主持人：網址後面加 `/?admin=主持人密碼`（密碼是在 Render 填的 `ADMIN_KEY`）

加了什麼：

- `render.yaml`：Render 的設定。在 Render 選「Blueprint」、選這個 repo 就會照它開好：免費方案、新加坡、建置跟開機指令、健康檢查、`NODE_ENV=production`、`JWT_SECRET` 自己產生，`DATABASE_URL` 跟 `ADMIN_KEY` 開的時候在畫面上填
- 資料庫用 Neon 的免費 PostgreSQL（Render 免費的資料庫 30 天就會被刪掉）
- 專案資料夾變成 git repo，放上 GitHub 的私人 repo（`chiangshana/ntu-splatoon`），push 上去 Render 就會自己重新部署。`.gitignore` 本來就排除了 `node_modules`、`.data`、`.env`、`release`、`build`，我也查過要放上去的檔案裡沒有密碼跟個人資料。`npm run share` 跟 `npm run build:win` 本來就不會把 `.git` 包進去
- README 的「放到雲端主機」改寫成 Render + Neon 的步驟，還有免費方案要注意的地方（15 分鐘沒人用會睡著，下一個人要等大概 1 分鐘）

測試：

- 模擬 Render 的流程：複製一份乾淨的專案（沒有 `node_modules`、`.data`）→ `npm ci --include=dev && npm run build` → 用正式環境的設定 `npm run start:cloud`（另外開一個測試用的資料庫，同學在用的 demo 沒動到）→ 260 項自動測試跟壓力測試都過
- 第二次開機（Render 每次更新都會重開）：沒有新的資料表要建，初始資料重跑沒問題，上一次的資料都還在
- 主持人密碼錯的時候 `/admin/round/end` 回 401；記憶體大概 65 MB（Render 免費的給 512 MB）
- 測完把測試用的資料庫跟複製的專案都刪了
- 放上去之後用正式網址看過（只看不寫，不註冊、不噴漆，免得大家要玩的資料庫裡有測試資料）：首頁、大螢幕、地圖跟建築資料、大魔王選單、加到主畫面要的檔案都回 200；第 1 局自己開始了，有 2 隻大魔王；大螢幕的 QR code 指到固定網址，即時連線（websocket）連得上；模擬 iPhone 打開首頁，https、Service Worker 都正常，一般人看不到主持人那塊，畫面沒有超出去
- 大螢幕會去問一次 `/play/index.html`，回 404 是正常的（還沒有 3D 版，就讓 QR code 指到 2D 頁）

順便改的：

- 說明 PDF（`docs/guide.html`）加了固定網址：第二節最前面多一段「最簡單：直接打開固定網址」，主持人、大螢幕、加到主畫面、限制、遇到問題那些地方也都補上了；更新次數改成 24 次
- README 最上面、「最快的方式」也放了固定網址
- 重做安裝檔跟 zip（裡面的 PDF 是新的）

要注意：

- 免費方案 15 分鐘沒人用會睡著，下一個人打開要等大概 1 分鐘，上台 demo 前自己先打開一次
- `allowDemoFreePaint` 還是 `true`，拿到網址的人在哪裡都能點地圖噴。去戶外真的玩之前要改成 `false`，再 push 上去
- 不要在正式網址上跑 `npm run test:e2e`，會多出一堆測試帳號跟分數

## 2026-12-19：進度與功能說明（PDF）改成 3D 版

原本安裝檔跟 zip 裡的 `NTU-Splatoon-guide.pdf` 是 11/11 的格子版，後來加的東西都沒寫，這次整份重寫。

加了什麼：

- `NTU-Splatoon-guide.pdf` 重寫成 3D 版（23 頁）：做到哪、怎麼開、怎麼玩（噴漆、大魔王、隊友、標記、任務成就、新手教學、格子玩法）、主持人跟大螢幕、數字在哪裡改，後面是程式怎麼分、API、資料庫、測過什麼、每次更新、限制、遇到問題怎麼辦。放了三張截圖（主持人的 2D 頁、手機、大螢幕）
- 原稿放進專案：`docs/guide.html`（用瀏覽器打開就能看），截圖在 `docs/img/`。以前的 PDF 沒有原稿，這次才要整份重打
- `npm run guide`（`scripts/guide-pdf.ts`）：用電腦上的 Chrome（沒有就用 Edge）把原稿印成 PDF，不用另外裝套件。頁碼、紙張大小寫在原稿的 `@page`

改了什麼：

- 修了上一則加的大魔王選單測試：裡面用 `await import(...)`，`npm test` 會過，可是 `npm run typecheck` 會報錯，改成一般的 `import`
- 重新打包了安裝檔跟 zip，裡面換成新的 PDF。zip 變成 5 MB 左右（大部分是 PDF 跟截圖）
- README 補上 `docs/`、`npm run guide`

要注意的：

- PDF 裡寫的「還沒做」也照實寫了：`/play/` 還沒接 12/18 之後的功能、格子版 12/01 的兩個修正（墨水用完不開視野、正式模式只收 GPS）還沒搬到這個資料夾、安裝檔沒在真的 Windows 上試過
- 截圖裡的名字（主持人1559、手機測試4354…）是測試的時候取的，不是真的玩家

## 2026-12-19：主持人在網頁上挑大魔王

上一版指定大魔王要打指令，Windows 的同學不好用，現在網頁上就能選。

加了什麼：

- 主持人網址（有 `?admin=…` 的）打開 2D 頁，右邊多一塊「🎤 主持人」：「下一局的大魔王」可以選隨機挑、我來選（兩個下拉選單挑建築）、不要，再按「⏭ 現在結束這一局」。確認視窗會再講一次下一局是誰
- 新的 `GET /map/boss-candidates`：能當大魔王的建築（照筆畫排）跟一局幾隻，選單就是用這個。不用登入
- 選了「我來選」卻沒挑的話，按結束會叫你先選，這局不會被結束；兩個選一樣的只算一隻

改了什麼：

- 原本只有一顆「現在結束這一局（主持人）」的按鈕，現在跟挑大魔王放在同一塊
- README「主持人指定大魔王」那節改成先教網頁怎麼按，指令放後面
- README「做 Windows 安裝檔」補一句：對試跑的那份跑 e2e 要帶它自己的主持人密碼

打包、測試：

- 重做了 Windows 安裝檔（`release/NTU-Splatoon-Setup.exe`，78 MB）跟 Mac 用的 zip（`release/ntu-splatoon-demo.zip`，1.5 MB），到這一版為止的功能都在裡面
- 用一樣的方法裝一份 Mac 版的試跑：e2e 260 個檢查、壓力測試都過
- 手機版網址（Cloudflare 通道）也整套跑過一次 e2e，都過；再模擬一支 iPhone 走一遍：大螢幕 QR code 指對網址、取名字進場、GPS、加到主畫面要用的檔案、切到噴漆點總圖，都正常
- 用舊的安裝檔裝過的同學，直接裝新的就好，資料庫會自己升級

還沒做、要注意的：

- 安裝檔還是沒在真的 Windows 上跑過
- 安裝檔跟 zip 裡的說明 PDF 還是 11 月的舊版，後來加的（3D 畫布、免密碼進場、隊伍標記、加到主畫面、新手教學、大魔王…）都沒寫，最新的看 README（同一天後來重寫了，見上面那則）
- 這台電腦沒有 `/play/`（3D 版的前端），所以包出去的只有 2D 頁跟大螢幕，QR code 掃了也是進 2D 頁

## 2026-12-19：本局大魔王

每一局挑 2 棟有名的大建築當「大魔王」，給大家一個一起搶的目標。

加了什麼：

- 大魔王要塗 15 層才算佔領（一般是 5 層），塗滿那隊加 50 分（一般是 5 分）。一個人不能連打，所以一定要找隊友接力，配「一起打這裡」的標記剛好
- 開新的一局的時候隨機挑：有真正名字、夠大的建築才能當（工地、棚架、溫室不算），兩隻至少隔 250 公尺，上一局的這局先不出來。挑好就存在那一局，之後改設定也不會影響已經開始的局、以前的局重播
- 主持人結束一局的時候可以指定下一局的大魔王（`POST /admin/round/end` 帶 `nextBosses`），demo 的時候可以讓大家打總圖。給 `[]` 就是下一局不要
- 新成就「👹 打倒大魔王」：親手補上大魔王的最後一發（現在 13 個成就）
- 大螢幕：左下角多一張大魔王的卡片（誰的、幾層），地圖上有「👹 館名 幾層/幾層」的牌子，打倒的時候地圖上面跳大字，結算卡寫大魔王最後是誰的，回放也照那局的大魔王算分
- 2D demo 頁：「點地圖的時候」下面有大魔王清單，點名字切到噴漆、地圖移過去；噴漆的時候大魔王外框是虛線、有牌子；打倒或被洗掉的時候動態會講；換局會講這局是哪幾隻
- 資料庫：每一局（`Round`）多一欄 `bosses`，開 demo 的時候自己加

改了什麼：

- `GET /map/canvas`、`GET /rounds`、`round:ended`、`GET /rounds/:id/replay` 都多了 `bosses`，結算結果也多了 `bosses`。格式寫在 README「本局大魔王」那節
- 2D 頁的結算卡以前只會寫格子數，現在那局是比噴漆分數的話會寫分數、噴漆的 MVP
- 大螢幕的動態不再重複講「解鎖成就 打倒大魔王」（「打倒了大魔王」那條已經講是誰了）

還沒做、要注意的：

- 主持人指定大魔王現在只能用指令，網頁上還沒有按鈕（同一天後來加了，見上面那則）
- 2D 頁要切到噴漆才看得到大魔王打到幾層（不然要多下載 300 多 KB 的建築資料）
- `/play/`（3D 版）要自己把大魔王標出來，接法寫在 README
- 15 層、50 分都是先抓的，玩過再調（`config.ts` 的 `canvas3d.bosses`）
- 測試：單元測試 173 個、`npm run test:e2e` 259 個全過（測試裡前面的局都叫主持人「不要大魔王」，因為那些是照 5 層寫的），壓力測試沒有 500。另外用 Chrome 實際試過：主持人指定總圖、兩個人輪流打到 15 層，2D 頁的清單、牌子、動態，大螢幕的卡片、大字、回放、結算都對，沒有任何錯誤

## 2026-12-19：新手教學、2D 頁也能噴漆

第一次玩的人不知道要幹嘛，所以做了新手教學。順便讓 2D demo 頁也能玩 3D 畫布的噴漆，不用等 3D 版就能把整套玩一遍。

加了什麼：

- 新手教學：地圖左下角一張小卡片，一步一步帶：🎯 噴第一發 → 🔁 換一棟塗 → 💣 丟超大水彈 → 📍 叫隊友過來（拿手機在戶外玩的時候多一步 👟 邊走邊噴）。每一步都要真的做到才算，順序不用照著來
- 全部做完解鎖新成就「🎓 新手畢業」（現在 12 個成就），大螢幕的動態會說「🎓 歡迎新玩家 ○○○！」
- 卡片上有捷徑按鈕（切到噴漆、拿出水彈、開 GPS），手機上不用往下捲去找
- 不想看按「先不用」，想再看按「我的角色」裡的「📖 新手教學」，進度都留著。收起來這件事記在後端，換裝置也一樣
- 2D demo 頁「點地圖的時候」可以切成「🎨 噴漆（3D 畫布）」：點建築噴一發、B 鍵或按鈕丟超大水彈（會畫出會塗到的範圍）、開著 GPS 走路會留走路軌跡。切回「🚶 走路」就是原本的格子玩法
- 資料庫多一張 `TutorialStep`（誰做到哪一步）、`Player` 多一欄 `tutorialHidden`。開 demo 的時候會自己加上去，舊資料留著

改了什麼：

- `GET /players/me/progress` 多了 `tutorial`；`paint:shoot` 的回覆多了 `tutorial`；`PATCH /players/me` 可以送 `tutorialHidden`；Socket.IO 多一個只送給自己的 `tutorial:updated`。格式寫在 README「新手教學」那節
- 大部分成就跟本局任務現在 2D 頁也拿得到了（以前只拿得到「神廟獵人」）
- 修了一個舊 bug：2D 頁「設密碼」視窗的 id 叫 `bind`，瀏覽器會把它變成 `window.bind`，害 Leaflet 在手機上「點兩下放大」直接出錯。改名成 `bind-dialog`，也加了測試擋著
- 2D 頁的地圖框框大小變了（例如登入之後上面多一排字）會重新對齊，以前點的位置可能會偏一點

還沒做、要注意的：

- 已經有的玩家教學會先收起來（當成已經會玩了），想玩的自己按「📖 新手教學」打開。我用「先建玩家、再退回舊的資料表、重開 demo」的方式實際試過：舊玩家是收起來的，之後新來的人會看到教學
- `/play/`（3D 版）還沒接教學，要照 README 那節自己畫卡片；「怎麼做」那句每個前端不一樣，要自己寫
- 測試：單元測試 163 個、`npm run test:e2e` 244 個全過，壓力測試沒有 500。另外用 Chrome 實際點過：照卡片一步一步做到畢業、按卡片上的按鈕不會不小心噴到地圖、大螢幕有歡迎、收起來再打開、重新整理進度還在、手機大小的排版跟點兩下放大。還沒拿真的手機試過

## 2026-12-19：加到手機主畫面（PWA）

遊戲現在可以像 App 一樣放到手機桌面：有自己的圖示，點開是全螢幕、沒有網址列。

加了什麼：

- 圖示：一灘螢光粉的漆，旁邊噴到另外三隊的顏色。`scripts/make-icons.ts` 畫的（`npm run icons`），不用裝任何套件，存在 `public/icons/`。有給 Android 裁成圓形用的版本、iPhone 用的版本，瀏覽器分頁上的小圖也換成這個了（2D 頁跟大螢幕）
- `GET /manifest.webmanifest`：手機看這個知道遊戲叫什麼、圖示是哪張、從主畫面打開哪一頁。有 3D 版（`public/play/index.html`）的話，從主畫面打開就直接進 3D 版
- `public/sw.js`（Service Worker）：只負責沒網路的時候給一頁「連不上伺服器」（`public/offline.html`），其他的照常走網路，所以不會卡在舊版
- `public/pwa.js`：裝好 `sw.js`、記住「現在可以安裝」的時機。`/play/` 想要的話在 `<head>` 加幾行就好，寫在 README
- 2D demo 頁最上面多一顆「📲 加到主畫面」：Android、電腦版 Chrome 按了直接跳安裝；iPhone 按了教你按「分享 → 加入主畫面」，還沒設密碼的人會被提醒先設（iPhone 從主畫面打開記不得瀏覽器裡的角色）。已經是從主畫面打開的就不會出現
- `npm run demo:online` 印網址的時候多一行，提醒手機可以加到主畫面，但網址下次會換

改了什麼：

- `package.json` 多了 `npm run icons`
- `index.html`、`screen.html` 的 `<head>` 多了圖示跟說明書的連結
- README 多了「加到手機主畫面」一節；「放到雲端主機」那邊補上隊伍標記也記在記憶體裡（只能開一台）

還沒做、要注意的：

- 一定要 https 手機才肯裝：手機版 demo（setup 選 `2`）或雲端主機的網址可以，同一個 Wi-Fi 的 `http://192.168…` 不行
- 手機版 demo 每次開網址都不一樣，加到主畫面的圖示只有那一次能用，下次要用新網址重新加。要一直用的話要放到雲端主機
- `/play/` 還要在 `<head>` 加那幾行、放一顆按鈕（照抄 `demo.js` 的 `setupInstall`）
- 測試：單元測試 152 個、`npm run test:e2e` 232 個全過，壓力測試沒有 500。另外用 Chrome 實際試過：Chrome 認得是可以安裝的 App（沒有任何問題）、按鈕會出現、沒網路重新整理會看到「連不上伺服器」、網路回來按「再試一次」回到遊戲、用 iPhone 的樣子開會出現教學。還沒拿真的手機裝過

## 2026-12-19：隊伍標記（長按地圖叫隊友過來）

上一版做了「看得到隊友在哪」，這版接著做「叫隊友過來」。

加了什麼：

- 隊伍標記：在地圖上長按一個地方（電腦是右鍵），選 📍 來這裡、🎯 一起打這裡、🛡️ 守住這裡、⚠️ 小心，別隊在這。同隊的人地圖上會出現一個一直擴散的圈圈，動態也會講是誰標的、標在哪棟、離你多遠
- 只能從這 4 種選，不能自己打字，不怕有人在上面亂罵人
- 只給同隊看，別隊跟大螢幕都看不到。30 秒後自己不見，每個人同時只有一個（再標一次就換位置），標完要等 3 秒才能再標
- 標在建築上或旁邊 15 公尺內會自動帶上館名；3D 地圖可以直接說點到哪棟（跟噴漆一樣帶 `buildingId`）
- 一局結束全部清掉
- 標記只放在後端的記憶體裡，沒有新的資料表，不用 migration
- 2D demo 頁：右鍵（手機長按）地圖跳出選單，隊友標的會在動態裡講，點那一行地圖就移過去，手機會震一下。選單裡也可以收回自己的標記
- 新的 API：`GET /players/team/pings`、`POST /players/team/pings`、`DELETE /players/team/pings/mine`。新的 Socket.IO 事件：`ping:send`、`ping:clear`（前端送的）、`ping:placed`、`ping:removed`（送給同隊的）
- 新檔案：`src/domain/pings.ts`、`src/services/ping.service.ts`，測試在 `test/pings.test.ts`

改了什麼：

- `config.ts` 的 `game` 多了 `pings`（幾秒不見、冷卻、離建築多近算標那棟）
- `src/buildings.ts` 多了 `nearestBuilding`（離某個點最近的建築）
- CORS 多允許 `DELETE`（前端在別的網址開發、要收回標記的時候才用得到）
- 一局結束的時候會順便清掉標記（`round.service.ts`）

還沒做、要注意的：

- `/play/` 還要接：長按跳選單、畫標記、收 `ping:placed`、`ping:removed`。接法在 README 的「隊伍標記」那節。標記在畫面外的時候，可以在畫面邊邊放一個箭頭指過去
- 手機長按是用 Chrome 的手機模式模擬的，還沒拿真的手機試過
- 測試：單元測試 143 個、`npm run test:e2e` 227 個全過，壓力測試沒有 500。另外用瀏覽器開兩個同隊的 2D 頁試過：右鍵標、隊友看到、點動態移過去、標太快會擋、收回，手機模式長按也會跳選單，而且不會順便走過去

## 2026-12-18（深夜）：成就、本局任務、縮時回放

加了什麼：

- 建築紀錄：建築每被打中一下就記一筆（新的資料表 `BuildingHit`，被擋下來的不算），記是塗還是洗、打完變成哪隊幾層。以前只存每棟最後的樣子，現在有過程了，回放、成就、任務都靠這個
- 本局任務：每局從 6 個任務裡抽 3 個（「丟 2 顆超大水彈」「塗到 5 棟不同的建築」「洗掉別隊 3 層漆」這種），大家拿到的一樣，進度是自己的。完成一個補 30 墨水，滿了就補到滿為止。在教室點地圖玩的時候不會抽到要走路的任務
- 成就：11 個，永久的，一局結束不會清掉。噴漆的（第一發、百發百中、校園巡禮、一石三鳥…）、找到全部神廟的「神廟獵人」、一局結束發的「本局 MVP」「勝利的滋味」。清單在 `src/domain/achievements.ts`
- 縮時回放：`GET /rounds/:id/replay` 給一整局的水花跟建築紀錄。大螢幕一局結束的時候先把整局快轉成 20 秒播一次（分數長條也跟著跑），播完再跳結算。`/screen.html?replay=3` 可以重播以前的局
- 大螢幕：地圖左下角多了這局的任務（幾個人完成了），動態多了解鎖成就、完成任務
- 2D demo 頁：右邊多了「本局任務」「成就」，自己解鎖、完成的時候動態會講，隊友解鎖成就也會講
- 新的 API：`GET /achievements`、`GET /missions`、`GET /players/me/progress`、`GET /rounds/:id/replay`。新的 Socket.IO 事件：`achievement:unlocked`、`mission:completed`（都是送給所有人的）
- 新檔案：`src/domain/achievements.ts`、`missions.ts`、`replay.ts`，`src/services/progress.service.ts`、`replay.service.ts`，`src/routes/progress.routes.ts`，測試在 `test/achievements.test.ts`、`missions.test.ts`、`replay.test.ts`

改了什麼：

- `paint:shoot` 的回覆多了 `achievements`、`missions`、`bonusInk`。完成任務的話 `ink` 是補完之後的
- 結算結果的 `canvasMvp` 多了 `playerId`
- 資料表多了三張（`BuildingHit`、`PlayerAchievement`、`MissionDone`），migration 是 `20261218200000_hits_achievements_missions`，demo 開機時會自己套用，舊的資料不受影響
- `config.ts` 的 `canvas3d` 多了 `missions`（一局抽幾個、補多少墨水）跟 `replayMaxEvents`（回放最多幾筆）

還沒做、要注意的：

- 累計的成就從現在開始算，以前噴的不算；以前的局重播只會有地上的水花（沒有建築紀錄）
- `/play/` 還要接：跳成就、任務的通知，結算畫面要不要放回放。接法在 README 的「成就跟本局任務」「縮時回放」
- 測試：單元測試 128 個、`npm run test:e2e` 204 個全過，壓力測試跑三次都沒有 500。壓力測試那種很多人同時打同一棟的情況，我另外對過回放播完的每一棟都跟畫布一樣

## 2026-12-18（晚上）：角色、隊友位置、大螢幕、雲端開機指令

角色跟隊友位置：
- 每個人有一隻動物當角色，預設就是名字裡那隻（「匿名的浣熊」就是浣熊），可以自己換。24 種，每種有英文代號給前端對 3D 模型，還有先頂著用的 emoji
- 隊友的位置會即時轉給同隊：Socket.IO 的 `teammate:moved`、`teammate:hidden`，剛進遊戲用 `GET /players/team` 拿一次
- 隱私：只給同隊、只有人在校園裡才給、兩分鐘沒動就不給、自己可以關掉
- 同一個人的位置最多每秒轉一次，但最後停的位置一定會送到（`src/lib/throttle.ts`）
- 新的 API：`GET /avatars`、`PATCH /players/me`（換角色、開關分享）、`GET /players/team`。`canvas:painted` 多帶噴的人的 `avatar`
- 資料表：`Player` 多了 `avatar`、`sharePosition`，migration 是 `20261218180000_avatar_teammates`，demo 開機時會自己套用

大螢幕（`/screen.html`，投影用）：
- 整個校園的建築跟水花照隊伍顏色畫，各隊分數的長條、即時動態（誰塗滿了哪棟、丟超大水彈、洗白別隊的）、倒數
- 右下角有 QR code，掃了就打開遊戲、取個名字就加入。圖是後端的 `GET /qr.svg` 產生的，用 demo 本來就有裝的套件，沒有加新套件
- 一局結束跳出大大的結算跟 MVP
- 不用登入：Socket.IO 新增「觀戰」連線（`{ spectator: true }`），只收得到大家都看得到的事件
- `npm run demo` 開好之後會印大螢幕的網址（手機版會印 https 的）

其他：
- 從 `NTU Splatoon` 那個資料夾把 `npm run start:cloud` 搬過來（建資料表、放初始資料、開後端）。在自己電腦用正式環境的設定跑過
- 2D demo 頁：自己的位置改成角色、看得到隊友、右邊多了「我的角色」可以換動物跟關掉分享
- CORS 多允許 `PATCH`（前端在別的網址開發的時候才用得到）
- README 多了「角色跟隊友位置」「大螢幕」「放到雲端主機」三節，「免密碼進場」那節搬到 3D 畫布後面
- 測試：單元測試 107 個、`npm run test:e2e` 173 個全過，壓力測試沒有 500

## 2026-12-18：免密碼進場（取個名字就玩）

組內 12/09 預演的下一步第 1 項。以前一進去要打帳號密碼，每次都要打很煩，現在改成像 Google 共編那樣，一進去就幫你想好一個名字。

- 新的 API：
  - `GET /auth/name`：拿一個預設名字，「形容詞 + 動物」，像「匿名的浣熊」「喝珍奶的烏賊」，挑現在沒人用的
  - `POST /auth/guest`：名字跟隊伍都可以不給，直接進場、拿到通行證
  - `POST /players/me/password`：設密碼（綁定帳號），設了之後換裝置也能用名字 + 密碼登入；已經有密碼的話是改密碼，要給舊的
- 隨機分派隊伍搬進後端了（從 `NTU Splatoon` 那個資料夾拿過來）：隊伍沒給或給 `"random"`，就分到人最少的那隊。`/auth/login` 註冊的時候也能用
- 資料表：`Player` 的密碼可以是空的（還沒設密碼的人）。migration 是 `20261218120000_guest_login`，demo 開機時會自己套用，舊的帳號不受影響
- 還沒設密碼的名字不能用 `/auth/login` 登入（回 `409 NICKNAME_TAKEN`），不然別人隨便打個密碼就變成他了
- `/players/me` 多了 `hasPassword`；找不到玩家的時候改回 `401`（以前是 404），前端看到 401 才把存著的通行證丟掉
- 新檔案：`src/domain/names.ts`（名字清單，想加形容詞或動物就改這裡）、`src/domain/teams.ts`，測試在 `test/names.test.ts`、`test/teams.test.ts`
- 2D demo 頁：
  - 進場畫面改成取名字的，有「🎲 換一個」，隊伍選單第一個是隨機分派，下面可以切到「用密碼登入」
  - 進遊戲後上面多一顆「🔒 設密碼」；沒設密碼按登出會先問一次
  - 通行證改存在 `localStorage`，關掉瀏覽器再打開也直接進遊戲。想自己跟自己對打要開無痕視窗
  - 網路剛好斷掉的時候不會把存著的通行證丟掉，只有後端說不能用了才丟
- README 多了「免密碼進場」一節，裡面有給 `/play/` 前端的對接步驟
- `npm run test:e2e` 多了 19 個檢查，現在 152 個全過；單元測試 93 個全過

## 2026-12-01：3D 畫布的後端（組內規格書 v1.1）

這一版放在另一個資料夾 `NTU Splatoon 3D`，原本的 `NTU Splatoon` 沒有動。前端（`public/play/`）是前端同學在做的，這次只做後端。

加了什麼：

- 4 隊螢光色：螢光粉、螢光青、螢光綠、螢光橘。新註冊只能選這 4 隊；以前的紅隊、藍隊留在資料庫，舊帳號照樣能登入、還是在原本的隊。`GET /map/grid` 的隊伍多了 `joinable`，2D 頁面的隊伍選單只列能加入的
- 建築清冊 `src/data/ntu-buildings.json`：`npm run osm:buildings`（`scripts/osm-buildings.ts`）照規格書第 4 節從 OSM 抓，401 棟，243 棟有真正的名字
- 新的資料表 `BuildingState`（每棟建築這局塗到第幾層）、`InkSplatter`（地上的每一個水花），`Player` 多一欄 `walkCarryMeters`（走路回墨水用）。migration 是 `20261201120000_canvas3d`
- 新的 API：`GET /map/buildings`、`GET /map/canvas`（多給一個 `rules`，前端不用寫死數字）、`POST /paint/shoot`
- 新的 Socket.IO 事件：前端送 `paint:shoot`，後端廣播 `canvas:painted` 給所有人
- 規則照規格書 2.2：建築 5 發從 1 樓塗滿、同一個人不能連打同一棟、塗滿有 10 秒保護期、別隊一發洗一層；被擋下來的時候地上照樣留水花、照扣墨水，回中文提示。三種噴法（單發、超大水彈、走路軌跡）的墨水、冷卻、分數在 `config.ts` 的 `canvas3d`
- 一局結束的結果多了每隊的佔領棟數、水花數、總分，還有 3D 的 MVP（`canvasMvp`）。這局有人在 3D 畫布得分就比總分（`decidedBy: "points"`），都只玩 2D 就照以前比格子（`decidedBy: "cells"`）。畫布不用清，下一局的 `roundId` 本來就是新的
- `allowDemoFreePaint` 改成 `false`（戶外真的玩）的時候：要 60 秒內有 GPS 位置、落點在 45 公尺內，而且走路每 10 公尺回 5 墨水
- `location:update` 可以帶 `claimGrid: false`：3D 頁面走路的時候帶這個，就不會順便塗 2D 的格子、被扣墨水
- `scripts/demo.ts`：資料表改過、可是 Prisma 的程式還是舊的，開機時會自己重新產生。用前端同學說的「把新檔案複製進 app 資料夾」更新的人不會重跑 `npm install`，不做這步一開就會壞。有 `public/play/` 的話先開 3D 版，2D 版還在網址最後面不加 `/play/` 的地方

跟規格書不一樣、或是規格書沒寫的：

- 前端放在 `public/play/`，不是規格書寫的 `public/3d.html`（照前端同學的更新說明）
- 帶了 `buildingId` 的話，落點要在那棟 60 公尺內，不然回 `NOT_ON_BUILDING`；沒有這棟回 `UNKNOWN_BUILDING`。3D 地圖斜著看，點到高樓的時候地面上的點會在建築後面，所以放寬一點
- 走路回墨水跟射程一樣，只有 `allowDemoFreePaint` 是 `false` 才有（規格書第 9 節 Phase 2 是這樣排的），在教室點地圖走路不會回
- 單發、水彈的冷卻是每個人、每種噴法分開算
- 館名第 3 順位要用原型裡的 45 棟對照表，我手上沒有原型，`NTU_KNOWN_BUILDINGS` 先空著
- 建築數量 401 棟比規格書的範例（148）多，主要是 75 個沒名字的棚架、雨遮，規格書的步驟沒有說要丟掉，先留著

怎麼測過的：

- 單元測試 83 個都過（多了 30 個：3D 畫布的規則、分數、多邊形計算、建築清冊的檢查、3D 分數決定輸贏）
- 端到端 133 個檢查都過（多了 28 個），規格書第 9 節的聯合驗收也在裡面：兩個同隊的人輪流打總圖、一層一層塗滿 5 樓，一個人連打第 2 發被擋但地上照樣留水花，重新拿畫布戰況還在，別隊在保護期內洗不動
- 壓力測試連跑 3 次沒有 500：四個人同時對同一棟噴單發、丟水彈，建築的層數都合理
- 模擬同學的更新方式：用舊的 2D 版做一份舊資料（紅隊的帳號），再拿舊的 Prisma 程式開這一版 → 自動更新 Prisma、建好新的資料表、舊帳號登得進去、可以噴漆、新註冊不能選紅隊

還沒做的：

- 縮圈任務、陣營隨機分派：前端同學說現在是前端模擬的，後端還沒有
- 前端 `/play/` 還沒接到這一版的後端一起測過（我手上沒有前端的檔案）
- Windows 安裝檔、說明 PDF 還沒更新成 3D 版

## 2026-11-11：Windows 安裝檔（exe）

加了什麼：

- `release/NTU-Splatoon-Setup.exe`（78 MB）：用 Windows 的同學點兩下、按下一步就裝好，桌面會有「NTU Splatoon」，點兩下就會問要怎麼開（1 一般、2 手機版、3 清資料）。裡面已經包好 Windows 版的 Node.js 跟所有套件，不用另外裝 Node.js、不用解壓縮、不用等 `npm install`，沒網路也裝得起來
- 裝在使用者自己的資料夾（`%LOCALAPPDATA%\Programs\NTU Splatoon`），不用管理員權限。開始選單有「進度與功能說明」跟「解除安裝」，「設定 → 應用程式」裡也看得到。再裝一次新版會更新程式，遊戲資料留著
- `npm run build:win`：在 Mac 上做安裝檔（`scripts/build-windows.ts`，要先 `brew install makensis`）。只裝跑 demo 要用的套件、而且是 Windows 版的；Windows 版的 Node.js 從 nodejs.org 下載，對過官方的 SHA256 才用
- `npm run build:win -- --check-on-this-mac`：用一樣的方法裝一份 Mac 版的，在 Mac 上先試跑，確定套件沒有少
- 新的 `scripts/windows/installer.nsi`（安裝檔長怎樣）、`scripts/windows/icon.ico`（紅藍對半加一滴墨水的圖示）

改了什麼：

- 「要怎麼開？」的選單搬進 `scripts/demo.ts`（`--menu`），`setup.command`、`setup.bat`、Windows 安裝版都用同一個。`setup.bat` 不用再自己處理中文的選單，比較不會被 Windows 看錯
- `--pause-on-error`：出錯的時候先停住、按 Enter 才關（安裝版的捷徑會帶），不然視窗一下就不見了
- 內建資料庫第一次建的時候指定 UTF-8（`--encoding=UTF8 --locale=C`）。不指定的話，系統語言是繁體中文的 Windows 很可能會讓資料庫用 BIG5，然後直接建不起來。已經有的 `.data` 不受影響
- Windows 的黑色視窗標題改成「NTU Splatoon」
- `npm run share` 不會把 `build/` 包進去；`.gitignore` 加了 `build/`

怎麼測過的：

- `--check-on-this-mac` 裝的那份在 Mac 上用選單開起來（直接按 Enter），端到端 105 個檢查都過，套件沒有少，UTF-8 的資料庫也建得起來
- Windows 版的安裝檔有確認裡面 8245 個檔案都在：`node.exe`、Postgres（`postgres.exe`、`initdb.exe`）、Prisma 的 Windows 檔案（`schema-engine-windows.exe`、`query_engine-windows.dll.node`）、esbuild，還有 `.prisma` 這種點開頭的資料夾
- 做的過程中抓到一個：原本刪 Mac 用的 Prisma 檔案是「檔名有 darwin 就刪」，結果資料庫時區資料裡的 `Australia/Darwin` 也會被刪掉，改成只認 Prisma 的檔名

還沒測過的（我只有 Mac）：

- 安裝檔還沒在真的 Windows 電腦上裝過、跑過，要找用 Windows 的同學試
- 終端機印的 QR code 在舊版 Windows 的黑色視窗可能會變形（中文字型會把方塊字當成兩格寬），掃不到的話直接用網址
- 使用者名稱是中文的 Windows 帳號，資料庫的路徑會有中文，理論上可以，但沒試過

## 2026-11-11：進度與功能說明（PDF）

- 新增 `NTU-Splatoon-guide.pdf`（19 頁，內容是中文的進度與功能說明）：做到哪了、怎麼開、怎麼玩、主持人、數字在哪裡改、程式怎麼分、API、資料庫、測過哪些東西、每次更新做了什麼、還沒做的、遇到問題怎麼辦，全部整理在一份，可以直接傳給同學或印出來
- 前五節是給大家看的，第六節開始比較技術
- README 開頭加了一行連到這份 PDF；它會跟著 zip 一起打包
- 檔名用英文是因為 Mac 內建的 zip 不會標示檔名是 UTF-8，中文檔名在 Windows 解壓縮出來很可能會變亂碼

## 2026-11-11：一鍵安裝檔更新、擋亂試密碼、手機 GPS 比較好用

一鍵安裝檔（`setup.command`、`setup.bat`）：

- 點兩下之後會問要怎麼開：`1`（或直接 Enter）一般 demo、`2` 手機版（https 網址＋QR code）、`3` 清掉資料從頭開始（會再問一次，輸入 `y` 才清）。之前手機版跟清資料都要打指令，不會用終端機的同學用不到
- 帶參數的話就不會問，直接照參數開（`./setup.command --online` 這種舊的寫法一樣能用）
- 第二次之後，套件清單（`package-lock.json`）跟資料表（`schema.prisma`）都沒變的話就跳過 `npm install`，幾秒就開好，沒網路也開得起來。有變的話（例如拿到新版的 zip）會自己重裝
- 直接在 zip 裡面點、沒有先解壓縮的話，會說要先解壓縮（Windows 很常這樣）
- 裝套件的時候不再印「有幾個漏洞」「要不要贊助」那些訊息，同學看了只會緊張
- 修掉 `setup.bat` 一個會讓它在 Windows 上一直說「還沒裝 Node.js」的錯：檢查 Node.js 的那行把輸出丟到 `/dev/null`，那是 Mac 的寫法，Windows 要寫 `nul`

擋亂試密碼：

- 手機版的網址是公開的，拿到的人都連得進來。現在同一個帳號 5 分鐘內密碼錯 5 次，就要等到那 5 分鐘過了才能再試，會拿到 `429 TOO_MANY_ATTEMPTS`（`details.retryAt` 是幾點可以再試）。登入成功就重新算，別的帳號不受影響
- 數字在 `config.ts` 的 `loginLimit`；只記在記憶體裡，後端重開就歸零。計算的部分在新的 `src/domain/attempts.ts`
- 同時送一大堆登入也擋得住：先記一次錯、密碼對才清掉，不是等檢查完才記

demo 頁面（手機開 GPS 的時候）：

- 地圖會跟著人走：開 GPS 之後先移到你的位置，人走到畫面邊邊就自己移過去
- 手機支援的話螢幕不會自己暗掉（Screen Wake Lock，iPhone 要 iOS 16.4 以上）。螢幕暗掉瀏覽器就拿不到 GPS 了；切到別的 App 再回來會自己再要一次，關掉 GPS 就還回去
- 拿不到 GPS 的時候說清楚是為什麼（沒給權限、暫時拿不到、等太久），之前手機常常給空的訊息，只會看到「拿不到 GPS：」
- GPS 跳太遠被擋的時候，提示改成「下一次定位就會恢復」，不是叫你再點一次地圖；開著 GPS 的時候下面的提示也改成 GPS 的說法

怎麼測過的：

- `tsc` 沒錯；單元測試 53 個都過（多了 5 個擋亂試密碼的）
- 真的跑 `./setup.command --reset --no-open`：裝套件、開 demo，端到端 105 個檢查都過（多了 5 個擋亂試密碼的），壓力測試沒有 500；再跑一次就跳過安裝，3 秒開好；按 Ctrl+C 都關乾淨
- 選單的每個選項（Enter、2、3 不確定、3 確定、帶參數、資料表變了要重裝）都用假的 npm 測過一遍；沒解壓縮的情況也測過
- 用手機大小的無頭 Chrome：開 GPS 之後地圖移到傅鐘，位置換到總圖之後地圖也跟過去了，沒有頁面錯誤

還沒測過的：

- `setup.bat` 還是只有檢查過寫法，還沒在真的 Windows 電腦上跑過
- 螢幕不暗掉要在真的手機上試，無頭 Chrome 不給這個權限，只確認了不支援的時候不會出錯

## 2026-11-09：拿手機在校園裡玩（demo:online）

加了什麼：

- `npm run demo:online`（或 `./setup.command --online`）：開 demo 的時候順便開一條 Cloudflare 的臨時通道，終端機會印出 `https://….trycloudflare.com` 的網址跟 QR code。是 https，所以手機的 GPS 可以用；手機用 4G 也連得到，不用跟你連同一個 Wi-Fi
- 免費、不用註冊帳號。第一次用會自動從 Cloudflare 官方的 GitHub 下載 `cloudflared`（20～50 MB），放在 `node_modules/.cache` 裡，不會被打包進 zip
- 通道開不起來的話 demo 照常開著，只是手機不能用 GPS；中途斷掉會在終端機提醒
- 新的套件 `qrcode-terminal`（在終端機印 QR code 用，很小，沒有其他相依套件）
- 單元測試多了「從 cloudflared 的訊息抓網址」（現在 48 個），會避開錯誤訊息裡的 `api.trycloudflare.com`

為什麼選這個、不是直接放雲端主機：今天就能測，不用開帳號、不用花錢，同學在校園裡用 4G 就連得到。缺點是遊戲跑在你的電腦上，大家在玩的時候電腦不能關，而且網址每次都不一樣。之後真的要給很多人玩、或想要 24 小時都開著，再搬到雲端主機。

測的時候踩到、已經修好的：

- 通道剛開好的那幾秒 DNS 還查不到，太早去連的話，Mac 會記住「這個網址不存在」好幾分鐘，之後一直連不到。現在改成等 cloudflared 真的連上 Cloudflare，再用公開的 DNS（1.1.1.1）查、直接連那個 IP 確認，確定連得到才把網址印出來
- 預設的連線方式（QUIC，走 UDP）在測試的網路上會一直斷，改成走 HTTP/2（一般的 TCP），學校跟公司的網路比較不會擋
- cloudflared 印的訊息要一直讀，不然它可能會卡住；通道中途斷掉的話，終端機會印出它最後說了什麼，比較好查
- 關 demo 的時候偶爾會印一個「檢查這局有沒有結束的時候出錯了」，那是資料庫先關掉了，不是 bug，現在不會印了

怎麼測過的：

- 真的開通道，透過 https 網址跑端到端測試，100 個檢查都過（即時連線也穿得過通道）
- 用手機的畫面大小打開 https 網址、開 GPS（位置設在傅鐘）：GPS 可以用、找到傅鐘的神廟拿到望遠鏡、塗到格子，沒有頁面錯誤
- 終端機有正常印出網址跟 QR code；按 Ctrl+C 之後通道、後端、資料庫都會一起關掉

## 2026-11-08：一局一局玩、註解全部重寫

加了什麼：

- 一局 15 分鐘（`config.ts` 的 `roundMinutes`，填 0 就是不限時間）。時間到會結算每隊幾格、誰贏、MVP 前三名，然後地圖清空（格子、迷霧、神廟、補給冷卻）、大家墨水補滿、背包清空、還沒回覆的交易取消，馬上開下一局。帳號、技能冷卻不會動
- 主持人可以手動結束這一局：`npm run demo` 會多印一個後面帶 `?admin=…` 的網址，用它開的頁面才有「結束這一局」的按鈕。主持人密碼存在 `.data/admin-key`；自己開發是 `.env` 的 `ADMIN_KEY`（沒設就是 `dev-admin`，正式環境一定要設，不然後端不給開）
- 新的 API：`GET /rounds`（現在第幾局、幾點結束、最近 5 局的結果，不用登入）、`POST /admin/round/end`（主持人結束這一局，可以指定第幾局，按兩次也只會結束一局）
- 新的 Socket.IO 事件 `round:ended`：送給所有人，裡面有結算結果跟新的那一局
- demo 頁面：上面多了「第幾局・剩幾分鐘」的倒數，最後一分鐘會變紅；一局結束會跳出結算卡；排行榜下面會寫上一局的結果
- 新的資料表 `Round`，migration 是 `20261108093000_rounds`。已經有 demo 資料的話重開就會自動套用，用自己資料庫的人要跑 `npm run db:migrate`
- 單元測試多了一局誰贏（現在 45 個）；端到端測試多了一局結束的整個流程（現在 100 個檢查）

改了什麼：

- 所有程式碼的註解都重寫了，改成比較白話的說法，沒寫過程式的也看得懂每個檔案在幹嘛。比較難的詞（transaction、鎖、token、migration…）第一次出現的時候都有解釋
- README 前面多了一段「沒寫過程式的看這裡」：整個專案怎麼分、想改數字去哪個檔案改、名詞小抄
- 排行榜的「塗過幾次」改成只算這一局的
- 每個會動到遊戲的動作，一開始會先確認現在沒有在結算（`round.service.ts` 的回合鎖）。結算的時候新的動作要稍等一下，通常不到一秒，這樣才不會清到一半又被塗上去

怎麼測過的：

- 端到端 100 個檢查、壓力測試都過
- 用無頭 Chrome 實際操作：主持人網址打開之後網址列的密碼會自己消失、只有主持人看得到結束按鈕、按下去兩邊都跳出結算卡、地圖跟墨水都重置了，沒有頁面錯誤

## 2026-11-08：交易按鈕、排行榜、GPS、兩間新神廟

加了什麼：

- demo 頁面可以交易了：填對方的暱稱、選要給什麼跟想要什麼（一次一個道具），對方會即時收到，可以按接受或拒絕，自己送出的可以取消。成交之後兩邊的背包都會馬上更新
- 排行榜：`GET /map/leaderboard`（不用登入），看誰塗的格子現在還在最多，被別隊搶走就不算；demo 頁面右邊有前 5 名
- `GET /items`（不用登入）：所有道具的清單，交易時選「想要什麼」用
- 兩間新的神廟，都是 OSM 上的真實位置：傅鐘底下的神廟（送望遠鏡）、舊總圖地下室神廟（送墨水罐）。原本只有護盾拿得到，墨水罐跟望遠鏡在 demo 裡根本拿不到
- demo 頁面的「📍 用 GPS 定位」：用真的位置玩。瀏覽器只有在 https 或 localhost 才給定位，所以手機連區網網址還不能用；GPS 誤差太大的時候會提示
- 端到端測試多了排行榜跟道具清單（現在 82 個檢查）

改了什麼：

- `npm run demo` 改成直接用 `node --import tsx` 跑，少包一層 tsx。之前少數幾次按 Ctrl+C 之後，demo 程式會多掛一陣子才結束；現在關閉的時候如果資料庫已經先關了，就不會再多等。連續三輪「壓力測試完馬上 Ctrl+C」都是 0.14 秒就全部結束

怎麼測過的：

- 端到端 82 個檢查、壓力測試都過
- 用無頭 Chrome 實際操作：紅隊在神廟拿到護盾 → 用交易送給藍隊 → 藍隊按接受，雙方背包都正確更新；藍隊開 GPS（瀏覽器給的位置在傅鐘）找到傅鐘的神廟、拿到望遠鏡；排行榜有出來，沒有任何頁面錯誤

還沒做、要注意的：

- 新神廟的位置跟名字是我先挑的，想換地方用 `npm run osm:places -- 關鍵字` 找座標，改 `prisma/landmarks.ts`
- 手機要用 GPS 玩，後端要放到有 https 的地方（例如雲端主機），這個要另外討論

## 2026-11-06：墨水會自己回復

加了什麼：

- 墨水每 10 秒自己回 1，滿了就不回。數字在 `config.ts` 的 `inkRegen`，`amount` 改成 0 就關掉
- 做法是玩家多記一個 `inkUpdatedAt`（從什麼時候開始算回復），玩家有動作、鎖住玩家的時候才一次補上這段時間的量。不用背景排程，也不會多出新的鎖
- 新的 migration `20261106131459_ink_regen`（只加了這個欄位，舊的玩家從現在開始算）
- `GET /players/me` 回傳的墨水是算進回復之後的，另外多了 `inkRegen` 告訴前端回復的規則
- demo 頁面每 5 秒更新一次墨水，滑鼠移到墨水條上會看到回復的規則
- 單元測試多了回復的部分（現在 39 個）；端到端測試多了「等 10 秒墨水真的有回」，其他寫死的墨水數字改成允許中間多回幾點（現在 80 個檢查）

改了什麼：

- 已經有 demo 資料的話，下次開 demo 會自動套用新的 migration，不用清資料；用自己資料庫的人要跑 `npm run db:migrate`

## 2026-11-06：可以 demo 了（demo 頁面、一鍵安裝）

加了什麼：

- demo 頁面（`public/`）：開 http://localhost:3000 就能玩。用 2D 地圖（Leaflet 加 OSM 底圖）把後端的功能都接上：登入選隊、點地圖一路走一路塗色、按 1～6 瞄準放技能（會畫出打到的範圍）、迷霧、地標跟補給、神廟、道具、記分板、動態。別人放的技能也會在地圖上閃一下
- `npm run demo`：用內建的 PostgreSQL（embedded-postgres），不用 Docker、不用 `.env`。一個指令就會建資料表、放初始資料、開後端、打開瀏覽器，還會印出同一個 Wi-Fi 可以連的網址。資料存在 `.data/`，加 `--reset` 從頭開始
- `setup.command`（Mac）、`setup.bat`（Windows）：點兩下就會檢查 Node.js、裝套件、開 demo；沒裝 Node.js 會幫忙打開下載頁面
- `npm run share`：打包成 `release/ntu-splatoon-demo.zip`（0.1 MB）給同學
- `package.json` 加了 `allowScripts`：新版 npm 說預設會擋套件的安裝腳本，先把 Prisma、esbuild、內建 PostgreSQL（各平台）需要的放行
- 端到端測試多了 demo 頁面要用的檔案（現在 78 個檢查）

改了什麼：

- 後端會順便提供 demo 頁面（`public/`）跟 Leaflet（`/vendor/leaflet`）
- 開發用的 `npm run dev` 不變，一樣用 `.env` 裡的資料庫

怎麼測過的：

- 把 zip 解壓縮到空資料夾跑 `setup.command`：裝好、開好 demo，端到端 78 個檢查跟壓力測試都過
- 用無頭 Chrome 實際點過 demo 頁面：兩個分頁紅藍對打、手機尺寸，沒有任何錯誤
- 按 Ctrl+C 會把後端跟資料庫關乾淨；上次沒關好、還開著的資料庫會直接沿用；port 被佔用會說清楚，不會誤報「開好了」

還沒做、要注意的：

- Windows 的 `setup.bat` 只檢查過寫法，還沒在真的 Windows 電腦上跑過
- Mac 第一次打開 `setup.command` 可能會被擋，README 有寫怎麼處理
- demo 頁面只是 2D 的展示用，正式的 Three.js 前端還沒做；交易還沒有按鈕，要用 API
- 走路塗色很快就會把墨水用完，要去補給點補；要不要加「墨水慢慢自己回復」可以討論

## 2026-11-06：換成台大的真實地圖（OpenStreetMap）

照你們選的 OSM 資料（台大校總區，[relation 4007738](https://www.openstreetmap.org/relation/4007738)），把地圖跟地標都換成真的。

加了什麼：

- 校園邊界 `src/data/ntu-campus.json`：從 OSM 抓下來的 GeoJSON，台大被馬路切成 7 塊，一共 503 個點。之後要更新就跑 `npm run osm:campus`
- 只有中心點在校園邊界裡的格子才算遊戲範圍，現在是 659 格。校外的格子不會建進資料庫，人在那裡不會塗色、不能放技能，技能打出校園的部分也不算
- `npm run osm:places -- 關鍵字`：查校園裡 OSM 上的地點跟座標，會順便告訴你在哪一格、算不算遊戲範圍
- 新的 API：`GET /map/boundary`（校園邊界，前端畫外框用）、`GET /map/score`（每隊佔了幾格，記分板用）；`GET /map/grid` 多了 `attribution`
- `compose.yaml`：裝了 Docker 的話，`docker compose up -d` 就有本機的 PostgreSQL
- 單元測試多了校園邊界的部分（現在 34 個），也會檢查每個地標都在遊戲範圍裡

改了什麼：

- 網格改成剛好蓋住台大：西北角 25.0224, 121.5327，33 × 41 格（原本是隨便填的 40 × 40）。格子位置全部變了，舊的資料庫要 `npm run db:reset`
- 地標改成 OSM 上的真實位置，清單從 `seed.ts` 搬到 `prisma/landmarks.ts`。有三個換了名字，跟真實的地方對得起來：
  - 校門口便利商店 → 小福全家便利商店（校門口附近 OSM 上沒有便利商店）
  - 第一學生餐廳 → 第一學生活動中心餐廳
  - 理學院飲水機 → 舊體育館飲水機（理學院附近沒有標飲水機）
  - 舊化學館地下室神廟的名字沒變，放在 OSM 上標「化學系」的位置
- seed 遇到不在遊戲範圍裡的地標，會停下來說是哪一個（原本是直接壞掉）
- 端到端測試從 `.mjs` 改成 TypeScript（`scripts/smoke.ts`、`scripts/stress.ts`），位置改成照真實地標去找，不再寫死格子。現在 72 個檢查全部會過，壓力測試連跑 15 次都沒有 500
- README 補上地圖、地標、OSM 授權的說明

還沒做、要注意的：

- 地圖資料是 ODbL 授權：前端畫地圖的地方要標「© OpenStreetMap contributors」；`src/data/ntu-campus.json` 公開的話要保留出處跟授權
- 地標換名字、換位置是我先決定的，要不要換成別的地方可以再討論
- 查地點用的 Overpass 伺服器常常忙線，工具會自動換另一台，兩台都不行就等一下再試

## 2026-11-06：加了這份更新日誌

- 新增 `CHANGELOG.md`，把之前每次的更新整理進來
- README 開頭加了一行連到這裡

## 2026-11-06：後端第一版（0.1.0）

整個後端照 README 的架構寫出來了，也把同學找的 [LinearAbiltyCastingThreeJS](https://github.com/achrefelouafi/LinearAbiltyCastingThreeJS) 接進來。

加了什麼：

- 後端程式：Express 5 + Socket.IO + Prisma 6 + PostgreSQL，`src/` 底下的 domain、services、routes、realtime、middleware 都寫好了
- 資料表（`prisma/schema.prisma`）跟第一個 migration（`20261105182422_init`）
- 登入：暱稱加密碼，第一次登入就直接註冊，用 JWT
- 遊戲功能：走路塗色、戰爭迷霧、高塔視野、補給點補墨水、神廟送道具、三種道具（護盾、墨水罐、望遠鏡）、玩家交易
- 技能：六招，id 跟順序都跟 LinearAbiltyCastingThreeJS 的 `ELEMENTS` 一樣。前端瞄準完送 `ability:cast`，後端算打到哪幾格、幫你塗色，再廣播回去讓大家播特效。那個 repo 全部是前端特效，後端沒有拿它的程式，只照它放技能的格式來接
- 測試：27 個單元測試（`npm test`）、端到端測試 `scripts/smoke.mjs`（64 個檢查）、同時壓力測試 `scripts/stress.mjs`，現在全部都會過。`npm run test:e2e` 會跑後面兩個
- `prisma.config.ts`、`.env.example`、`.gitignore`、`tsconfig.json`

跟原本 README 規劃不一樣的地方：

- `cell:claimed` 換成 `cells:updated`：一次可以送很多格，而且只送給看得到那幾格的隊伍
- `cells:revealed` 改成直接帶格子的狀態 `{ cells: [{ id, ownerTeamId, shieldUntil }] }`，不是只有 id
- 多了幾個 API：`GET /map/grid`、`GET /abilities`、`POST /abilities/:id/cast`、`GET /trades`、`POST /trades/:id/cancel`
- 多了 Socket.IO 事件：`ability:cast`（前端送給後端、後端送回前端都有）、`trade:updated`
- 隊伍改成 seed 建好（紅隊、藍隊，寫在 `config.ts`），seed 從三件事變成四件事。`seed.ts` 只加了建隊伍那段，其他都照原本的
- 補給點現在只補墨水，不會給道具
- GPS 判定移動太快的時候，還是會把位置記下來，下一次從這裡開始算，不然人會一直被卡住
- 多了 `AbilityCast` 表；`Player` 多了密碼雜湊跟 `lastLocatedAt`；`ClaimEvent` 會記是哪一次技能塗的
- 資料夾多了 `lib/`、`events.ts`、`schemas.ts`、`scripts/`
- seed 指令從 `package.json` 搬到 `prisma.config.ts`，因為 Prisma 說 package.json 的寫法之後會拿掉
- Node 改成 22 以上，Docker 的 Postgres 改用 17

修掉的問題：

- 同一隊兩個人同時在附近動作，資料庫會互相卡死（deadlock），是壓力測試抓到的。改成開視野等到交易最後再一次寫進去，鎖也改用 `FOR NO KEY UPDATE`，之後連跑 27 次都沒再出現

還沒做、要注意的：

- 前端還沒接，接法寫在 README 的「技能」那段
- 遊戲數值跟每招技能的效果（例如雷暴長槍可以破盾、冰川王冠是加護盾）都是先填的，要一起討論
- `npm install` 會報 3 個 high 的漏洞，是 Prisma CLI 裡的開發工具，後端跑起來不會用到；要修就要升 Prisma 7
- 資料夾還不是 git repo

## 2026-11-04：README 改成口語版

- 內容沒變，改成跟同學講話的口氣
- 大部分表格改成條列，只留 API 跟 Socket.IO 事件兩張表

## 2026-11-04：第一版 README（後端規劃）

- 照 `seed.ts` 推出整個後端要長什麼樣子：資料夾、分層規則、資料表、四種地標、道具、玩家回報位置的流程、API、Socket.IO 事件
- Prisma、`config.campus`、`domain/geo.ts`、`domain/catalog.ts` 是從 seed 看得出來的；框架（Express、Socket.IO）、玩家跟交易那幾張表、遊戲規則是另外設計的
- 順便記了 seed 要注意的兩件事：`rows`、`cols` 至少要 34 × 31；地標改名會多一筆新的

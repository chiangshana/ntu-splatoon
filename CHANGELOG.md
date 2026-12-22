# 更新日誌

後端每次改了什麼都記在這裡，最新的在最上面。

## 2026-12-02：重新打包安裝檔

- 照一樣的方法重新做了 `release/NTU-Splatoon-Setup.exe`（Windows 安裝檔，78 MB）跟 `release/ntu-splatoon-demo.zip`（Mac 用）
- 程式沒有改，內容就是 12/01 的版本：墨水用完不開視野、正式模式只收 GPS、隨機分派、`npm run start:cloud` 都在裡面

## 2026-12-01：隨機分派隊伍、準備放到雲端

加了什麼：

- 隨機分派隊伍（MS3 報告 F2 寫的「後續擴充」）：註冊的時候 `teamId` 填 `"random"`，後端會分到現在人最少的那隊，一樣少才隨便抽一隊，這樣大家都按隨機的時候兩隊人數會差不多。計算在新的 `src/domain/teams.ts`
- 2D demo 頁面的隊伍選單第一個變成「🎲 隨機分派（人少的隊優先）」。前端同學的 `/play/` 也有隨機分派的按鈕，送 `teamId: "random"` 就會是真的分派，不用再前端模擬
- `npm run start:cloud`：雲端主機的開機指令，會先建資料表、放初始資料，再跑 `npm run build` 編譯好的後端
- README 多了「放到雲端主機」：建置指令、開機指令、環境變數、為什麼只能開 1 台。要用哪一家還沒決定

怎麼測過的：

- 單元測試 57 個都過（多了 4 個隨機分派的）
- 端到端多了 1 個檢查（現在 113 個）：紅隊 2 個人、藍隊 1 個人的時候選隨機，分到藍隊
- 在自己電腦上照雲端的方式跑一次：`NODE_ENV=production`、`npm run build`、`npm run start:cloud`。沒設 `JWT_SECRET`、`ADMIN_KEY` 的時候後端會拒絕開機；設好之後建資料表、放初始資料、開機都正常，端到端 113 個檢查全過

## 2026-12-01：MS3 報告裡的兩個 bug（墨水用完還開視野、測試模式隔離）

修了什麼：

- 墨水用完還會開視野：以前走到一格，不管有沒有塗成功，都會開周圍 60 公尺的視野，所以墨水用完了還可以到處走、一直開視野。現在跟塗色綁在一起，扣到墨水、塗成功了才開；墨水不夠、那格是自己隊的、在冷卻、有護盾，都不會開。高塔的視野本來就是佔到高塔才開，沒變
- 測試模式跟正式模式分開：新的環境變數 `PLAY_MODE`
  - `test`（預設）：測試模式，點地圖走路、手機 GPS 都可以，跟以前一樣
  - `gps`：正式模式，後端只收手機 GPS 的位置，點地圖走路送來的會回 `409 GPS_ONLY`
  - `npm run demo -- --gps-only`（或 `npm run demo:online -- --gps-only`）就是開正式模式，終端機會印出現在是哪個模式

為了分得出來，前端送位置的時候要多帶一個欄位：

- `location:update`、`POST /players/me/location` 多了 `source`：手機 GPS 給的帶 `"gps"`，測試的時候點地圖走路帶 `"manual"`
- 正式模式只收 `"gps"`，沒帶也不收；測試模式兩種都收，沒帶也收，所以還沒改的前端在測試模式不會壞
- `GET /map/grid` 多了 `playMode`（`"test"` 或 `"gps"`），前端看到 `"gps"` 就把點地圖走路藏起來
- 2D 的 demo 頁面已經改好了：點地圖走路帶 `manual`、GPS 帶 `gps`，正式模式的時候點地圖會說「只能用 GPS」
- Three.js 2.5D 的前端（`/play/`）要請前端同學照上面加 `source`，不然開正式模式的時候位置會全部被擋

怎麼測過的：

- 單元測試 53 個都過
- 端到端測試多了 7 個檢查（現在 112 個），測試模式、正式模式各跑一次都全過，壓力測試也都沒有 500
- 墨水用完不開視野那個檢查，有先把程式暫時改回舊的寫法跑一次，確定舊的會失敗（多開了 4 格視野），才改回修好的版本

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

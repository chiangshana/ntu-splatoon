# NTU Splatoon 後端

簡單說，就是把校園切成一格一格的地圖，大家實際走到某一格，那格就會變成你們隊的顏色。一局 15 分鐘，時間到看哪隊格子多，然後地圖清空、開下一局。

地圖上還有幾種特殊地點：高塔可以開視野、補給點可以補墨水，另外還有藏起來的神廟，找到會送道具。除了走路塗色，也可以放技能遠距離塗。技能是跟 [LinearAbiltyCastingThreeJS](https://github.com/achrefelouafi/LinearAbiltyCastingThreeJS) 接起來的：前端用它瞄準、播特效，後端負責判斷技能打到哪幾格、幫你塗色。

地圖用的是 OpenStreetMap 上的台大校總區邊界，地標也都放在 OSM 上的真實位置。

這份文件前面是給大家看的（怎麼開 demo、怎麼玩、想改數字去哪裡改），後面比較技術，是給要寫前端或改後端的人看的。有問題或想改什麼直接跟我說。每次改了什麼都記在 [CHANGELOG.md](CHANGELOG.md)。想一次看完做到哪、有哪些功能，可以看 [NTU-Splatoon-guide.pdf](NTU-Splatoon-guide.pdf)（進度與功能說明）。

## 沒寫過程式的看這裡

### 這個專案在幹嘛

整個遊戲分三塊：

- 前端：手機上看到的畫面，地圖、按鈕、技能特效那些。正式的前端（Three.js）還在做，現在先用一個 2D 的 demo 頁面代替
- 後端：就是這個專案。在一台電腦上一直跑著，負責記分、判斷規則（這格能不能塗、墨水夠不夠、技能打到哪），然後告訴大家地圖變成怎樣
- 資料庫：後端的記事本。誰是哪一隊、每一格是誰的、誰背包裡有什麼，全部記在這裡，關掉再開也還在

一般的流程就是：手機每幾秒跟後端說「我現在在這裡」→ 後端算出你在哪一格、能不能塗 → 寫進資料庫 → 再通知看得到那格的人「這格變紅了」。

### 想改遊戲數字的話

不用看懂程式也可以改，找到對的檔案、改數字就好。每個檔案最上面都有寫它在幹嘛，數字旁邊也都有註解。

| 想改什麼 | 去哪裡改 |
|---|---|
| 一局幾分鐘、墨水上限、墨水回多快、走路塗一格花多少、補給點補多少 | `src/config.ts` 裡的 `game` |
| 地圖的格子大小、隊伍名字跟顏色 | `src/config.ts` 裡的 `campus`、`teams` |
| 密碼錯幾次要等多久才能再試 | `src/config.ts` 裡的 `loginLimit` |
| 技能的射程、冷卻、花多少墨水、打多大 | `src/domain/abilities.ts` |
| 道具的效果 | `src/domain/catalog.ts` |
| 地標放在哪、叫什麼名字 | `prisma/landmarks.ts` |

改完之後把 demo 關掉（Ctrl+C）再開一次就會生效（一局幾分鐘例外，是從下一局開始算）。有兩種情況要從頭開始（`npm run demo -- --reset`，會清掉 demo 的資料）：

- 改了已經存在的地標的位置、種類或名字（新加的地標不用，重開就有）
- 改了地圖的格子大小或範圍

改完覺得怪怪的，或是 demo 開不起來，就把終端機的畫面截圖給我。

### 名詞小抄

看註解的時候會一直看到這些詞：

- API：後端開給前端用的「窗口」，一個網址對應一件事。例如前端去叫 `/map/score`，後端就回傳每隊幾格
- Socket.IO：前端跟後端之間一直開著的一條線。一般的 API 是前端問、後端答；有這條線，後端有新消息（例如地圖變色）就可以直接推給前端
- PostgreSQL：我們用的資料庫
- Prisma：後端用來讀寫資料庫的工具，資料表長什麼樣子寫在 `prisma/schema.prisma`
- migration：資料表改了（例如多一欄），要告訴資料庫怎麼從舊的樣子改成新的，這個「改法」就叫 migration，放在 `prisma/migrations/`
- seed：一開始要先放進資料庫的東西（格子、道具、隊伍、地標）
- transaction：一包動作，裡面的事情要嘛全部成功、要嘛全部不算，不會只做一半。例如放技能要扣墨水又要塗色，中間出錯的話墨水也不會被扣
- 鎖：很多人同時在動的時候，讓大家排隊的方法。例如同一個人連按兩次技能，第二次會等第一次做完，才不會扣兩次墨水
- token（JWT）：登入之後拿到的通行證，之後每次叫 API 都要帶著，後端才知道你是誰
- port：一台電腦上可以同時開很多個程式在等別人連，用 port 號碼區分。demo 開在 3000
- localhost：就是「這台電腦自己」
- npm：裝套件、跑指令的工具，裝 Node.js 就會有。`npm install` 是裝套件，`npm run 什麼` 是跑 `package.json` 裡寫好的指令
- `node_modules/`：`npm install` 裝下來的套件，很大，不用管它，也不用傳給別人

## 最快的方式：一鍵開 demo

### Windows：用安裝檔

跟一般軟體一樣，拿到 `NTU-Splatoon-Setup.exe`（大概 80 MB）點兩下，一路按下一步就裝好了。不用裝 Node.js、不用解壓縮、不用打指令。

1. 點兩下 `NTU-Splatoon-Setup.exe`。第一次可能會跳出「Windows 已保護您的電腦」，按「其他資訊」→「仍要執行」。會跳這個是因為安裝檔沒有買數位簽章（要錢），不是有毒
2. 按「下一步」，裝好之後勾「現在就開 NTU Splatoon」再按完成
3. 之後要玩就點桌面上的「NTU Splatoon」，黑色視窗會問要怎麼開（跟下面的 1、2、3 一樣）
4. 第一次開的時候 Windows 可能會問要不要讓 node 連網路，選「允許」，同一個 Wi-Fi 的同學才連得進來

裝在你自己的使用者資料夾裡（`%LOCALAPPDATA%\Programs\NTU Splatoon`），不用管理員權限。開始選單裡有「進度與功能說明」跟「解除安裝」，也可以從「設定 → 應用程式」解除安裝（遊戲資料會一起刪掉）。拿到新版的安裝檔直接再裝一次就好，舊的遊戲資料會留著。

安裝檔是用 `npm run build:win` 在 Mac 上做的，做法寫在 `scripts/build-windows.ts`。

### Mac（或是 Windows 不想用安裝檔）：用 setup

不用裝 Docker、也不用自己裝資料庫，電腦有 [Node.js](https://nodejs.org/zh-tw/download)（22 版以上）就好：

1. 先把 zip 解壓縮（Windows 要對 zip 按右鍵 →「全部解壓縮」，直接在 zip 裡面點會說找不到其他檔案）
2. Mac 對 `setup.command` 點兩下，Windows 對 `setup.bat` 點兩下
3. 它會問你要怎麼開，輸入數字再按 Enter：
   - `1`（或直接按 Enter）：一般 demo，這台電腦跟同一個 Wi-Fi 的人可以玩
   - `2`：手機版，多一個 https 網址跟 QR code，同學用手機 4G 也連得到、GPS 也能用（見下面「拿手機在校園裡玩」）
   - `3`：清掉 demo 的資料從頭開始，會再問一次，輸入 `y` 才會清

第一次會花 1～3 分鐘裝套件，裝完會自動打開瀏覽器。之後要再玩一樣點那個檔案；套件跟資料表沒變的話會跳過安裝直接開，幾秒就好，沒網路也開得起來。會用終端機的話，`npm install` 之後跑 `npm run demo` 也一樣。

開好之後終端機會印出三種網址：

- `http://localhost:3000`：自己這台電腦用的
- `http://192.168.x.x:3000` 之類的：同一個 Wi-Fi 的同學用這個連。學校 Wi-Fi 有時候會擋裝置互連，用手機熱點比較穩
- 後面多一段 `?admin=…` 的：主持人網址，用這個開的人才有「結束這一局」的按鈕。自動打開的瀏覽器就是這個，不要傳給別人

demo 頁面怎麼玩：

- 登入時取一個暱稱、選一隊，第一次登入就是註冊
- 點地圖：第一次是選出生點，之後會一步一步走過去，一路塗色
- 按 1～6 選技能，移動滑鼠瞄準，點一下放出去；Esc 或右鍵取消
- 墨水每 10 秒自己回 1；想快一點補滿，就去補給點。點地圖上的圖示可以看地標；藏起來的神廟要自己找
- 上面那條會顯示「第幾局・剩幾分鐘」，時間到會跳出結算（每隊幾格、誰贏、MVP），然後地圖清空、開下一局
- 想自己跟自己對打：開兩個分頁、選不同隊登入（登入狀態是一個分頁一份）
- 右邊往下捲有排行榜跟交易。交易就是填對方的暱稱，選要給什麼、想要什麼（一次一個道具），對方會收到通知、可以按接受或拒絕
- 「📍 用 GPS 定位」可以用真的位置玩。瀏覽器只有在 https 或這台電腦自己（localhost）才給定位，所以手機連區網網址的時候不能用 GPS；要用手機走路玩的話看下面「拿手機在校園裡玩」

demo 的資料存在 `.data/` 裡，關掉再開還在。想從頭開始就點 setup 選 `3`，或是跑 `npm run demo -- --reset`。給 setup 帶參數的話就不會問，直接照參數開（例如 `./setup.command --online`、`setup.bat --reset`）。按 Ctrl+C 會把後端跟資料庫一起關掉。

Mac 第一次打開可能會擋：

- 說「無法打開，因為無法驗證開發者」：到「系統設定 → 隱私權與安全性」往下找，按「強制打開」。或是打開終端機，進到這個資料夾，跑 `bash setup.command`
- 問要不要讓 node 接受連入的連線：選允許，同學才連得進來

demo 頁面（`public/`）只是拿來展示跟測後端的 2D 地圖，正式的 Three.js 前端還沒接。

## 一局一局玩

一局預設 15 分鐘（`config.ts` 的 `roundMinutes`，填 0 就是不限時間，只能主持人手動結束）。時間到，或主持人按「結束這一局」的時候，後端會：

1. 記下這局的結果：每隊幾格、誰贏（第一名有兩隊一樣多就算平手）、MVP（結束時手上格子最多的前三個人）
2. 地圖清空：格子都變回沒人的、迷霧回來、神廟重新藏起來、補給點的冷卻歸零
3. 每個人的墨水補滿、背包清空、還沒回覆的交易直接取消
4. 馬上開下一局，然後通知所有人

帳號、技能冷卻、最後的位置不會動。後端關掉的時候時間還是照算，重開的時候如果這局已經超過時間了，會馬上結算。

主持人用網頁按就好。真的要用指令的話：`curl -X POST http://localhost:3000/admin/round/end -H "X-Admin-Key: 主持人密碼"`。demo 的主持人密碼在 `.data/admin-key`；自己開發的時候是 `.env` 的 `ADMIN_KEY`，沒設就是 `dev-admin`。

## 拿手機在校園裡玩

想讓大家拿手機、開 GPS 在校園裡真的走來走去的話，用這個開 demo：

點 setup 的時候選 `2` 就好。會用終端機的話：

```
npm run demo:online
```

真的去校園玩、不想讓人點地圖作弊的話，加 `--gps-only` 開成正式模式（`npm run demo:online -- --gps-only`）：後端只收手機 GPS 的位置，點地圖走路會被擋下來。沒加的話是測試模式，GPS 跟點地圖都可以。也可以直接設環境變數 `PLAY_MODE=gps`。

它會順便開一條 Cloudflare 的臨時通道，終端機會印出一個 `https://….trycloudflare.com` 的網址跟 QR code。同學用手機掃一下就能玩：

- 是 https，所以手機的 GPS 可以用
- 手機用 4G 也連得到，不用跟你連同一個 Wi-Fi
- 免費、不用註冊帳號。第一次用會自動下載 Cloudflare 官方的 `cloudflared` 程式（20～50 MB），之後就不用再下載

要注意的地方：

- 遊戲是跑在你的電腦上，所以大家在玩的時候，你的電腦要一直開著、連著網路，demo 不能關。可以把筆電放在教室或系館，自己拿手機出去走
- 網址每次開都不一樣，demo 關掉網址就失效
- 拿到網址的人都進得來，所以只傳給要玩的同學就好；主持人自己用手機的話，終端機另外有印一個帶 `?admin=…` 的網址，那個不要傳出去
- 為了不讓別人亂猜密碼，同一個帳號 5 分鐘內密碼錯 5 次，就要等那 5 分鐘過了才能再試（`config.ts` 的 `loginLimit`）
- 手機開 GPS 的時候，人走到畫面邊邊地圖會自己跟過去；手機支援的話螢幕也不會自己暗掉（螢幕暗掉瀏覽器就拿不到 GPS 了）。iPhone 要 iOS 16.4 以上才有這個功能，舊的就要自己記得不要讓螢幕關掉
- 這是給測試用的臨時通道，人多（同時幾百個請求）會被限制。之後真的要給很多人玩、或想要 24 小時都開著，再把後端搬到雲端主機
- 通道開不起來的話（例如學校網路擋掉），demo 還是會照常開著，只是手機不能用 GPS，同一個 Wi-Fi 的網址一樣能用

## 分享給同學

用 Windows 的同學直接給 `release/NTU-Splatoon-Setup.exe` 就好（要先跑 `npm run build:win` 做出來，見下面「做 Windows 安裝檔」）。用 Mac 的同學給 zip：

跑 `npm run share`，會打包成 `release/ntu-splatoon-demo.zip`。裡面不包 `node_modules`、`.data`、`.env`，所以只有 1 MB 左右（大部分是說明的 PDF）。同學拿到之後解壓縮、點 setup 就好。這個指令用的是 Mac 內建的 zip，要在 Mac 上跑。

Windows 的安裝檔跟 `setup.bat` 都還沒在真的 Windows 電腦上跑過（我只有 Mac），有同學用 Windows 的話，請對方試試看，有問題截圖給我。

### 做 Windows 安裝檔

```
brew install makensis    # 第一次要先裝 NSIS，做安裝檔的工具
npm run build:win        # 做出 release/NTU-Splatoon-Setup.exe
```

要在 Mac 上跑。它會：

1. 把專案複製到 `build/win/app`，只裝跑 demo 要用的套件，而且是 Windows 版的（`npm install --os=win32 --cpu=x64`），Prisma 也準備好 Windows 用的檔案
2. 從 nodejs.org 下載 Windows 版的 Node.js（跟這台 Mac 同一個版本），對過官方的 SHA256 才用，只拿 `node.exe`
3. 檢查該有的檔案都在，再用 NSIS 照 `scripts/windows/installer.nsi` 包成安裝檔

改了程式之後要重做一次安裝檔，同學重新裝就會更新。`npm run build:win -- --check-on-this-mac` 會用一樣的方法裝一份 Mac 版的到 `build/check/app`，可以在 Mac 上先試跑，確定套件沒有少。

安裝版的桌面捷徑其實就是跑 `node.exe --import tsx scripts\demo.ts --menu --pause-on-error`：`--menu` 是先問要怎麼開，`--pause-on-error` 是出錯的時候先停住，不然視窗一下就關掉、看不到錯誤。圖示是 `scripts/windows/icon.ico`。

## 用到的東西

- TypeScript + Node.js（22 以上）
- 資料庫用 PostgreSQL，用 Prisma 6 來讀寫
- API 用 Express 5，即時的部分（位置、地圖變色、技能特效、一局結束）用 Socket.IO
- 前端送來的資料用 zod 檢查，登入用 JWT
- 測試用 vitest
- 地圖資料來自 OpenStreetMap，台大校總區是 [relation 4007738](https://www.openstreetmap.org/relation/4007738)

為什麼是 Prisma 6 不是 7：我們現在的寫法是直接 `new PrismaClient()`，Prisma 7 一定要另外裝 driver adapter，寫法不一樣，之後要升級再一起改。`npm install` 會說有 3 個 high 的漏洞，那是 Prisma CLI 裡的一個套件（deepmerge-ts），只有開發時跑 prisma 指令會用到，後端跑起來不會用到；要修就是升 Prisma 7。

## 資料夾

```
.
├── setup.command              # Mac 點兩下：裝套件、問要怎麼開、開 demo
├── setup.bat                  # Windows 點兩下：做的事跟 setup.command 一樣（要先裝 Node.js；不想裝的話用安裝檔）
├── compose.yaml               # 用 Docker 開本機的 PostgreSQL（自己開發才用得到）
├── public/                    # demo 頁面（2D 地圖，Leaflet）
│   ├── index.html             # 畫面的骨架
│   ├── demo.js                # 畫面會動的部分
│   └── demo.css               # 顏色、排版
├── prisma/
│   ├── schema.prisma          # 資料庫有哪些表、每張表有哪些欄位
│   ├── migrations/            # 資料表怎麼一步一步改過來的（prisma 自動產生，要一起交上去）
│   ├── seed.ts                # 一開始要放進資料庫的東西：格子、道具、隊伍、地標
│   └── landmarks.ts           # 地標清單，座標是 OSM 上的真實位置
├── prisma.config.ts           # Prisma 的設定，seed 指令寫在這裡
├── scripts/
│   ├── demo.ts                # npm run demo：內建資料庫＋後端，一個指令開好
│   ├── tunnel.ts              # npm run demo:online 用的：開 Cloudflare 的臨時通道
│   ├── share.ts               # npm run share：打包成 zip 分享
│   ├── build-windows.ts       # npm run build:win：做 Windows 安裝檔（release/NTU-Splatoon-Setup.exe）
│   ├── windows/
│   │   ├── installer.nsi      # Windows 安裝檔長怎樣：裝到哪、桌面捷徑、解除安裝（NSIS 的寫法）
│   │   └── icon.ico           # 桌面捷徑跟安裝檔的圖示
│   ├── osm-campus.ts          # 從 OSM 抓校園邊界，存成 src/data/ntu-campus.json
│   ├── osm-places.ts          # 查校園裡 OSM 上的地點跟座標，挑地標用
│   ├── smoke.ts               # 端到端測試：兩個玩家把主要流程跑一遍
│   └── stress.ts              # 壓力測試：一堆請求同時進來會不會卡死
├── src/
│   ├── server.ts              # 後端從這裡開始跑
│   ├── app.ts                 # 哪個網址交給哪個檔案處理
│   ├── config.ts              # 設定跟遊戲數值，想調平衡改這裡
│   ├── campus.ts              # 網格加上校園邊界，算出哪些格子是遊戲範圍
│   ├── db.ts                  # 連資料庫，大家共用這一個連線
│   ├── events.ts              # 要通知玩家的事情丟這裡，socket.ts 負責送出去
│   ├── schemas.ts             # 前端送來的資料應該長怎樣，對 API 格式看這個最快
│   ├── data/
│   │   └── ntu-campus.json    # 台大校總區的邊界（GeoJSON，OSM 的資料）
│   │
│   ├── domain/                # 純計算，不碰資料庫
│   │   ├── geo.ts             # 經緯度、公尺、格子互換；一條線或一個圓蓋到哪幾格
│   │   ├── campus.ts          # 一個點在不在校園裡、哪些格子算遊戲範圍
│   │   ├── abilities.ts       # 技能表，對應那個 repo 的六招
│   │   ├── catalog.ts         # 所有道具的清單
│   │   ├── territory.ts       # 這格能不能塗、能不能加護盾
│   │   ├── visibility.ts      # 戰爭迷霧
│   │   ├── items.ts           # 道具用下去會發生什麼
│   │   ├── ink.ts             # 墨水自己回復
│   │   ├── round.ts           # 一局幾點結束、誰贏
│   │   └── attempts.ts        # 擋亂試密碼：錯太多次先不給試
│   │
│   ├── services/              # 真正做事的地方，會讀寫資料庫
│   │   ├── player.service.ts      # 登入、玩家資料
│   │   ├── location.service.ts    # 收到位置之後要做的事都在這
│   │   ├── ability.service.ts     # 放技能
│   │   ├── territory.service.ts   # 塗色、護盾、開視野、記分板、排行榜，還有通知地圖變化
│   │   ├── landmark.service.ts    # 地標、補給點、神廟
│   │   ├── inventory.service.ts   # 背包、用道具
│   │   ├── trade.service.ts       # 交易
│   │   └── round.service.ts       # 一局的計時、結算、清空、開下一局
│   │
│   ├── routes/                # API：收請求、檢查格式、丟給 services
│   │   ├── auth.routes.ts
│   │   ├── map.routes.ts
│   │   ├── player.routes.ts
│   │   ├── landmark.routes.ts
│   │   ├── inventory.routes.ts
│   │   ├── ability.routes.ts
│   │   ├── trade.routes.ts
│   │   └── round.routes.ts
│   │
│   ├── realtime/
│   │   └── socket.ts          # Socket.IO：檢查登入、收事件、把通知送到對的人
│   │
│   ├── middleware/
│   │   ├── auth.ts            # 檢查有沒有登入、是不是主持人
│   │   └── error.ts           # 出錯時回傳的格式
│   │
│   └── lib/
│       ├── errors.ts          # AppError，統一的錯誤格式
│       ├── password.ts        # 密碼不存本人，存打亂過的版本（Node 內建的 scrypt）
│       └── token.ts           # 發登入通行證（JWT）、檢查通行證
│
├── test/                      # 單元測試
├── .env.example               # 自己開發時的設定範例
├── package.json               # 用到哪些套件、npm run 有哪些指令
├── tsconfig.json
└── tsconfig.build.json        # npm run build 用的
```

## 程式怎麼分

大概分三層，越往下越單純：

- `routes/` 和 `realtime/`：接前端的請求，用 `schemas.ts` 檢查格式對不對，然後交給 service。這裡不要直接碰資料庫。
- `services/`：真正做事的地方，會讀寫資料庫，算東西的時候會叫 `domain/` 的函式。要通知玩家的時候丟進 `events.ts`，不要直接用 Socket.IO，這樣不管請求是從 API 還是 Socket.IO 進來的，通知都走同一條路。
- `domain/`：只做計算，例如「這個經緯度在哪一格」、「這格現在能不能塗」。不碰資料庫，也不管網路。

這樣分的好處是 `domain/` 的東西不用開資料庫就能測。seed 也是直接用 `domain/` 跟 `campus.ts` 算格子，所以 seed 建出來的格子跟遊戲裡算的一定一樣。

service 遇到不合規則的請求（墨水不夠、技能在冷卻……）就 `throw new AppError(...)`，不管是 API 還是 Socket.IO，都會變成一樣的錯誤格式回給前端，下面 API 那段有寫。

## 放到雲端主機

要用哪一家還沒決定（組內在比較 Render、Azure for Students 這幾個），不過設定都差不多：

- 建置指令：`npm ci --include=dev && npm run build`。開發用的套件也要一起裝，因為建資料表的 `prisma` 跟跑初始資料的 `tsx` 放在 devDependencies
- 開機指令：`npm run start:cloud`。會先建資料表（`prisma migrate deploy`）、放初始資料（seed，重複跑沒關係），再開編譯好的後端
- 健康檢查的網址：`/health`
- 環境變數：`DATABASE_URL`（雲端的 PostgreSQL）、`JWT_SECRET`（隨機的長字串）、`ADMIN_KEY`（主持人密碼）、`NODE_ENV=production`；去校園正式玩的時候加 `PLAY_MODE=gps`。`PORT` 平台通常會自己給
- 只能開 1 台，不要開自動擴充：一局的計時、即時連線、擋亂試密碼都記在那一台的記憶體裡，開兩台的話大家會看到不一樣的地圖
- 前端同學的 `/play/` 放進 `public/` 跟後端一起上去，前後端同一個網址就不用處理跨網域

`NODE_ENV=production` 的時候沒設 `JWT_SECRET` 跟 `ADMIN_KEY`，後端會直接拒絕開機，不會用開發用的預設密碼。這整套（正式模式、`npm run build`、`npm run start:cloud`）我在自己電腦上用正式環境的設定跑過，端到端測試都過。

## 開發的時候怎麼跑

只是要玩的話看上面的一鍵 demo 就好。要改後端的話，用自己的 PostgreSQL 比較方便看資料：

```bash
npm install          # 裝套件，會順便產生 Prisma Client

# 開一個本機的 PostgreSQL（要先裝 Docker Desktop；已經有 Postgres 的話跳過）
docker compose up -d

cp .env.example .env

# 建資料表（migration 已經在 prisma/migrations 裡了），然後放初始資料進去
npx prisma migrate dev
npx prisma db seed

npm run dev
```

沒有 Docker 的話，Mac 可以裝 Postgres.app，開起來之後建一個叫 `ntu_splatoon` 的資料庫，再把 `.env` 的 `DATABASE_URL` 改成你的帳號密碼。

seed 指令寫在 `prisma.config.ts` 裡。有這個檔案的話 Prisma 就不會自己讀 `.env`，所以檔案裡有一段手動讀 `.env` 的程式，不要刪掉。

常用指令：

```
npm run demo                    # 一鍵 demo（內建資料庫，不用 .env）
npm run demo:online             # 一鍵 demo，再加一條 https 的通道給手機用
npm run share                   # 打包成 zip 分享給同學
npm run build:win               # 做 Windows 安裝檔（要先 brew install makensis）
npm run dev                     # 開發用，改檔案會自動重開
npm run build                   # 編譯到 dist/
npm start                       # 跑編譯好的版本
npm run start:cloud             # 雲端主機用：建資料表、放初始資料，再跑編譯好的版本
npm run typecheck               # 只檢查型別
npm test                        # 單元測試，不用資料庫
npm run test:e2e                # 端到端測試，要先開著後端，下面「測試」那段有寫
npm run db:migrate              # 改完 schema.prisma 之後跑
npm run db:seed                 # 重新放初始資料
npm run db:reset                # 整個資料庫清掉重來（會自動再跑一次 seed）
npm run osm:campus              # 從 OSM 重新抓校園邊界
npm run osm:places -- 關鍵字    # 查校園裡的地點跟座標
```

`.env` 長這樣：

```
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/ntu_splatoon"
PORT=3000
JWT_SECRET=change-me   # 上線前記得換掉
# ADMIN_KEY=           # 主持人密碼，開發時不用設（預設 dev-admin），上線一定要設
CORS_ORIGIN=*          # 前端的網址，開發時用 * 就好
# PLAY_MODE=gps       # 正式模式：只收手機 GPS 的位置（預設是 test，點地圖走路也可以）
```

系統環境變數會蓋過 `.env`，所以臨時想換 port 可以直接 `PORT=4000 npm run dev`。

## 地圖

### 網格跟校園邊界

格子的設定在 `config.ts`：

```ts
campus: {
  originLat: 25.0224,     // 地圖左上角（西北角）的緯度
  originLng: 121.5327,    // 地圖左上角的經度
  cellSizeMeters: 40,     // 一格幾公尺
  rows: 33,               // 往南有幾格
  cols: 41,               // 往東有幾格
}
```

這個長方形剛好蓋住台大校總區（四周多留 20 公尺），一共 1353 格。但校園不是方的，所以只有中心點落在校園邊界裡的格子才算遊戲範圍，現在是 659 格。不在遊戲範圍的格子不會建進資料庫，人在那裡不會塗色、不能放技能，技能打出校園的部分也不算。

校園邊界存在 `src/data/ntu-campus.json`（GeoJSON），是用 `npm run osm:campus` 從 OSM 抓下來的。台大被馬路切成 7 塊，主校區是最大那塊。OSM 上的邊界有人改過的話，再跑一次就好；跑完會檢查 `config.campus` 蓋不蓋得住，蓋不住會印出建議的數字。改了 `config.campus` 的話所有格子都會變，要 `npm run db:reset`。

### 位置的三種寫法

`domain/geo.ts` 負責互換：

- 經緯度 `{ lat, lng }`：手機 GPS 給的
- 公尺座標 `{ x, z }`：從網格西北角開始量，往東 x 公尺、往南 z 公尺。這跟 Three.js 地面（x/z 平面）的方向一樣，技能跟特效都用這個
- 格子 `{ id, row, col }`：row 就是 `floor(z / 格子大小)`，col 就是 `floor(x / 格子大小)`，id 長得像 `r13c20`

常用的函式：

- `toCell({ lat, lng }, g)`：經緯度在哪一格，在網格外面就回傳 `null`
- `cellCenter(row, col, g)`：某一格中心點的經緯度
- `toLocal` / `fromLocal`：經緯度跟公尺座標互換
- `distanceMeters(a, b)`：兩個點距離幾公尺
- `cellsAlongSegment(a, b, 寬度, g)`：從 a 畫到 b、往兩邊各加一點寬度，碰到的所有格子。a 跟 b 一樣的時候就是一個圓。技能的線、圈，還有開視野都是用這個算的

跟校園邊界有關的在 `domain/campus.ts`，`src/campus.ts` 開機時會算好一份 `campusMap` 給大家用：

- `insideRings(經緯度, 邊界)`：這個點在不在校園裡
- `campusCellAt(公尺座標, campusMap)`：跟 `cellAt` 一樣，但不在遊戲範圍的格子回傳 `null`
- `onlyCampus(格子們, campusMap)`：把不在遊戲範圍的格子拿掉

校園範圍很小，直接當平面算就夠準了。緯度 1 度大約 111,320 公尺，經度要再乘上 cos(緯度)：

```
x = (lng − originLng) × 111320 × cos(originLat)
z = (originLat − lat) × 111320
```

## 資料庫裡有什麼

遊戲開始前，seed 就會先建好的：

- `GridCell`：遊戲範圍裡的每一格。除了位置，還會記這格現在是哪一隊的、誰塗的、什麼時候塗的、護盾到什麼時候。seed 只建位置，誰佔領是遊戲開始之後才寫進去的。
- `ItemDefinition`：道具的資料（名稱、效果、能不能交易），內容從 `catalog.ts` 來。
- `Team`：隊伍的名字跟顏色，內容從 `config.ts` 的 `teams` 來（現在有紅隊、藍隊）。
- `Landmark`：地標，內容從 `prisma/landmarks.ts` 來，下面會說。

遊戲進行中才會產生的：

- `Player`：玩家，記暱稱、密碼（打亂過的）、哪一隊、剩多少墨水、最後出現在哪裡
- `InventoryItem`：背包，每個玩家每種道具有幾個
- `ClaimEvent`：每次佔領都記一筆（用技能塗的會連到那次技能），排行榜會用到，之後也可以拿來做回放
- `AbilityCast`：每次放技能記一筆，拿來算冷卻，也可以拿來回放
- `RevealedCell`：每一隊看得到哪些格子（戰爭迷霧）
- `LandmarkVisit`：誰去過哪個地標，用來算補給的冷卻時間，還有讓神廟每人只能領一次
- `Trade`：玩家之間的交易
- `Round`：每一局，什麼時候開始、什麼時候結束、結算結果

## 遊戲數值

都在 `config.ts` 的 `game` 裡，先隨便填的，玩起來不對再調：

- 一局 15 分鐘（`roundMinutes`，填 0 就是不限時間）
- 墨水上限 100，註冊時是滿的
- 墨水每 10 秒自己回 1，滿了就不回（`inkRegen`，`amount` 改成 0 就關掉）。不是真的每 10 秒去改資料庫，而是玩家有動作的時候，才把這段時間該回的一次補上
- 走路塗一格花 5 墨水
- 一格被塗之後，60 秒內別隊不能搶回去
- 走路塗色成功的時候，周圍 60 公尺內會開視野；墨水不夠、或那格塗不了（自己隊的、冷卻中、有護盾），就不會開
- GPS 誤差大於 50 公尺不採用；移動速度超過每秒 10 公尺當成 GPS 亂跳
- 放技能、補給的時候，位置要是 60 秒內回報的
- 補給點：便利商店 +60（冷卻 15 分鐘）、餐廳 +100（30 分鐘）、飲水機 +25（5 分鐘），要在 30 公尺內

## 地標

四種地標：

- 高塔（`TOWER`）：你們隊佔到高塔所在的那一格，就能看到周圍 `revealRadius` 公尺內所有的格子。
- 建築（`BUILDING`）：沒有特別的功能。seed 會把建築名字寫到那一格上，地圖上就會看到「法學院」之類的名字。
- 補給點（`SUPPLY`）：便利商店、餐廳、飲水機。走到那邊可以補墨水，補完要等一段時間才能再補。
- 神廟（`SHRINE`）：藏起來的，地圖上看不到。走到 `radiusMeters` 公尺以內就算找到，會拿到 `rewardItemCode` 指定的道具，每人每局只能拿一次。因為範圍只有 15 公尺左右，比一格還小，所以是算實際距離，而不是看你跟神廟在不在同一格。

現在的地標（`prisma/landmarks.ts`），位置都是 OSM 上的真實地點：

| 地標 | 種類 | 真實位置 |
|---|---|---|
| 圖書館高塔 | 高塔，視野 300 公尺 | 總圖書館 |
| 體育館高塔 | 高塔，視野 250 公尺 | 綜合體育館 |
| 法學院 | 建築 | 霖澤館 |
| 工學院 | 建築 | 工學院綜合大樓 |
| 小福全家便利商店 | 補給點（便利商店） | 小福旁邊的全家 |
| 第一學生活動中心餐廳 | 補給點（餐廳） | 第一學生活動中心 |
| 舊體育館飲水機 | 補給點（飲水機） | 舊體育館旁邊的飲水機 |
| 舊化學館地下室神廟 | 神廟，送護盾 | OSM 上標「化學系」的位置 |
| 傅鐘底下的神廟 | 神廟，送望遠鏡 | 傅鐘 |
| 舊總圖地下室神廟 | 神廟，送墨水罐 | 舊總圖書館 |

想加新地標的話：

1. 用 `npm run osm:places -- 關鍵字` 查 OSM 上的名字跟座標，例如 `npm run osm:places -- 飲水機`。它會順便告訴你那個位置在哪一格、算不算遊戲範圍。
2. 把座標加進 `prisma/landmarks.ts`，照旁邊那幾行的格式寫就好。
3. 跑 `npm test`，它會檢查每個地標都在遊戲範圍裡，過了再跑 `npm run db:seed`（用 demo 的話重開 demo 就好）。

seed 是用名字判斷地標有沒有建過，所以改名字會多一筆新的，舊的還會留著；改已經存在的地標的位置也不會更新。這兩種情況要從頭來：demo 就 `npm run demo -- --reset`，自己的資料庫就 `npm run db:reset`。

## 道具

道具寫在 `domain/catalog.ts`，不要直接去資料庫改。要加新道具就改這個檔案，然後跑一次 `npm run db:seed`，code 一樣的道具會被換成新的內容。

現在有三種：

- `SHIELD` 護盾：指定一格自己隊的格子，10 分鐘內不會被塗掉（用的時候要帶 `cellId`）
- `INK_REFILL` 墨水罐：馬上補 50 墨水，不會超過上限
- `REVEAL` 望遠鏡：看到身邊 150 公尺內所有格子

三種道具各有一間神廟會送（上面地標的表），每人每間每局只能拿一次；想要更多就跟別人交易。一局結束的時候背包會清空。

`domain/items.ts` 決定道具用下去要做什麼，`inventory.service.ts` 負責真的改資料庫。扣道具是最後一步，道具不夠的話整筆取消，前面做的都不算。

## 技能（跟 LinearAbiltyCastingThreeJS 接起來）

那個 repo 是一個 Three.js 的技能特效 demo，全部都是前端的東西（畫面、shader、粒子），後端沒有拿它的程式。後端接的是它「放技能」的方式：它每一招都有 `range`、`minRange`、冷卻，分成箭頭瞄準（LINE）跟圓圈瞄準（ZONE）兩種，瞄準完會丟出 `cast(origin, direction, distance)`。後端就照這個格式收，然後判斷打到哪幾格。

六招的 id 跟順序都跟它的 `ELEMENTS` 一樣（`domain/abilities.ts`），前端拿到 id 可以直接對到它的技能：

| id | 那個 repo 的技能 | 我們的名字 | 瞄準 | 射程（公尺） | 打到哪裡 | 效果 | 冷卻 / 墨水 |
|---|---|---|---|---|---|---|---|
| `ice` | Q Frost Lance | 冰霜長槍 | 箭頭 | 20～120 | 從腳下拉到終點的一條線（寬約 16 公尺） | 塗色 | 20 秒 / 15 |
| `thunder` | E Storm Lance | 雷暴長槍 | 箭頭 | 20～160 | 很細的一條線 | 塗色，可以打破護盾 | 45 秒 / 20 |
| `meteor` | R Cinder Fall | 燼火隕落 | 箭頭 | 40～200 | 只炸終點，半徑 30 | 塗色 | 60 秒 / 25 |
| `beam` | F Nova Beam | 新星光束 | 箭頭 | 20～200 | 很粗的一條線（寬約 40 公尺） | 塗色 | 120 秒 / 40 |
| `snare` | V Voltaic Snare | 電能陷阱 | 圓圈 | 0～120 | 落點半徑 50 | 塗色 | 90 秒 / 30 |
| `glacier` | X Glacial Crown | 冰川王冠 | 圓圈 | 0～100 | 落點半徑 60 | 圈裡自己隊的格子加 5 分鐘護盾 | 180 秒 / 30 |

這些也都是先填的數字。打到的格子還是要照一般規則：自己隊的、有護盾的（雷暴長槍除外）、在冷卻中的都不會被塗，打出校園邊界的部分也不算。

前端要接的步驟：

1. 開機時呼叫 `GET /abilities`，把每招的 `range`、`minRange` 寫進那個 repo 的 `settings[id].range`、`settings[id].minRange`，圓圈技能再把 `hit.radius` 寫進 `settings[id].zoneRadius`，冷卻用 `cooldownSec` 蓋掉它的 `cooldown`。這樣前端箭頭能拉多長、圈圈多大，就跟後端算的一樣。
2. 它的 `AimController` 丟出 `cast` 的時候，不要直接播特效，改成送 `socket.emit("ability:cast", { ability: id, direction: { x: direction.x, z: direction.z }, distance }, ack)`。`origin` 不用傳。
3. 後端檢查完、塗完色，會廣播 `ability:cast` 給看得到的人（包括你自己），裡面有 `origin`、`direction`、`distance`，收到之後再呼叫它的 `AbilityManager` 播特效（`new Vector3(origin.x, 0, origin.z)`）。
4. 地圖顏色照 `cells:updated`、`cells:revealed` 更新，不要自己猜。

幾個要注意的地方：

- 起點一律用後端記的位置（你最後回報的那個），不信前端傳的，不然改一下送出去的資料就能隔空放技能。所以放技能前 60 秒內要有回報過位置，不然會拿到 `LOCATION_STALE`；人不在遊戲範圍裡也不能放。
- 那個 repo 的特效原本是做給 15～26 公尺的距離用的，我們的射程是 100～200 公尺。前端如果不是 1 單位 = 1 公尺，就自己乘一個比例，特效可能也要放大。
- 那個 repo 是 MIT 授權，前端直接拿它的程式要保留它的授權聲明。裡面的角色模型（Mixamo 的 FBX）跟 HDR 是另外的授權。

## 玩家回報位置之後會發生什麼

這是整個遊戲最主要的部分。手機每幾秒送一次位置過來，`location.service.ts` 會照這個順序處理：

1. 先看 GPS 準不準。誤差太大就不採用，只更新最後上線時間。
2. 跟上一次的位置比，移動太快（走路或騎腳踏車不可能那麼快）多半是 GPS 亂跳：這次什麼都不做，但會把這個位置記下來，下一次從這裡開始算，人才不會一直被卡住。
3. 算出現在在哪一格。不在遊戲範圍裡（在校外，或是在網格裡、但在校園邊界外）就到這裡結束。
4. 看這格能不能塗：墨水夠不夠、是不是還在冷卻、有沒有護盾。可以的話就把這格改成你們隊的、扣墨水、記一筆 `ClaimEvent`。這格如果有高塔，就幫你們隊開高塔周圍的視野。
5. 塗成功的話，開你周圍的視野。沒塗到（墨水不夠、自己隊的、冷卻中、有護盾）就不開，不然墨水用完了還可以一直到處開視野
6. 看附近有沒有還沒找到的神廟，夠近的話就發道具。
7. 用 Socket.IO 通知有關的人。

第 1 到第 6 步包在同一個 transaction 裡，中間失敗的話全部不算，第 7 步是成功之後才送。

### 很多人同時在動的時候

會動到地圖的請求（走路、放技能、用道具）都用 `territory.service.ts` 的 `withMapChanges` 包起來：

- 一開始先鎖住自己這個玩家。同一個人連按兩次技能，第二次會等第一次做完，然後拿到 `COOLDOWN`，不會扣兩次墨水或領兩次東西。
- 格子照 id 排序鎖，視野等到最後再一次寫進去。大家上鎖的順序都一樣，兩個人才不會互相等對方、卡死。
- 鎖用的是 `FOR NO KEY UPDATE` 不是 `FOR UPDATE`，因為寫視野、佔領紀錄的時候資料庫會檢查格子存不存在（外鍵），`FOR UPDATE` 會擋到這個檢查，同隊的人在附近同時動作就會卡死。這個真的有被 `scripts/stress.ts` 抓到過。
- 一局結束的時候不能有人同時在塗色，不然可能清到一半又被塗上去。所以另外有一把「回合鎖」（PostgreSQL 的 advisory lock，在 `round.service.ts`）：平常每個動作拿共用的，大家可以同時拿；結算的時候拿獨佔的，會等正在做的動作做完，結算完之前新的動作要先等一下（通常不到一秒）。

改到上鎖或寫入順序的話，記得再跑一次 `scripts/stress.ts`。

## API

除了登入跟 `/map/grid`、`/map/boundary`、`/map/score`、`/map/leaderboard`、`/items`、`/rounds`，其他都要在 header 帶 `Authorization: Bearer <JWT>`。送進來的格式都寫在 `src/schemas.ts`。

| Method | 路徑 | 做什麼 |
|---|---|---|
| `POST` | `/auth/login` | `{ nickname, password, teamId? }`。暱稱沒用過就直接註冊（這時要帶 `teamId`，填 `"random"` 就是隨機分派，會分到現在人最少的那隊），回傳 `{ token, player, created }`。同一個帳號 5 分鐘內密碼錯 5 次會先擋住（`TOO_MANY_ATTEMPTS`） |
| `GET` | `/map/grid` | 地圖大小、有哪些隊伍、地圖資料的出處（`attribution`），登入前就能拿 |
| `GET` | `/map/boundary` | 校園邊界（GeoJSON），前端拿來畫地圖外框 |
| `GET` | `/map/score` | 每隊佔了幾格，還有遊戲範圍總共幾格（`totalCells`），記分板用 |
| `GET` | `/map/leaderboard` | 排行榜前 10 名：誰塗的格子現在還在最多（被別隊搶走就不算），一樣多比這局總共塗過幾次 |
| `GET` | `/items` | 所有道具的清單，交易時選「想要什麼」用 |
| `GET` | `/rounds` | 現在這局（`current`：第幾局、`endsAt` 幾點結束）、最近 5 局的結果（`history`），還有伺服器現在的時間（`now`，前端拿來校正倒數） |
| `GET` | `/map/cells` | 遊戲範圍裡的所有格子。你們隊還看不到的格子 `visible: false`，不會給是誰的 |
| `GET` | `/map/landmarks` | 地標列表；神廟只會給你已經找到的 |
| `GET` | `/players/me` | 自己的資料（隊伍、墨水）。墨水會自己回復，`inkRegen` 是回復的規則，前端可以定時拿一次 |
| `POST` | `/players/me/location` | 回報位置 `{ lat, lng, accuracy, source? }`，Socket.IO 斷線的時候用。`source` 是 `"gps"`（手機 GPS）或 `"manual"`（測試的時候點地圖走路），正式模式只收 `"gps"` |
| `POST` | `/landmarks/:id/supply` | 在補給點補墨水 |
| `GET` | `/inventory` | 看背包 |
| `POST` | `/inventory/:code/use` | 用道具，護盾要帶 `{ cellId }` |
| `GET` | `/abilities` | 技能表，加上每招什麼時候可以再放（`readyAt`） |
| `POST` | `/abilities/:id/cast` | 放技能 `{ direction: { x, z }, distance }`，Socket.IO 斷線的時候用 |
| `GET` | `/trades` | 跟自己有關的交易 |
| `POST` | `/trades` | 發起交易 `{ toNickname, give: [{ code, quantity }], want: [...] }` |
| `POST` | `/trades/:id/accept` | 接受（被邀請的人才能按） |
| `POST` | `/trades/:id/reject` | 拒絕（被邀請的人才能按） |
| `POST` | `/trades/:id/cancel` | 取消（發起的人才能按） |
| `POST` | `/admin/round/end` | 主持人結束這一局，header 要帶 `X-Admin-Key`。可以帶 `{ roundId }` 指定結束第幾局，按兩次也只會結束那一局。回傳 `{ round, next }` |

`/map/cells` 有 659 格，`/map/boundary` 也有 13 KB，進遊戲拿一次就好，之後靠 Socket.IO 的通知更新（一局結束的時候再拿一次）。

出錯的時候會回 `{ error: { code, message, details? } }`，常見的 `code`：

- 400：`BAD_REQUEST`（格式不對，`details` 裡會寫哪個欄位）、`TEAM_REQUIRED`、`TOO_CLOSE`、`BAD_DIRECTION`
- 401：`UNAUTHORIZED`、`WRONG_PASSWORD`、`NOT_ADMIN`（主持人密碼不對）
- 404：`NOT_FOUND`
- 409：`COOLDOWN`（`details.readyAt` 是什麼時候可以再用）、`NOT_ENOUGH_INK`、`LOCATION_STALE`、`OUTSIDE_CAMPUS`、`TOO_FAR`、`INK_FULL`、`NOT_ENOUGH_ITEMS`、`NICKNAME_TAKEN`、`TRADE_CLOSED`、`ROUND_CLOSED`（那局已經結束了）、`GPS_ONLY`（正式模式只收 GPS 的位置）
- 429：`TOO_MANY_ATTEMPTS`（密碼錯太多次，`details.retryAt` 是幾點可以再試）
- 500：`INTERNAL`，這個就是後端有 bug，跟我說

### Socket.IO

連線的時候帶 token：`io(後端網址, { auth: { token } })`。token 不對會連不上（`connect_error` 的訊息是 `UNAUTHORIZED`）。

前端送事件的時候可以帶 callback，會收到 `{ ok: true, data }` 或 `{ ok: false, error: { code, message } }`，`data` 跟 API 回傳的一樣。

| 誰送給誰 | 事件 | 內容 |
|---|---|---|
| 前端 → 後端 | `location:update` | `{ lat, lng, accuracy, source? }`，`source` 見上面的 `/players/me/location` |
| 前端 → 後端 | `ability:cast` | `{ ability, direction: { x, z }, distance }` |
| 後端 → 同一隊 | `cells:updated` | `{ cells: [{ id, ownerTeamId, shieldUntil }] }`，只會有你們隊看得到的格子 |
| 後端 → 同一隊 | `cells:revealed` | 格式一樣，是剛開視野的格子 |
| 後端 → 看得到的隊伍 | `ability:cast` | `{ castId, playerId, teamId, ability, origin, direction, distance, cellIds }`，拿來播特效 |
| 後端 → 找到的人 | `shrine:found` | `{ landmarkId, name, itemCode }` |
| 後端 → 被邀請的人 | `trade:incoming` | `{ tradeId, fromId, offer }` |
| 後端 → 交易的兩個人 | `trade:updated` | `{ tradeId, status }` |
| 後端 → 所有人 | `round:ended` | `{ round, next }`。`round.result` 是結算：`{ teams: [{ id, name, color, cells }], winnerTeamId, mvp: [{ nickname, teamId, cells }] }`，`next` 是新的那一局。收到之後格子、地標、背包、墨水、交易都要重新拿一次 |

「看得到」的意思是你們隊有開過那一格的視野。在迷霧裡塗色或放技能，別隊不會收到通知。

## 地圖資料的授權

校園邊界跟地標座標都來自 OpenStreetMap，授權是 ODbL，要注意三件事：

- 前端畫地圖的地方要標出處「© OpenStreetMap contributors」，連到 https://www.openstreetmap.org/copyright。`/map/grid` 跟 `/map/boundary` 都有附 `attribution`，直接拿來顯示就好。
- `src/data/ntu-campus.json` 是從 OSM 抽出來的資料，一樣是 ODbL。repo 公開的話要保留出處跟授權（檔案的 `properties` 裡已經寫了）；改過的版本公開的話，也要用同樣的授權。
- demo 頁面的底圖直接用 OSM 的圖磚伺服器，demo 用沒問題，但正式上線、很多人同時在用的話，要換成其他圖磚服務。

## Seed

跑 `npx prisma db seed` 會做四件事：

1. 照 `config.campus` 跟校園邊界，建好遊戲範圍裡的格子
2. 把 `catalog.ts` 裡的道具寫進資料庫
3. 把 `config.ts` 裡的隊伍寫進資料庫
4. 照 `prisma/landmarks.ts` 建地標。神廟會自動設成隱藏，建築會把名字寫到那一格

重複跑也沒關係：已經有的格子會跳過、道具跟隊伍會更新、同名的地標會跳過。地標不在遊戲範圍裡的話，seed 會停下來告訴你是哪一個。

改了格子大小或起點，所有格子的位置都會變，要跑 `npm run db:reset` 重建。

第一局不是 seed 開的，是後端開起來的時候發現還沒有任何一局，就自己開第一局。

## 測試

- `npm test`：單元測試（格子換算、校園邊界、技能打到哪幾格、佔領規則、道具、墨水回復、一局誰贏、通道網址、擋亂試密碼），也會檢查每個地標都在遊戲範圍裡。不用資料庫，一秒內跑完。
- `npm run test:e2e`：真的去叫 API 跟 Socket.IO。`scripts/smoke.ts` 用幾個玩家把登入、隨機分派隊伍、擋亂試密碼、走路塗色、高塔視野、墨水用完不開視野、測試模式跟正式模式、技能、戰爭迷霧、記分板、排行榜、神廟、道具、交易、補給、墨水回復、校園邊界、一局結束全部走一遍（113 個檢查，裡面有一段會等 10 秒看墨水有沒有回；正式模式（`--gps-only`）開的後端也會過，會改成檢查點地圖走路被擋）；`scripts/stress.ts` 讓同一隊兩個人同時丟幾十個請求，確認不會卡死。

smoke 需要全新的資料，所以跑 `test:e2e` 之前要先準備一個乾淨的後端，兩種都可以：

- 用一鍵 demo：`npm run demo -- --reset --no-open`（會清掉 demo 的資料）
- 用自己的資料庫：`npm run db:reset`（會清空資料庫），再 `npm run dev`

然後另開一個終端機跑 `npm run test:e2e`。後端不是開在 3000 的話：`BASE=http://localhost:xxxx npm run test:e2e`。smoke 會自己去找主持人密碼（`ADMIN_KEY` 環境變數、`.env`、demo 的 `.data/admin-key`，都沒有就試 `dev-admin`）。`stress.ts` 不用清資料庫，可以一直重跑。

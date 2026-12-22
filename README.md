# NTU Splatoon 後端

> 這個資料夾（`NTU Splatoon 3D`）是照組內的「3D 漆彈大作戰規格書 v1.1」改的版本，原本的 `NTU Splatoon` 資料夾完全沒動（它 12/02 的樣子放在 GitHub 的 `old-2d-grid` 分支）。
> 3D 畫布的後端在下面「3D 畫布」那一節，3D 的遊戲畫面在 `public/play/`（打開網址就是它，見下面「3D 頁面」）。確定沒問題之後，再把這個資料夾的檔案合併回去。

簡單說，就是把校園切成一格一格的地圖，大家實際走到某一格，那格就會變成你們隊的顏色。一局 15 分鐘，時間到看哪隊格子多，然後地圖清空、開下一局。

地圖上還有幾種特殊地點：高塔可以開視野、補給點可以補墨水，另外還有藏起來的神廟，找到會送道具。除了走路塗色，也可以放技能遠距離塗。技能是跟 [LinearAbiltyCastingThreeJS](https://github.com/achrefelouafi/LinearAbiltyCastingThreeJS) 接起來的：前端用它瞄準、播特效，後端負責判斷技能打到哪幾格、幫你塗色。

地圖用的是 OpenStreetMap 上的台大校總區邊界，地標也都放在 OSM 上的真實位置。

> **只是想玩的話，直接打開 https://ntu-splatoon.onrender.com 就好**（手機、電腦都可以，不用裝任何東西），打開就是 3D 版。舊的 2D 版還在 `https://ntu-splatoon.onrender.com/index.html`。大螢幕是 `https://ntu-splatoon.onrender.com/screen.html`。這是免費的雲端主機，15 分鐘沒人用會睡著，打開要等大概 1 分鐘才會醒。詳細見下面「放到雲端主機」。

這份文件前面是給大家看的（怎麼開 demo、怎麼玩、想改數字去哪裡改），後面比較技術，是給要寫前端或改後端的人看的。有問題或想改什麼直接跟我說。每次改了什麼都記在 [CHANGELOG.md](CHANGELOG.md)。想一次看完做到哪、有哪些功能，可以看 [NTU-Splatoon-guide.pdf](NTU-Splatoon-guide.pdf)（進度與功能說明）。它的原稿是 [docs/guide.html](docs/guide.html)，改完跑 `npm run guide` 就會重新印成 PDF。

## 沒寫過程式的看這裡

### 這個專案在幹嘛

整個遊戲分三塊：

- 前端：手機上看到的畫面，地圖、按鈕那些。現在打開就是 3D 版（`public/play/`，白色的立體台大，點建築噴漆），舊的 2D demo 頁也還留著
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
| 3D 畫布：射程、三種噴法的墨水跟冷卻、保護期、能不能連打、要不要檢查 GPS | `src/config.ts` 裡的 `canvas3d` |
| 3D 畫布：建築的名字、幾發塗滿（`maxHp`）、塗滿加幾分（`bonusScore`） | `src/data/ntu-buildings.json` |
| 預設名字的形容詞、角色（動物）清單 | `src/domain/names.ts` |
| 隊友位置多久轉一次、多久沒動就不顯示 | `src/config.ts` 裡的 `game.teammates` |
| 隊伍標記：幾秒後不見、標完要等幾秒、離建築多近算標那棟 | `src/config.ts` 裡的 `game.pings` |
| 隊伍標記：有哪幾種可以選（來這裡、一起打這裡…） | `src/domain/pings.ts` |
| 加到主畫面的圖示（圖案、顏色） | `scripts/make-icons.ts` 的 `SHAPES`，改完跑 `npm run icons` |
| 加到主畫面之後顯示的名字 | `src/lib/manifest.ts` |
| 本局任務：有哪些任務 | `src/domain/missions.ts` |
| 本局任務：一局抽幾個、完成補多少墨水 | `src/config.ts` 裡的 `canvas3d.missions` |
| 成就：有哪些、門檻（例如累計幾發） | `src/domain/achievements.ts` |
| 本局大魔王：一局幾隻、要塗幾層、塗滿加幾分、多大的建築才能當、兩隻至少隔多遠 | `src/config.ts` 裡的 `canvas3d.bosses` |
| 本局大魔王：哪些種類的建築不能當（工地、棚架…） | `src/domain/bosses.ts` 的 `NOT_BOSS_TYPES` |
| 新手教學：有哪幾步、每一步的標題跟說明 | `src/domain/tutorial.ts` |
| 新手教學：2D 頁卡片上「👉 要怎麼做」那句 | `public/demo.js` 的 `tutorialHow` |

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

只是要玩的話，用上面的固定網址最快。下面是想在自己的電腦上開一份的時候用的（例如沒網路、想自己清掉資料重來）。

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
- 後面多一段 `?admin=…` 的：主持人網址，用這個開的人才有「🎤 主持人」那塊（挑下一局的大魔王、結束這一局）。自動打開的瀏覽器就是這個，不要傳給別人
- 後面是 `/screen.html` 的：大螢幕，投影用的，看下面「大螢幕」

demo 頁面怎麼玩：

- 一進去是取名字的畫面，已經幫你想好一個（像「匿名的浣熊」「喝珍奶的烏賊」），不喜歡就按「🎲 換一個」或自己打。隊伍可以自己選，也可以隨機分派（人少的隊優先）。按「開始玩」就進去了，不用密碼
- 這台裝置會記住你，關掉瀏覽器再打開也是直接進遊戲。想換手機也能玩同一個角色，就在遊戲裡按上面的「🔒 設密碼」，之後在別的裝置按「我設過密碼，用密碼登入」
- 沒設密碼就按登出的話會先問一次，因為登出之後就回不到這個角色了
- 地圖上圓圈裡的動物是角色：自己的寫「你」，掛著名字的是隊友（只看得到同隊的）。右邊「我的角色」可以換動物，也可以關掉分享位置
- 點地圖：第一次是選出生點，之後會一步一步走過去，一路塗色
- 按 1～6 選技能，移動滑鼠瞄準，點一下放出去；Esc 或右鍵取消
- 墨水每 10 秒自己回 1；想快一點補滿，就去補給點。點地圖上的圖示可以看地標；藏起來的神廟要自己找
- 上面那條會顯示「第幾局・剩幾分鐘」，時間到會跳出結算（每隊幾格、誰贏、MVP），然後地圖清空、開下一局
- 想自己跟自己對打：另外開一個無痕視窗再進來一次（一般的分頁會記得同一個人）
- 右邊往下捲有排行榜跟交易。交易就是填對方的暱稱，選要給什麼、想要什麼（一次一個道具），對方會收到通知、可以按接受或拒絕
- 「📍 用 GPS 定位」可以用真的位置玩。瀏覽器只有在 https 或這台電腦自己（localhost）才給定位，所以手機連區網網址的時候不能用 GPS；要用手機走路玩的話看下面「拿手機在校園裡玩」

demo 的資料存在 `.data/` 裡，關掉再開還在。想從頭開始就點 setup 選 `3`，或是跑 `npm run demo -- --reset`。給 setup 帶參數的話就不會問，直接照參數開（例如 `./setup.command --online`、`setup.bat --reset`）。按 Ctrl+C 會把後端跟資料庫一起關掉。

Mac 第一次打開可能會擋：

- 說「無法打開，因為無法驗證開發者」：到「系統設定 → 隱私權與安全性」往下找，按「強制打開」。或是打開終端機，進到這個資料夾，跑 `bash setup.command`
- 問要不要讓 node 接受連入的連線：選允許，同學才連得進來

demo 頁面（`public/`）只是拿來展示跟測後端的 2D 地圖，正式的 Three.js 前端還沒接。

## 一局一局玩

一局預設 15 分鐘（`config.ts` 的 `roundMinutes`，填 0 就是不限時間，只能主持人手動結束）。時間到，或主持人按「結束這一局」的時候，後端會：

1. 記下這局的結果：每隊幾格、3D 畫布的分數、誰贏、MVP。這局有人在 3D 畫布上得分的話，就比 3D 的總分；大家都只玩 2D，就照以前比格子（第一名一樣多就算平手）
2. 地圖清空：格子都變回沒人的、迷霧回來、神廟重新藏起來、補給點的冷卻歸零。3D 畫布不用清，下一局本來就是一張白的
3. 每個人的墨水補滿、背包清空、還沒回覆的交易直接取消
4. 馬上開下一局（有設定大魔王的話順便挑好），隊伍標記全部清掉，然後通知所有人

帳號、技能冷卻、最後的位置不會動。後端關掉的時候時間還是照算，重開的時候如果這局已經超過時間了，會馬上結算。

主持人用網頁按就好：用主持人網址打開，右邊「🎤 主持人」那塊按「⏭ 結束這一局，馬上開新的一局」。**拍影片、上台 demo 的時候不用等這局時間到**，大家準備好、要開始拍的時候按一下，就會馬上結算、地圖清空、重新開始倒數 15 分鐘。

真的要用指令的話：`curl -X POST http://localhost:3000/admin/round/end -H "X-Admin-Key: 主持人密碼"`。想指定下一局的大魔王，見下面「本局大魔王」。demo 的主持人密碼在 `.data/admin-key`；自己開發的時候是 `.env` 的 `ADMIN_KEY`，沒設就是 `dev-admin`。

## 3D 畫布（規格書 v1.1）

組內定的新玩法：整個台大變成一張 3D 的白色畫布，大家拿漆彈去塗真實的建築。建築要打 5 發才會從 1 樓塗到屋頂，地上也會留下漆彈的水花。後端照規格書做好了，3D 的遊戲畫面在 `public/play/`（見下面「3D 頁面」）。

### 規則

- 4 隊螢光色：螢光粉、螢光青、螢光綠、螢光橘（`config.ts` 的 `teams`）。新註冊的人只能選這 4 隊；以前的紅隊、藍隊不會刪掉，舊帳號照樣能登入、還是在原本的隊，有得分的話記分板也會列出來
- 三種噴法：
  - 單發（`SINGLE`）：5 墨水、冷卻 0.3 秒，只塗點到的那一棟，地上的水花算 1 分
  - 超大水彈（`BOMB`）：25 墨水、冷卻 8 秒，落點周圍 35 公尺內的建築每棟塗一層，水花算 3 分
  - 走路軌跡（`TRAIL`）：不花墨水、冷卻 1.5 秒，只留水花、不塗建築，算 1 分
- 建築從 1 樓往上塗，`maxHp`（預設 5）發塗滿：
  - 白的建築：打一發變成你們隊的 1 樓
  - 自己隊的：往上加一層，塗滿就算佔領，這隊加 5 分（`bonusScore`），而且有 10 秒保護期
  - 別隊的：洗掉一層，洗到 0 就變回白的，下一發就能從 1 樓開始塗
- 被擋下來的時候地上照樣留水花、墨水照扣，只是那棟不動，會回一句中文提示：
  - 有護盾（`SHIELDED`，護盾先留著，之後給道具用）
  - 同一個人連續兩發打同一棟（`CONSECUTIVE_HIT`），要隊友接力或換一棟
  - 自己隊已經塗滿了（`ALREADY_FULL`）
  - 別隊剛塗滿，還在保護期（`BUILDING_COOLDOWN`）
- 總分＝水花分數＋塗滿的建築各加 5 分（這局有大魔王的話，大魔王加 50 分，見下面「本局大魔王」）。記分板的「佔領幾棟」只算塗滿的
- `allowDemoFreePaint`（預設 `true`）：在教室點地圖測試、簡報用，不檢查 GPS 跟射程。去戶外真的玩改成 `false`，就會檢查 60 秒內有 GPS 位置、落點在 45 公尺內，而且真的走路每 10 公尺回 5 墨水
- 每一局都是新的 `roundId`，所以一局結束不用清畫布，下一局自然是白的，舊的局留在資料庫當戰報

數字都在 `config.ts` 的 `canvas3d`（標 [暫定] 的都可以調）。開發的時候想一個人測 5 層動畫，可以先把 `forbidConsecutiveBuildingHit` 改成 `false`。

### 3D 頁面（`public/play/`）

打開網址（`/`）會直接轉到 `/play/`，就是這頁。網址後面帶的東西會一起帶過去，所以主持人網址 `/?admin=…` 一樣能用。

- 地圖是 [MapLibre](https://maplibre.org/)（用手機的 WebGL 畫 3D），建築是把後端給的地面形狀（`GET /map/buildings`）直接拉高，不用下載 3D 模型，手機也跑得動
- 全部的建築一開始都是白的；**點一棟就噴一發**，那棟外面會套一層你們隊的顏色，高度照「塗了幾層 / 要塗幾層」算，所以每一發顏色就從 1 樓往上爬一格，被別隊洗的時候一格一格往下掉（規格書第 8 節）
- 點到建築的時候，水花會留在那棟朝向你的牆腳（才看得到）；點在空地上就只留水花
- 地上的水花形狀是用 `seed` 算的，每支手機看到的都一樣
- 建築上面有館名（OSM 上有真的名字的 243 棟才標）。字疊在一起的時候會先藏掉一些、大棟的先標，拉近就會多出來；☰ 選單的「其他」可以關掉
- 只看得到校園：校界外面整片蓋成灰色，地圖也只能拉到校界外面一點點、最遠縮到看得到整個校園。點到校外會直接說「那裡是校外」，不會噴
- 上面：我的角色、第幾局剩多久、墨水、四隊的分數。下面：💣 超大水彈（先按再點地圖，鍵盤 B 也可以）、📍 GPS、🧭 朝前、🗺️ 回到整個校園。右上角：放大縮小、指北針、👓 建築透視
- **丟漆彈有拋物線**：漆彈從自己的頭像（沒開 GPS 就從畫面下面）畫一條弧線飛過去，後面拖一串小墨滴，落地才濺開、才塗上去（飛 0.3～0.65 秒，越遠越久）
- **射程圈**：開 GPS 定位到之後，腳下有一圈發光的 45 公尺（後端的 `maxShootMeters`），只能丟到圈圈裡，圈外的點了會說「太遠了」（水彈也一樣，會留著等你走近）。打建築的時候水花放在那棟離自己最近的那面牆。教室模式沒開 GPS 就沒有圈，點哪裡都能丟；戶外模式（`allowDemoFreePaint` 是 `false`）後端也會照這個擋
- **👓 建築透視**：按右上角的 👓，全部建築變半透明，看得到後面的水花、隊友、射程圈，再按一次變回來。開 GPS 的時候，擋在自己前面（或自己站在裡面）的那幾棟會自己變透明；點下去的時候會先打透明那棟後面的建築
- **🧭 朝前（像寶可夢）**：按一下，沒開 GPS 會順便打開，地圖拉近、斜一點，自己放在畫面下面一點（前面看得比較多），然後一直跟著自己、轉到自己面向的方向。手機有指南針就照指南針（iPhone 會先問要不要給），沒有就照 GPS 算出來的走路方向（走超過 5 公尺才算）。自己拖、轉地圖就會關掉，按 🗺️ 回到整個校園也會關掉
- **開 📍 GPS 走路，腳下會留下一路漆**：每走 3 公尺以上（最快 1.5 秒一個）留一個，不花墨水、一個算 1 分，別人的畫面也看得到。站著不動不會一直疊，校外不留。戶外模式（`allowDemoFreePaint` 是 `false`）走路還會回墨水。室內 GPS 常常一下有一下沒有，「拿不到 GPS」最多 20 秒講一次
- ☰ 選單裡有本局任務、換角色、讓不讓隊友看到我、設密碼、登出、顯示建築名稱、加到主畫面、大螢幕、切到 2D 版。主持人有指定大魔王的那局，才會多一塊「本局大魔王」（點名字地圖會飛過去），那幾棟是淡紫色的，上面掛著「👹 館名 幾層/15」
- 用主持人網址打開的話，上面多一顆 🎤，按了就是「結束這一局，馬上開新的一局」（跟 2D 頁一樣可以指定下一局的大魔王，預設是不要）
- 一局結束會跳結算（哪隊贏、各隊分數、MVP，有大魔王的話也會寫），地圖變回全白
- 手機太舊、沒有 WebGL 的話，會叫他改玩 2D 版
- 登入的通行證跟 2D 頁存在同一個地方，同一支手機兩邊是同一個角色

程式在 `public/play/index.html`（畫面上有什麼）、`play.css`（顏色、排版）、`play.js`（會動的部分，每一段都有寫在幹嘛）。顏料一層多高、水花多大這些數字在 `play.js` 最上面。

### 在 2D demo 頁也能噴

2D demo 頁（`/index.html`）右邊「點地圖的時候」可以切成「🎨 噴漆（3D 畫布）」：

- 地圖上的格子會換成全校的建築，點一棟就噴一發（`SINGLE`），塗越多層顏色越深、塗滿外框會變粗，滑鼠移過去會顯示館名
- 「💣 超大水彈」或鍵盤 B：拿出來之後滑鼠旁邊會有一圈虛線，就是會塗到的範圍，再點一下丟出去。Esc、右鍵或再按一次是收回去
- 開著 GPS 走路的時候會自動留走路軌跡（`TRAIL`）
- 切回「🚶 走路（格子）」就是原本的格子玩法。噴漆的時候送位置會帶 `claimGrid: false`，不會順便塗格子
- 噴漆的時候點在地標、隊友的圖示上也算點到底下那棟（地標的圖示會變淡，比較看得出來可以點穿過去）

新手教學、放隊伍標記目前只有 2D 頁有（3D 頁看得到隊友放的標記），想測的話用 2D 頁。

### 建築清冊：`src/data/ntu-buildings.json`

用 `npm run osm:buildings` 從 OSM 抓的，照規格書第 4 節的 6 步整理：只留中心點在台大校界裡的、relation 型的建築接成封閉的圈、館名照三個順位補、沒名字又小於 40 平方公尺的丟掉、照標籤算樓高。現在是 401 棟，243 棟在 OSM 上有真正的名字，其他的叫「校內館舍 #3」「棚架 #12」這種。

- 想改名字、刪掉沒意義的方塊、讓某棟每一局都比較難塗（例如 `maxHp: 10`），直接改這個 JSON 就好，改完跑 `npm test` 檢查有沒有改壞。每局換人的「本局大魔王」是另外一套，不用改這裡
- 規格書說館名的第 3 順位要用原型（`ntu-3d-splatoon.html`）裡的 45 棟對照表，我手上沒有原型，所以 `scripts/osm-buildings.ts` 裡的 `NTU_KNOWN_BUILDINGS` 先空著。拿到之後貼進去再跑一次，沒名字的會變少
- 重跑會整份蓋掉，手動改過的話記得先備份

### 給前端（`/play/`）的對接說明

格式都照規格書第 5、6 節，下面是規格書沒寫、或是我多加的：

- `GET /map/grid` 的 `teams` 每隊多了 `joinable`：註冊畫面的隊伍選單只要列 `joinable: true` 的（舊的紅隊、藍隊是 `false`，但畫顏色的時候還是要用）
- `GET /map/canvas` 多了 `rules`：射程、冷卻、墨水、`allowDemoFreePaint`，前端不用自己寫死。沒登入也能拿
- `paint:shoot` 的 `lat`、`lng` 要點在建築上或旁邊：帶了 `buildingId`，落點離那棟超過 60 公尺會回 `NOT_ON_BUILDING`（3D 地圖斜著看，點到高樓的時候，點下去的地面位置會在建築後面一段距離，所以放寬到 60 公尺）
- 除了規格書 7.1 的錯誤，還有 `UNKNOWN_BUILDING`（沒有這棟）、`NOT_ON_BUILDING`、`ROUND_CLOSED`（剛好在結算）。`COOLDOWN` 會帶 `details.readyAt`
- `paint:shoot` 的回覆跟 `canvas:painted` 都會帶最新的 `score`，記分板直接換掉就好
- 3D 頁面送 `location:update` 的時候要帶 `claimGrid: false`，不然後端會照 2D 的規則順便塗格子、每格扣 5 墨水
- `round:ended` 的 `round.result` 多了：`teams[].capturedBuildings / splatters / points`、`decidedBy`（`"points"` 或 `"cells"`）、`canvasMvp`（3D 噴最多分的前三個人）。收到之後重新拿一次 `GET /map/canvas`，就是新的一局的白畫布
- 陣營隨機分派後端有了（隊伍給 `"random"` 或不給，就分到人最少的那隊）。縮圈任務後端還沒有，現在是前端模擬的
- 進場畫面要改成「取個名字就玩」，怎麼接看下面「免密碼進場」

### 用「複製新檔案到 app 資料夾」更新的人

前端同學的更新說明是叫大家把新檔案貼進安裝資料夾的 `app` 裡，不會重跑 `npm install`。所以：

- 後端這次沒有加新的套件，原本裝好的 `node_modules` 就夠用
- 資料表多了兩張，`scripts/demo.ts` 開機的時候會自己發現 Prisma 的程式是舊的，自動重新產生，然後照常建資料表（舊的資料會留著）
- 這兩件事我用「舊的 2D 版資料＋舊的 Prisma 程式」實際試過：開得起來、舊帳號登得進去、可以噴漆
- 12/18 玩家的資料表又多了幾欄（免密碼、角色、分享位置），晚上又多了三張表（建築紀錄、成就、任務），一樣是開機的時候自己處理，不用另外做什麼
- 12/19 的隊伍標記、加到主畫面都沒有動資料表。加到主畫面多了 `public/icons/` 這個資料夾跟 `public/` 裡的 `sw.js`、`pwa.js`、`offline.html`，複製的時候整個 `public/` 一起貼過去就好
- 12/19 的新手教學多了一張表（`TutorialStep`）跟玩家的一欄（`tutorialHidden`），一樣是開機的時候自己處理。已經有的玩家教學會先收起來，不會突然跳出來
- 12/19 的本局大魔王在每一局多了一欄（`Round.bosses`），一樣是開機的時候自己加。更新的時候正在玩的那局沒有大魔王，下一局開始才有
- **12/20 的 3D 頁多了一個套件**（`maplibre-gl`，畫 3D 地圖用的），這次要在專案資料夾跑一次 `npm install`，或直接用新的安裝檔。沒裝也不會壞：後端照樣開得起來，只是打開網址會先進 2D 版，開機的時候會印一行提醒

## 免密碼進場（取個名字就玩）

以前一進去要打帳號密碼，每次都要打很煩。現在改成跟 Google 共編一樣：一進去就幫你想好一個名字（「匿名的浣熊」那種），按一下就開始玩。密碼可填可不填：進場畫面就有一格「密碼（可填可不填）」，不填直接玩；填了的話換手機也能玩同一個角色，進遊戲之後再設也可以。

### 怎麼運作

- 名字是「形容詞 + 動物」，20 個形容詞（迷路的、趕上課的、喝珍奶的…）配 24 種動物（浣熊、水豚、白鷺鷥、石虎、烏賊…），共 480 種，在 `src/domain/names.ts`，想加新的直接加進那兩個清單。後端會挑現在沒人用的；真的都撞名了就在後面加數字（「匿名的浣熊2」）
- 按「開始玩」後端就開一個新角色，給一張通行證（token，30 天有效）。前端把它存在手機的 `localStorage`，下次打開直接拿來用，不用再輸入任何東西
- 沒設密碼的角色只認這張通行證，別人不能拿同一個名字加隨便一個密碼登入。所以清掉瀏覽器資料、換手機、按登出，或是通行證過了 30 天，就回不到這個角色了（名字也會一直被占著）。要玩比較久的人提醒他設個密碼
- 設了密碼之後就跟以前的帳號一樣，可以在任何裝置用「名字 + 密碼」登入
- 進場畫面的密碼欄（12/19 加的）：沒填就是上面那樣開一個沒密碼的角色。有填的話，名字沒人用過就是註冊、順便把密碼設好；名字是自己以前設過密碼的，就是登回那個角色（隊伍照舊，選的隊伍不算數）。密碼錯一樣會被擋（5 分鐘錯 5 次要等）。名字是別人沒設密碼的角色，填密碼也登不進去
- 以前用帳號密碼註冊的人完全不受影響，照樣用 `/auth/login`

### 給前端（`/play/`）的對接步驟

1. 打開頁面先看 `localStorage` 有沒有 token。有的話直接 `GET /players/me`：成功就進遊戲；回 `401` 才把 token 丟掉、顯示名字畫面。網路斷掉之類的其他錯誤不要丟，不然沒設密碼的人就回不來了
2. 名字畫面：`GET /auth/name` 拿 `{ nickname }` 填進輸入框。旁邊放一顆「換一個」，再叫一次就好
3. 隊伍選單第一個放「隨機分派」（值是 `"random"`），後面列 `GET /map/grid` 裡 `joinable: true` 的隊伍
4. 密碼欄（可填可不填）：`type="password"`、至少 4 個字，旁邊寫「不填也能玩」
5. 按開始：`POST /auth/guest` 送 `{ nickname, teamId, password }`（三個都可以不給，密碼空著就不要送或送空字串）。開了新角色回 `201 { token, player, created: true }`；有填密碼、而且是登回自己本來的角色回 `200`（`created: false`）。把 `token` 存進 `localStorage`。錯誤：名字被用過了 `409 NICKNAME_TAKEN`（沒填密碼的話可以提醒他「是你自己的名字的話把密碼填上」）、密碼錯 `401 WRONG_PASSWORD`、錯太多次 `429 TOO_MANY_ATTEMPTS`，把訊息顯示出來就好。按鈕記得送出時先鎖住，不然按兩下會開兩個角色
6. 進遊戲之後 `player.hasPassword` 是 `false` 的話，找個地方放「設密碼」：`POST /players/me/password` 送 `{ password }`（至少 4 個字）。已經有密碼要改的話一起送 `oldPassword`
7. 換裝置的人：直接在名字畫面打自己的名字跟密碼就好（第 5 步）。也可以另外放一個「我設過密碼，用密碼登入」，叫 `POST /auth/login` 送 `{ nickname, password }`，不要帶 `teamId`，這樣名字打錯的時候會回 `TEAM_REQUIRED` 而不是開一個新角色（前端可以把它翻成「沒有這個名字」）
8. 登出：`hasPassword` 是 `false` 的話先跳確認，講清楚登出就回不來了

2D 的 demo 頁（`public/demo.js` 的「進場畫面」那段）已經照這個做好了，可以直接參考。

## 角色跟隊友位置

組內提的「像寶可夢那樣，在自己的位置上放一個角色」。每個人都有一隻動物當角色，地圖上看得到自己隊友站在哪，要接力塗同一棟建築的時候比較好找人。

### 怎麼運作

- 角色就是名字裡的那隻動物：「匿名的浣熊」就是浣熊。自己取的名字裡沒有動物的話，後端會固定分一隻給你。遊戲裡可以自己換（24 種，清單在 `src/domain/names.ts` 的 `AVATARS`）
- 每種動物有一個英文代號（`raccoon`、`capybara`…），前端用它對應 3D 模型；還沒有模型的話可以先用清單裡的 emoji，2D demo 頁就是這樣
- 隊友一移動，後端就把位置轉給同隊的人（同一個人最多每秒一次，人停下來的時候最後那個位置一定會送到）

### 隱私

- 只給同隊看，別隊、大螢幕都拿不到
- 只有人在校園範圍裡才分享，在校外（例如在家）的位置不會給任何人
- 兩分鐘沒更新就當成不在線上，不給了（`config.ts` 的 `teammates.freshSec`）
- 自己可以關掉（demo 頁右邊「我的角色」的勾勾），關掉之後隊友那邊會馬上不見

### 給前端（`/play/`）的對接

- `GET /avatars`：所有角色 `{ id, name, emoji }`，換角色的選單用，不用登入
- `GET /players/me` 跟登入的回傳多了 `avatar`（角色代號）、`sharePosition`（有沒有分享位置）
- `PATCH /players/me` 送 `{ avatar }` 或 `{ sharePosition }` 改設定，只給要改的就好
- 剛進遊戲：`GET /players/team` 拿 `{ teammates, freshSec }`，`teammates` 是現在線上的隊友 `{ playerId, nickname, teamId, avatar, lat, lng, at }`（不包含自己）
- 之後收 Socket.IO 的 `teammate:moved`（格式一樣，有新位置就移過去，沒看過的就新增一隻），還有 `teammate:hidden`（`{ playerId }`，他關掉分享了，拿掉）
- 自己的位置也會被送回來（自己也在隊伍的房間裡），看到 `playerId` 是自己的就跳過
- 前端自己每幾秒檢查一次，`at` 超過 `freshSec` 秒的隊友拿掉（可能關掉 App 了）
- 名字是玩家自己打的，畫在畫面上的時候當成文字放，不要直接塞進 HTML

2D demo 頁的 `avatarIcon`、`upsertTeammate` 那幾段已經照這個做好了，可以參考。

## 隊伍標記

看得到隊友在哪之後，下一步就是叫隊友過來。在地圖上長按一個地方（電腦是按右鍵），選一種標記，同隊的人地圖上馬上會出現一個一直在擴散的圈圈，動態也會講「匿名的浣熊：一起打這裡（總圖書館），離你 240 公尺」。

### 規則

- 只有 4 種可以選：📍 來這裡、🎯 一起打這裡、🛡️ 守住這裡、⚠️ 小心，別隊在這。不能自己打字，這樣不怕有人在上面亂罵人，手機上也比較好按
- 只給同隊看，別隊、大螢幕都看不到（大螢幕是投影給所有人看的，放上去就等於告訴別隊了）
- 30 秒後自己不見。每個人同時只有一個標記，再標一次就換到新的地方
- 標完要等 3 秒才能再標，免得有人一直狂按洗版
- 標在建築上或旁邊 15 公尺內，會自動帶上館名。3D 地圖上點到建築的話，前端可以直接說是哪棟（跟噴漆一樣帶 `buildingId`）
- 只能標在台大校界裡，標在校外會被擋（`OUTSIDE_CAMPUS`）
- 一局結束全部清掉
- 標記只放在後端的記憶體裡，不存資料庫。後端重開的話標記會不見，反正 30 秒後也會不見
- 秒數、冷卻、多近算標那棟在 `config.ts` 的 `game.pings`；想加新的種類，改 `src/domain/pings.ts` 的 `PING_KINDS`

### 給前端（`/play/`）的對接

- 剛進遊戲（還有斷線重連的時候）：`GET /players/team/pings` 拿 `{ pings, kinds, lifeSec, cooldownSec }`。`kinds` 是選單要列的種類 `{ id, emoji, label }`，`pings` 是現在還在的標記（包含自己的）
- 標：Socket.IO 送 `ping:send`，內容是 `{ lat, lng, kind, buildingId? }`，回覆就是那個標記。標太快會回 `COOLDOWN`（`details.readyAt` 是什麼時候可以再標）
- 收回自己的：送 `ping:clear`，回 `{ removed }`
- 同隊每個人（包含自己）都會收到 `ping:placed`：`{ id, playerId, nickname, avatar, teamId, kind, emoji, label, lat, lng, building: { id, name } | null, at, expiresAt }`。同一個 `playerId` 已經有標記的話，把舊的換掉
- 收到 `ping:removed`（`{ id, playerId }`）就拿掉那個人的標記。`id` 要對得上才拿，他可能已經換到新的地方了
- 時間到不會另外通知，前端自己照 `expiresAt` 拿掉；收到 `round:ended` 也全部拿掉
- 自己送出去的那個也會收到 `ping:placed`，回覆跟事件看 `id` 一樣的話只畫一次
- 3D 版可以做得更好玩：標記在畫面外的時候，在畫面邊邊放一個箭頭指過去
- 名字是玩家自己打的，畫在畫面上的時候當成文字放，不要直接塞進 HTML

2D demo 頁的 `openPingMenu`、`showPing`、`removePing` 那幾段已經照這個做好了，可以參考。

## 大螢幕（投影用）

上台 demo 或在系館擺攤的時候，用投影機開 `/screen.html`，大家就能一起看整個校園現在被塗成什麼樣子：

- 左邊是校園地圖：建築照隊伍顏色塗，塗越多層越濃，塗滿的外框加粗；地上的水花也看得到
- 右邊是各隊分數的長條、即時動態（「匿名的浣熊（螢光粉）塗滿了『普通教學館』！」、丟超大水彈、把別隊的洗回白的、解鎖成就、完成任務）、這一局的倒數
- 地圖左下角是這局的大魔王（誰的、塗到幾層）跟任務（幾個人完成了）；地圖上大魔王那棟有「👹 館名 幾層/幾層」的牌子
- 有人打倒大魔王的時候，地圖上面會跳出大字「👹 螢光粉打倒了大魔王『總圖書館』！ +50 分」
- 右下角有 QR code，台下的人手機一掃就打開遊戲，取個名字就加入了（剛好接上免密碼進場）
- 一局結束先播縮時回放（整局快轉成 20 秒，下面有一節在講），播完再蓋一張大大的結算：誰贏、每隊幾分、MVP，20 秒後自己收起來（點一下也可以）

用法：

- `npm run demo` 開好之後，終端機會印「大螢幕」的網址，用那個開。QR code 是照「打開大螢幕的網址」產生的，所以不要用 `localhost` 開，不然別人掃了連不到（畫面上會提醒）
- 要手機 4G 也連得到的話用手機版（setup 選 `2`），終端機會印一個 `https://…/screen.html`
- 想指定 QR code 的網址：`/screen.html?join=https://你的網址/`
- 有 3D 版（`public/play/`）的話，QR code 會直接帶大家進 3D 版
- 想重播以前的某一局：`/screen.html?replay=3`（重播第 3 局），demo 前可以先練習一下
- 大螢幕不用登入，用的是「觀戰」連線（Socket.IO 連的時候帶 `{ spectator: true }`），只收得到大家都看得到的東西（噴漆、結算、成就、任務），看不到任何一隊的隊友位置、隊伍標記、迷霧、交易
- QR code 的圖是後端 `GET /qr.svg?text=網址` 產生的，用的是 demo 本來就有裝的 `qrcode-terminal` 套件裡附的程式，不用多裝東西

## 成就跟本局任務

讓大家玩久一點、有東西可以追。大部分是 3D 畫布（噴漆）的玩法，2D demo 頁切到「🎨 噴漆」也拿得到（見上面「在 2D demo 頁也能噴」）。

### 本局任務

- 每一局從 6 個任務裡抽 3 個，大家拿到的都一樣，例如「丟 2 顆超大水彈」「塗到 5 棟不同的建築」「洗掉別隊 3 層漆」
- 抽哪 3 個是照「第幾局」算的，同一局不管問幾次都一樣，所以不用存進資料庫
- 進度是每個人自己的，只算這一局做的事。完成一個補 30 墨水，墨水滿了就補到滿為止
- 在教室點地圖玩的時候（`allowDemoFreePaint` 是 `true`）不會抽到要走路的任務，因為根本不會走路
- 任務清單在 `src/domain/missions.ts`，想加新的直接加；一局抽幾個、補多少墨水在 `config.ts` 的 `canvas3d.missions`

### 成就

解鎖了就是永久的，一局結束也不會清掉。清單跟門檻在 `src/domain/achievements.ts`：

| 成就 | 怎麼拿 |
|---|---|
| 🎯 第一發 | 噴出第一發漆彈 |
| 💯 百發百中 | 累計噴 100 發 |
| 👟 散步達人 | 邊走邊噴，累計留下 50 個走路軌跡 |
| 🏁 最後一塊拼圖 | 親手補上塗滿一棟的最後一發 |
| 🏰 包租公 | 累計親手塗滿 10 棟 |
| 🗺️ 校園巡禮 | 塗過 10 棟不同的建築 |
| 🧽 洗白白 | 把別隊的建築洗回白的 |
| 💣 一石三鳥 | 一顆超大水彈同時塗到 3 棟 |
| ⛩️ 神廟獵人 | 一局之內找到全部的隱藏神廟 |
| 👑 本局 MVP | 拿到一局的 MVP 第一名（3D 畫布） |
| 🏆 勝利的滋味 | 那局有噴過漆，而且你們隊贏了 |
| 🎓 新手畢業 | 做完新手教學的每一步（見下面「新手教學」） |
| 👹 打倒大魔王 | 親手補上本局大魔王的最後一發（見下面「本局大魔王」） |

累計的成就是從 12/18 晚上開始算的，在那之前噴的不算。

### 給前端（`/play/`）的對接

- `GET /players/me/progress`：自己的成就（全部列出來，沒解鎖的 `unlockedAt` 是 `null`）跟這局任務的進度：`{ achievements, roundId, missions: [{ id, text, target, rewardInk, progress, completedAt }] }`。進遊戲、換局的時候拿一次
- `paint:shoot` 的回覆多了 `achievements`（這發解鎖的成就）、`missions`（這發完成的任務）、`bonusInk`（任務獎勵真的補了多少，`ink` 已經算進去了），有東西就直接跳通知
- Socket.IO 的 `achievement:unlocked`、`mission:completed` 是送給所有人的（大螢幕的動態要用）。`playerId` 是自己的就跳通知、重新拿一次進度；隊友的也可以講一聲
- 找到全部神廟、一局結束拿到 MVP 或勝利，這幾個不是噴漆的回覆，只會收到 `achievement:unlocked`
- `GET /achievements`（所有成就）、`GET /missions`（這局的任務跟幾個人完成了）不用登入
- 2D demo 頁右邊的「本局任務」「成就」（`public/demo.js` 的 `loadProgress`）已經照這個做好了，可以參考

## 新手教學

第一次玩的人，地圖左下角會有一張小卡片，一步一步帶他把基本玩法做一次。每一步都要真的做到才算，不是按「下一步」就過：

| 步驟 | 做什麼算過 |
|---|---|
| 🎯 噴第一發 | 噴中一棟建築 |
| 🔁 換一棟塗 | 噴中第二棟不同的建築（順便學到「同一棟不能連打」） |
| 💣 丟超大水彈 | 丟一顆超大水彈 |
| 👟 邊走邊噴 | 開著 GPS 走路留下走路軌跡。只有拿手機在戶外玩（`allowDemoFreePaint` 是 `false`）才會教，在教室點地圖的時候跳過 |
| 📍 叫隊友過來 | 在地圖上標一個隊伍標記 |

- 順序不用照著來，哪一步先做到都算。做到一步卡片會閃一下綠色，換下一步
- 全部做完解鎖成就「🎓 新手畢業」，大螢幕的動態會說「🎓 歡迎新玩家 ○○○！」，剛掃 QR code 進來的同學會看到自己上大螢幕
- 不想看的人按卡片上的「先不用」就收起來了（會記在後端，換裝置也一樣）。想再看就按「我的角色」裡的「📖 新手教學」，做到的進度都還在
- 卡片上有捷徑按鈕（「🎨 切到噴漆」「💣 拿出超大水彈」「📍 開 GPS」），手機上那些按鈕在地圖下面，不用往下捲
- 12/19 之前就有的玩家教學會先收起來，不會突然跳出來；想玩一樣按「📖 新手教學」打開。他們以前噴過的東西會算進去（噴下一發的時候一起打勾）
- 收起來的人進度還是照記，只是 2D 頁不會在動態一直講「做到了」
- 步驟寫在 `src/domain/tutorial.ts`，想加新的一步照最上面的說明加

### 給前端（`/play/`）的對接

- `GET /players/me/progress` 多了 `tutorial`：`{ hidden, steps: [{ id, emoji, title, text, doneAt }], done, total, finishedAt }`。`hidden` 是 `true` 就不要顯示；`finishedAt` 有值就是畢業了
- 「要做什麼」（`title`、`text`）後端給，「在畫面上怎麼做」（按哪個按鈕）每個前端不一樣，要自己寫。2D 頁的寫法在 `public/demo.js` 的 `tutorialHow`
- 做到一步，後端只會送給他自己 `tutorial:updated`：`{ steps: [剛做到的], done, total, finished }`。`paint:shoot` 的回覆也多了 `tutorial`（這發做到的步驟），兩個擇一用就好
- 畢業的時候會收到 `achievement:unlocked`（`achievement.id` 是 `"graduate"`），大家都收得到
- 收起來、打開：`PATCH /players/me` 送 `{ tutorialHidden: true }` 或 `false`
- 2D demo 頁的卡片（`public/demo.js` 的 `renderTutorial`、`onTutorial`）可以參考

## 本局大魔王

> **12/20 起預設關掉了**（`config.ts` 的 `canvas3d.bosses.perRound` 改成 `0`）：組員覺得不用攻克目標，大家自由塗就好。主持人結束一局的時候還是可以「我來選」指定下一局的大魔王；想恢復每局隨機挑，把 `perRound` 改回 `2` 就好（下一局開始算）。下面寫的是打開的時候的規則。

打開的話，每一局會挑 2 棟有名的大建築當「大魔王」，給大家一個一起搶的目標：

- 大魔王要塗 15 層才算佔領（一般的建築是 5 層），塗滿那隊加 50 分（一般的是 5 分）。洗漆、保護期、不能連打這些規則都一樣
- 一個人不能連打，15 層一定要找隊友接力，剛好配隊伍標記「🎯 一起打這裡」。別隊也可以來洗，會變成拉鋸戰
- 開新的一局的時候隨機挑：OSM 上有真正名字、1500 平方公尺以上的建築才能當，工地、棚架、溫室、倉庫不算；兩隻至少隔 250 公尺，大家才會分頭打；上一局的大魔王這局先不會再出來
- 挑好就存在那一局，所以中途改設定、改建築清冊都不會影響已經開始的局，以前的局重播、算分也是照當時的
- 打倒大魔王的人解鎖成就「👹 打倒大魔王」；一局結束的結算會寫大魔王最後是誰的
- 數字在 `config.ts` 的 `canvas3d.bosses`，`perRound` 填 0 就沒有大魔王

在哪裡看得到：

- 大螢幕：左下角的卡片、地圖上的牌子、打倒的時候跳大字、結算卡最下面
- 2D demo 頁：「點地圖的時候」下面有「👹 本局大魔王」清單，點名字會切到噴漆、地圖移過去；噴漆的時候大魔王的外框是虛線，上面有牌子寫幾層。打到幾層要切到噴漆之後才看得到（不然要多下載 300 多 KB 的建築資料）

### 主持人指定大魔王

用主持人網址（後面有 `?admin=…` 的那個）打開 2D 頁，右邊會有一塊「🎤 主持人」：

1. 「下一局要不要大魔王」選一個：**不要**（預設，下一局沒有大魔王）、**我來選**（會跑出兩個下拉選單，選想要的建築）、**隨機挑**（`perRound` 不是 0 的時候才會出現，照設定挑幾隻）
2. 按「⏭ 結束這一局，馬上開新的一局」，確認視窗會再講一次下一局的大魔王是誰，按確定就換局

下拉選單裡是能當大魔王的那些建築（照筆畫排），兩個選一樣的就只算一隻；選了「我來選」卻一個都沒選，按結束的時候會叫你先選。Windows 的同學也一樣用網頁按，不用打指令。

想用指令的話也可以，結束這一局的時候帶 `nextBosses`（建築的 id，最多 5 棟，`GET /map/buildings` 查得到，下面的 `rel_14045849` 就是總圖）。指令可以指定任何一棟建築，不一定要在選單裡：

```
curl -X POST http://localhost:3000/admin/round/end -H "X-Admin-Key: 主持人密碼" -H "Content-Type: application/json" -d '{"nextBosses":["rel_14045849"]}'
```

給空陣列 `[]` 就是下一局沒有大魔王，不給就隨機挑。沒有這棟建築會回 `400 UNKNOWN_BUILDING`，這局也不會被結束。（這行是 Mac 終端機的寫法，Windows 的命令提示字元不認單引號，所以 Windows 就用網頁按吧）

### 給前端（`/play/`）的對接

- `GET /map/canvas` 多了 `bosses`：`[{ buildingId, name, lat, lng, maxHp, bonusScore }]`。`GET /rounds` 的每一局、`round:ended` 的 `round` 跟 `next` 也有一樣的 `bosses`，換局的時候直接用 `next.bosses` 就好
- 大魔王那棟的 `maxHp` 本來就是 15（`updatedBuildings`、畫布裡的都是），3D 版照 `hp / maxHp` 畫樓層的話不用改
- 想特別標出來（頭上放個 👹、外框發光），就照 `bosses` 的 `buildingId` 找那棟
- 打倒的時候不會有另外的事件：`canvas:painted` 裡那棟變成 `hp === maxHp`、之前不是，就是剛被打倒了。打倒的人也會收到 `achievement:unlocked`（`"boss_slayer"`，第一次才有）
- 結算結果多了 `bosses`：`[{ buildingId, name, ownerTeamId, hp, maxHp, captured }]`
- 2D 頁的寫法在 `public/demo.js` 的「本局大魔王」那段，大螢幕在 `public/screen.js` 的 `renderBosses`

## 縮時回放

一局結束的時候，大螢幕會先把整局快轉成 20 秒播一次：地圖從白的開始，水花一個一個冒出來、建築一層一層變色，右邊的分數長條也跟著跑，播完再跳結算。

- 建築每被打中一下，後端就記一筆（`BuildingHit` 這張表，被擋下來的不算）。以前只存每棟最後的樣子，沒辦法回放
- `GET /rounds/:id/replay` 給一整局的水花跟建築紀錄，不用登入。為了不要太大，每一筆是一排數字，格式寫在 `src/domain/replay.ts` 最上面
- 超過 6000 筆會平均挑一部分（`config.ts` 的 `canvas3d.replayMaxEvents`），但每棟建築的最後一下一定留著，播完的顏色才會跟結算一樣
- 很多人同時打同一棟的時候，紀錄是照真的塗上去的順序編號的，回放照這個順序播。我用壓力測試（四個人同時打同一棟）對過，播完的每一棟都跟畫布一模一樣
- 以前的局也能重播：`/screen.html?replay=3`。12/18 晚上之前的局沒有建築紀錄，重播只會有地上的水花
- 前端想在結算畫面放回放的話，用同一個 API，`public/screen.js` 的 `playReplay` 可以參考

## 拿手機在校園裡玩

想讓大家拿手機、開 GPS 在校園裡真的走來走去的話，用這個開 demo：

點 setup 的時候選 `2` 就好。會用終端機的話：

```
npm run demo:online
```

它會順便開一條 Cloudflare 的臨時通道，終端機會印出一個 `https://….trycloudflare.com` 的網址跟 QR code。同學用手機掃一下就能玩：

- 是 https，所以手機的 GPS 可以用
- 手機用 4G 也連得到，不用跟你連同一個 Wi-Fi
- 免費、不用註冊帳號。第一次用會自動下載 Cloudflare 官方的 `cloudflared` 程式（20～50 MB），之後就不用再下載

要注意的地方：

- 遊戲是跑在你的電腦上，所以大家在玩的時候，你的電腦要一直開著、連著網路，demo 不能關。可以把筆電放在教室或系館，自己拿手機出去走
- 網址每次開都不一樣，demo 關掉網址就失效
- 拿到網址的人都進得來，所以只傳給要玩的同學就好；主持人自己用手機的話，終端機另外有印一個帶 `?admin=…` 的網址，那個不要傳出去
- 同學點開網址取個名字就能玩，不用註冊。換手機也想玩同一個角色的人，在遊戲裡按「設密碼」就好
- 為了不讓別人亂猜密碼，同一個帳號 5 分鐘內密碼錯 5 次，就要等那 5 分鐘過了才能再試（`config.ts` 的 `loginLimit`）
- 手機開 GPS 的時候，人走到畫面邊邊地圖會自己跟過去；手機支援的話螢幕也不會自己暗掉（螢幕暗掉瀏覽器就拿不到 GPS 了）。iPhone 要 iOS 16.4 以上才有這個功能，舊的就要自己記得不要讓螢幕關掉
- 這是給測試用的臨時通道，人多（同時幾百個請求）會被限制。之後真的要給很多人玩、或想要 24 小時都開著，再把後端搬到雲端主機
- 通道開不起來的話（例如學校網路擋掉），demo 還是會照常開著，只是手機不能用 GPS，同一個 Wi-Fi 的網址一樣能用

## 加到手機主畫面

遊戲可以像 App 一樣放到手機桌面上：有自己的圖示（一灘螢光粉的漆），點開來是全螢幕，沒有網址列，地圖比較大。這種網頁叫 PWA，不用上架 App Store，也不用另外寫一個 App。

怎麼加：

- Android（Chrome）：遊戲最上面那條會多一顆「📲 加到主畫面」，按下去再按「安裝」就好
- iPhone、iPad：沒辦法用按鈕直接裝，按「📲 加到主畫面」會跳出教學：按瀏覽器的「分享」→「加入主畫面」
- 電腦版 Chrome 也可以裝，會變成一個獨立的視窗
- 已經是從主畫面打開的話，按鈕就不會出現

要注意的地方：

- 一定要 https 的網址手機才肯裝。所以要用「手機版」（setup 選 `2`，或 `npm run demo:online`），或是放到雲端主機之後的網址。用同一個 Wi-Fi 的 `http://192.168…` 開的話，Android 不會出現按鈕（瀏覽器選單裡的「加到主畫面」只會做一個捷徑，打開還是有網址列）
- 手機版 demo 每次開網址都不一樣，加到主畫面的圖示只有那一次能用。下次開 demo 要用新的網址重新加，舊的圖示打開會看到「連不上伺服器」，可以刪掉
- 真的要一直用的話，要放到雲端主機（網址固定），那時候加一次就一直能用
- iPhone 從主畫面打開的時候，跟瀏覽器是分開記東西的，記不得你在瀏覽器裡的角色，會變成一個新的人。想留著角色的話，先按「🔒 設密碼」，從主畫面打開之後用「我設過密碼，用密碼登入」登回來就好（iPhone 的按鈕按下去也會提醒這件事）。Android 沒有這個問題
- 沒網路的時候打開，會看到一頁「連不上伺服器」，網路回來按「再試一次」就好。遊戲本身一定要連網才能玩，所以除了這一頁，沒有存任何東西在手機裡，後端更新之後大家重新整理就是新的

### 用到的檔案

- `GET /manifest.webmanifest`：手機看這個知道遊戲叫什麼、圖示是哪張、從主畫面打開要開哪一頁（內容在 `src/lib/manifest.ts`）。有 3D 版（`public/play/index.html`）的話，從主畫面打開就直接進 3D 版，沒有就是 2D 的 demo 頁
- `public/icons/`：圖示。`scripts/make-icons.ts` 畫的，想改圖案改那個檔案的 `SHAPES`，再跑 `npm run icons`。不用裝任何套件
- `public/sw.js`：Service Worker，只負責「沒網路的時候給 `offline.html`」，其他的照常走網路
- `public/pwa.js`：裝好 `sw.js`、記住「現在可以安裝」的時機，給頁面上的按鈕用

### 給前端（`/play/`）的對接

在 `public/play/index.html` 的 `<head>` 加這幾行：

```html
<link rel="manifest" href="/manifest.webmanifest" />
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml" />
<meta name="theme-color" content="#ffffff" />
<script src="/pwa.js"></script>
```

然後放一顆「加到主畫面」的按鈕，用 `window.pwa`（說明寫在 `public/pwa.js` 最上面）。2D demo 頁的 `setupInstall`（`public/demo.js`）可以直接照抄。3D 版是全螢幕的話，`theme-color` 可以改成跟你們畫面最上面一樣的顏色。

## GitHub 上有什麼

程式放在 GitHub：https://github.com/chiangshana/ntu-splatoon 。12/23 起是公開的，誰都看得到、可以下載，不用登入；能直接改的只有被加進去的人（repo 的 Settings → Collaborators → Add people）。

| 在哪 | 放了什麼 |
| --- | --- |
| `main` 分支 | 這個資料夾（3D 版，現在在用的）。push 上去 Render 就會自己重新部署正式網址 |
| `old-2d-grid` 分支 | 原本的 `NTU Splatoon` 資料夾 12/02 的樣子（格子版），只是留存 |
| Releases | 做好的安裝檔（`NTU-Splatoon-Setup.exe`）、Mac 用的 zip、說明 PDF；舊格子版的安裝檔跟 zip 也在 |

**故意沒放上去的**（都在 `.gitignore` 裡，或根本不在這台電腦上）：

- `.data/`：demo 的資料庫、本機的主持人密碼、簽登入通行證用的密鑰
- `.env`：自己開發時的設定
- 正式網址的資料庫網址（Neon）跟主持人密碼：只存在 Render 那個服務的「Environment」裡
- `node_modules/`、`build/`、`release/`：都可以重新產生（安裝檔跟 zip 改放在 Releases）

repo 裡沒有任何真的密碼，只有範例設定裡本機用的 `postgres`、`dev-admin` 這種預設值。

## 分享給同學

用 Windows 的同學直接給 `release/NTU-Splatoon-Setup.exe` 就好（要先跑 `npm run build:win` 做出來，見下面「做 Windows 安裝檔」）。用 Mac 的同學給 zip：

跑 `npm run share`，會打包成 `release/ntu-splatoon-demo.zip`。裡面不包 `node_modules`、`.data`、`.env`，所以只有 5 MB 左右（大部分是說明的 PDF 跟它的圖）。同學拿到之後解壓縮、點 setup 就好。這個指令用的是 Mac 內建的 zip，要在 Mac 上跑。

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

改了程式之後要重做一次安裝檔，同學重新裝就會更新。`npm run build:win -- --check-on-this-mac` 會用一樣的方法裝一份 Mac 版的到 `build/check/app`，可以在 Mac 上先試跑，確定套件沒有少。試跑的那份有自己的主持人密碼，要對它跑 `npm run test:e2e` 的話，在專案資料夾打 `ADMIN_KEY="$(cat build/check/app/.data/admin-key)" npm run test:e2e`，不然一局結束那段會說密碼不對。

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
├── render.yaml                # 放到 Render 雲端主機的設定（見「放到雲端主機」）
├── NTU-Splatoon-guide.pdf     # 進度與功能說明（npm run guide 從 docs/guide.html 印出來的）
├── docs/
│   ├── guide.html             # 進度與功能說明的原稿，用瀏覽器打開就能看
│   ├── img/                   # 說明裡的截圖
│   └── 資料/                  # 規格書 v1.1、預演簡報這些組裡傳的文件（裡面有 README）
├── public/                    # 網頁
│   ├── play/                  # 3D 版（打開網址就是這頁，MapLibre）
│   │   ├── index.html         # 畫面的骨架
│   │   ├── play.js            # 會動的部分：3D 建築、噴漆、一層一層往上爬的顏料、即時更新、主持人
│   │   └── play.css           # 顏色、排版（手機優先）
│   ├── index.html             # 2D 版的骨架（/index.html，Leaflet）
│   ├── demo.js                # 2D 版會動的部分
│   ├── demo.css               # 2D 版的顏色、排版
│   ├── screen.html            # 大螢幕（投影用）：整個校園的戰況、掃了就能加入的 QR code
│   ├── screen.js
│   ├── screen.css
│   ├── pwa.js                 # 加到手機主畫面：裝好 sw.js、記住「可以安裝」的時機
│   ├── sw.js                  # Service Worker：沒網路的時候給 offline.html
│   ├── offline.html           # 「連不上伺服器」那頁
│   └── icons/                 # 遊戲的圖示（npm run icons 畫的）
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
│   ├── osm-buildings.ts       # 3D 畫布：從 OSM 抓全校建築，存成 src/data/ntu-buildings.json
│   ├── make-icons.ts          # npm run icons：畫遊戲的圖示，存到 public/icons/
│   ├── guide-pdf.ts           # npm run guide：用電腦上的 Chrome 把 docs/guide.html 印成 NTU-Splatoon-guide.pdf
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
│   │   ├── ntu-campus.json    # 台大校總區的邊界（GeoJSON，OSM 的資料）
│   │   └── ntu-buildings.json # 3D 畫布：全校建築的形狀、樓高、館名（npm run osm:buildings 抓的，可以直接改）
│   ├── buildings.ts           # 3D 畫布：開機時把建築換成公尺座標，判斷一發打到哪幾棟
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
│   │   ├── attempts.ts        # 擋亂試密碼：錯太多次先不給試
│   │   ├── names.ts           # 預設名字：「形容詞 + 動物」，像「匿名的浣熊」；角色（動物）清單
│   │   ├── teams.ts           # 隨機分派隊伍：挑人最少的那隊
│   │   ├── paint.ts           # 3D 畫布的規則：5 發塗滿、不能連打、保護期、洗漆、分數、走路回墨水
│   │   ├── polygon.ts         # 多邊形的計算：面積、中心點、離建築多遠
│   │   ├── achievements.ts    # 成就清單、什麼時候算達成
│   │   ├── missions.ts        # 本局任務清單、每局抽哪幾個、進度
│   │   ├── pings.ts           # 隊伍標記：有哪幾種、冷卻、一個人只有一個、多久不見
│   │   ├── tutorial.ts        # 新手教學：有哪幾步、什麼時候算做到
│   │   ├── bosses.ts          # 本局大魔王：誰能當、怎麼挑（隔夠遠、上一局的先不要）
│   │   └── replay.ts          # 縮時回放：把一局的水花跟建築紀錄壓小
│   │
│   ├── services/              # 真正做事的地方，會讀寫資料庫
│   │   ├── player.service.ts      # 登入、免密碼進場、設密碼、玩家資料
│   │   ├── location.service.ts    # 收到位置之後要做的事都在這
│   │   ├── ability.service.ts     # 放技能
│   │   ├── territory.service.ts   # 塗色、護盾、開視野、記分板、排行榜，還有通知地圖變化
│   │   ├── landmark.service.ts    # 地標、補給點、神廟
│   │   ├── inventory.service.ts   # 背包、用道具
│   │   ├── trade.service.ts       # 交易
│   │   ├── round.service.ts       # 一局的計時、結算、清空、開下一局
│   │   ├── teammate.service.ts    # 隊友位置：只給同隊、只有在校園裡、可以關掉
│   │   ├── ping.service.ts        # 隊伍標記：檢查標的地方、帶上館名、通知同隊
│   │   ├── paint.service.ts       # 3D 畫布：噴漆彈、拿整張畫布、算分數、記建築紀錄
│   │   ├── boss.service.ts        # 本局大魔王：開局的時候挑、給前端看的樣子、結算的時候誰打倒了
│   │   ├── progress.service.ts    # 成就、本局任務、新手教學：什麼時候檢查、解鎖之後通知大家、發獎勵
│   │   └── replay.service.ts      # 縮時回放：拿一局的水花跟建築紀錄
│   │
│   ├── routes/                # API：收請求、檢查格式、丟給 services
│   │   ├── auth.routes.ts
│   │   ├── map.routes.ts
│   │   ├── player.routes.ts   # 也有 /players/team/pings（隊伍標記）
│   │   ├── landmark.routes.ts
│   │   ├── inventory.routes.ts
│   │   ├── ability.routes.ts
│   │   ├── trade.routes.ts
│   │   ├── round.routes.ts    # 也有 /rounds/:id/replay（縮時回放）
│   │   ├── paint.routes.ts    # 3D 畫布的 /map/buildings、/map/canvas、/map/boss-candidates、/paint/shoot
│   │   └── progress.routes.ts # /achievements、/missions
│   │
│   ├── realtime/
│   │   └── socket.ts          # Socket.IO：檢查登入、收事件、把通知送到對的人；大螢幕的觀戰連線
│   │
│   ├── middleware/
│   │   ├── auth.ts            # 檢查有沒有登入、是不是主持人
│   │   └── error.ts           # 出錯時回傳的格式
│   │
│   └── lib/
│       ├── errors.ts          # AppError，統一的錯誤格式
│       ├── password.ts        # 密碼不存本人，存打亂過的版本（Node 內建的 scrypt）
│       ├── token.ts           # 發登入通行證（JWT）、檢查通行證
│       ├── throttle.ts        # 太常送就少送一點、但最後一次一定送到（隊友位置用）
│       ├── qr.ts              # 網址變成 QR code 的圖（大螢幕用）
│       └── manifest.ts        # 加到手機主畫面的說明書：名字、圖示、從主畫面打開哪一頁
│
├── test/                      # 單元測試
│   └── ui/                    # 3D 頁的瀏覽器測試（用 Chrome 模擬手機去點，見 test/ui/README.md）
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

放上雲端之後就有一個**固定的網址**，誰打開、什麼時候打開都能玩，不用有人開著電腦跑 demo。QR code 跟加到手機主畫面的圖示也會一直有效。

12/19 已經放上去了：

- 遊戲：https://ntu-splatoon.onrender.com
- 大螢幕：https://ntu-splatoon.onrender.com/screen.html
- 主持人：`https://ntu-splatoon.onrender.com/?admin=主持人密碼`（密碼是在 Render 填的 `ADMIN_KEY`，不要傳出去；要改的話到 Render 那個服務的「Environment」改，改完它會自己重開）
- 程式放在 GitHub（https://github.com/chiangshana/ntu-splatoon ，公開），push 上去 Render 就會自己重新部署

### 免費的做法：Render + Neon

- **Render** 跑後端（免費的 web service）
- **Neon** 放資料庫（免費的 PostgreSQL）。Render 自己也有免費資料庫，但 30 天就會被刪掉，所以不用它
- 兩個都可以直接用 GitHub 帳號登入，不用綁信用卡

設定已經寫在專案裡的 `render.yaml` 了，照下面做就好：

1. **程式放上 GitHub**：整個資料夾放到 GitHub 的 repo（私人、公開都可以；`.gitignore` 已經把 `node_modules`、`.data`、`.env`、`release`、`build` 這些排除了，不會傳上去）
2. **開資料庫**：到 [neon.com](https://neon.com) 用 GitHub 登入 → 開一個新的 project，地區選 **Singapore**（離台灣最近）→ 按「Connect」，把「Connection pooling」**關掉**，複製那串 `postgresql://…` 開頭的網址
3. **開後端**：到 [render.com](https://render.com) 用 GitHub 登入 → 右上角「New」→「Blueprint」→ 選這個 repo → 它會照 `render.yaml` 列出要填的東西：
   - `DATABASE_URL`：貼上第 2 步複製的網址
   - `ADMIN_KEY`：主持人密碼，自己想一串**只有英文字母跟數字**的（會放在網址的 `?admin=` 後面，有符號的話會壞掉）
   - `JWT_SECRET` 不用填，Render 會自己產生
4. 按「Apply」，等它裝好、建好（第一次大概 3～5 分鐘），上面就會有 `https://….onrender.com` 的網址
5. 主持人用的網址是 `https://….onrender.com/?admin=你的ADMIN_KEY`，這個不要傳出去

之後改了程式，push 到 GitHub，Render 就會自己重新部署（`render.yaml` 裡的 `autoDeploy`）。資料表有新的會自己補上，舊的資料不會不見。

免費方案要注意的地方：

- **會睡著**：15 分鐘都沒人連，Render 就會讓它睡覺。下一個人打開要等大概 1 分鐘才會醒（這段時間會看到 Render 的等待畫面、或是一直在載入，不是壞掉）。上台 demo 前自己先打開一次
- Neon 的免費資料庫有 0.5 GB，我們的資料很小，玩一整學期都用不完。每個月還有固定的運算時間，後端醒著的時候資料庫也要醒著，一般上課、demo 這樣用不會超過；真的超過了那個月剩下的時間會連不上，下個月 1 號就恢復
- 要一直醒著、不用等的話，`render.yaml` 的 `plan: free` 改成 `starter`（要錢，每個月 7 美金左右，要綁信用卡）
- 現在 `allowDemoFreePaint` 是 `true`，拿到網址的人在哪裡都能點地圖噴漆。去戶外真的玩之前改成 `false`

### 換別家主機的話

設定大概是這樣（Azure、Railway 這些都差不多）：

- 建置指令：`npm ci --include=dev && npm run build`。開發用的套件也要一起裝，因為建資料表的 `prisma`、跑初始資料的 `tsx`、大螢幕 QR code 用的 `qrcode-terminal` 都放在 devDependencies
- 開機指令：`npm run start:cloud`。會先建資料表（`prisma migrate deploy`，新加的欄位會自己補上）、放初始資料（seed，重複跑沒關係），再開編譯好的後端
- 健康檢查的網址：`/health`
- 環境變數：`DATABASE_URL`（雲端的 PostgreSQL）、`JWT_SECRET`（隨機的長字串）、`ADMIN_KEY`（主持人密碼）、`NODE_ENV=production`。`PORT` 平台通常會自己給
- 只能開 1 台，不要開自動擴充：一局的計時、即時連線、擋亂試密碼、隊友位置的少送一點、隊伍標記，都記在那一台的記憶體裡，開兩台的話大家會看到不一樣的東西
- 3D 版（`public/play/`）就在 `public/` 裡跟後端一起上去，前後端同一個網址就不用處理跨網域，大螢幕的 QR code 也會直接帶大家進 3D 版
- 資料庫有分「直接連」跟「經過連線池（pooler、PgBouncer）」兩種網址的話，用直接連的。建資料表的 `prisma migrate deploy` 走連線池有時候會卡住

`NODE_ENV=production` 的時候沒設 `JWT_SECRET` 跟 `ADMIN_KEY`，後端會直接拒絕開機，不會用開發用的預設密碼。

放上去之後，我用正式網址看過一次：每一頁、地圖資料、大螢幕的 QR code 跟即時連線、手機打開首頁跟加到主畫面都正常。為了不在大家要玩的資料庫裡留下測試資料，那次沒有註冊、噴漆，所以不要在正式網址上跑 `npm run test:e2e`（會多出一堆測試帳號跟分數）。

放上去之前，12/19 我在自己電腦上模擬過 Render 的流程：複製一份乾淨的專案（沒有 `node_modules`）→ 跑建置指令 → 用正式環境的設定開機 → 260 項自動測試跟壓力測試都過。再開機第二次（Render 每次更新都會重開）資料也都還在，記憶體只用了 65 MB 左右（Render 免費的給 512 MB）。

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
npm run icons                   # 重新畫遊戲的圖示（public/icons/）
npm run guide                   # 重新印進度與功能說明的 PDF（要有 Chrome 或 Edge）
```

`.env` 長這樣：

```
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/ntu_splatoon"
PORT=3000
JWT_SECRET=change-me   # 上線前記得換掉
# ADMIN_KEY=           # 主持人密碼，開發時不用設（預設 dev-admin），上線一定要設
CORS_ORIGIN=*          # 前端的網址，開發時用 * 就好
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
- `Team`：隊伍的名字跟顏色，內容從 `config.ts` 的 `teams` 來（現在是 4 隊螢光色；以前的紅隊、藍隊留著給舊帳號用）。
- `Landmark`：地標，內容從 `prisma/landmarks.ts` 來，下面會說。

遊戲進行中才會產生的：

- `Player`：玩家，記暱稱、密碼（打亂過的；免密碼進場、還沒設密碼的人是空的）、哪一隊、剩多少墨水、最後出現在哪裡、自己選的角色、要不要分享位置給隊友、有沒有把新手教學收起來
- `InventoryItem`：背包，每個玩家每種道具有幾個
- `ClaimEvent`：每次佔領都記一筆（用技能塗的會連到那次技能），排行榜會用到，之後也可以拿來做回放
- `AbilityCast`：每次放技能記一筆，拿來算冷卻，也可以拿來回放
- `RevealedCell`：每一隊看得到哪些格子（戰爭迷霧）
- `LandmarkVisit`：誰去過哪個地標，用來算補給的冷卻時間，還有讓神廟每人只能領一次
- `Trade`：玩家之間的交易
- `Round`：每一局，什麼時候開始、什麼時候結束、結算結果、這局的大魔王
- `BuildingState`：3D 畫布，每一局每棟建築塗到第幾層、是哪隊的
- `InkSplatter`：3D 畫布，地上的每一個水花
- `BuildingHit`：3D 畫布，建築每被打中一下記一筆（塗還是洗、打完變怎樣），縮時回放、成就、任務都靠這個
- `PlayerAchievement`：誰解鎖了哪個成就、什麼時候
- `MissionDone`：誰在第幾局完成了哪個任務（任務本身是照局數抽的，不用存）
- `TutorialStep`：誰做到了新手教學的哪一步、什麼時候

3D 畫布的東西都記在那一局底下，一局結束不會刪，所以以前的局都能重播。

## 遊戲數值

都在 `config.ts` 的 `game` 裡，先隨便填的，玩起來不對再調：

- 一局 15 分鐘（`roundMinutes`，填 0 就是不限時間）
- 墨水上限 100，註冊時是滿的
- 墨水每 10 秒自己回 1，滿了就不回（`inkRegen`，`amount` 改成 0 就關掉）。不是真的每 10 秒去改資料庫，而是玩家有動作的時候，才把這段時間該回的一次補上
- 走路塗一格花 5 墨水
- 一格被塗之後，60 秒內別隊不能搶回去
- 走到哪裡，周圍 60 公尺內會開視野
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
5. 開你周圍的視野。
6. 看附近有沒有還沒找到的神廟，夠近的話就發道具。
7. 用 Socket.IO 通知有關的人。
8. 位置有採用、人在校園裡、有開分享的話，把新位置轉給同隊的隊友（`teammate.service.ts`，同一個人最多每秒一次）。

第 1 到第 6 步包在同一個 transaction 裡，中間失敗的話全部不算，第 7、8 步是成功之後才送。

### 很多人同時在動的時候

會動到地圖的請求（走路、放技能、用道具）都用 `territory.service.ts` 的 `withMapChanges` 包起來：

- 一開始先鎖住自己這個玩家。同一個人連按兩次技能，第二次會等第一次做完，然後拿到 `COOLDOWN`，不會扣兩次墨水或領兩次東西。
- 格子照 id 排序鎖，視野等到最後再一次寫進去。大家上鎖的順序都一樣，兩個人才不會互相等對方、卡死。
- 鎖用的是 `FOR NO KEY UPDATE` 不是 `FOR UPDATE`，因為寫視野、佔領紀錄的時候資料庫會檢查格子存不存在（外鍵），`FOR UPDATE` 會擋到這個檢查，同隊的人在附近同時動作就會卡死。這個真的有被 `scripts/stress.ts` 抓到過。
- 一局結束的時候不能有人同時在塗色，不然可能清到一半又被塗上去。所以另外有一把「回合鎖」（PostgreSQL 的 advisory lock，在 `round.service.ts`）：平常每個動作拿共用的，大家可以同時拿；結算的時候拿獨佔的，會等正在做的動作做完，結算完之前新的動作要先等一下（通常不到一秒）。

改到上鎖或寫入順序的話，記得再跑一次 `scripts/stress.ts`。

## API

除了 `/auth/` 開頭的（登入、免密碼進場）跟 `/map/grid`、`/map/boundary`、`/map/score`、`/map/leaderboard`、`/map/buildings`、`/map/canvas`、`/map/boss-candidates`、`/items`、`/rounds`（含回放）、`/avatars`、`/achievements`、`/missions`、`/qr.svg`、`/manifest.webmanifest`，其他都要在 header 帶 `Authorization: Bearer <JWT>`。送進來的格式都寫在 `src/schemas.ts`。

| Method | 路徑 | 做什麼 |
|---|---|---|
| `GET` | `/auth/name` | 名字畫面的預設名字 `{ nickname }`（像「匿名的浣熊」），現在沒人用的。再叫一次就換一個 |
| `POST` | `/auth/guest` | 進場 `{ nickname?, teamId?, password? }`。沒給名字就用後端取的；隊伍沒給或給 `"random"` 就分到人最少的那隊；密碼可填可不填（至少 4 個字，空字串當沒填）。開新角色回 `201 { token, player, created }`；有填密碼、而且是登回自己設過密碼的角色回 `200`。名字被用過了回 `409 NICKNAME_TAKEN`，密碼錯 `401 WRONG_PASSWORD` |
| `POST` | `/auth/login` | `{ nickname, password, teamId? }`。暱稱沒用過就直接註冊（這時要帶 `teamId`，可以給 `"random"`），回傳 `{ token, player, created }`。同一個帳號 5 分鐘內密碼錯 5 次會先擋住（`TOO_MANY_ATTEMPTS`）。名字是還沒設密碼的人在用的話回 `409 NICKNAME_TAKEN` |
| `GET` | `/map/grid` | 地圖大小、有哪些隊伍、地圖資料的出處（`attribution`），登入前就能拿 |
| `GET` | `/map/boundary` | 校園邊界（GeoJSON），前端拿來畫地圖外框 |
| `GET` | `/map/score` | 每隊佔了幾格，還有遊戲範圍總共幾格（`totalCells`），記分板用 |
| `GET` | `/map/leaderboard` | 排行榜前 10 名：誰塗的格子現在還在最多（被別隊搶走就不算），一樣多比這局總共塗過幾次 |
| `GET` | `/items` | 所有道具的清單，交易時選「想要什麼」用 |
| `GET` | `/rounds` | 現在這局（`current`：第幾局、`endsAt` 幾點結束、`bosses` 這局的大魔王）、最近 5 局的結果（`history`），還有伺服器現在的時間（`now`，前端拿來校正倒數） |
| `GET` | `/rounds/:id/replay` | 第幾局的縮時回放：`{ roundId, startedAt, endedAt, result, bosses, durationMs, teams, buildings, modes, splatters, hits, thinned }`，格式看 `src/domain/replay.ts`。結束的局會叫瀏覽器記 5 分鐘；還在玩的那局也可以拿（播到現在）。沒有那一局回 404 |
| `GET` | `/achievements` | 所有成就 `{ achievements: [{ id, emoji, name, description }] }` |
| `GET` | `/missions` | 這一局的任務 `{ roundId, missions: [{ id, text, target, rewardInk, completedBy }] }`，`completedBy` 是幾個人完成了 |
| `GET` | `/map/cells` | 遊戲範圍裡的所有格子。你們隊還看不到的格子 `visible: false`，不會給是誰的 |
| `GET` | `/map/landmarks` | 地標列表；神廟只會給你已經找到的 |
| `GET` | `/avatars` | 可以選的角色 `{ avatars: [{ id, name, emoji }] }`，不用登入 |
| `GET` | `/qr.svg?text=網址` | 把網址變成 QR code 的圖（SVG），大螢幕用。只收英文網址，最多 300 個字 |
| `GET` | `/manifest.webmanifest` | 加到手機主畫面的說明書（名字、圖示、從主畫面打開哪一頁），有 `public/play/` 的話打開就是 3D 版 |
| `PATCH` | `/players/me` | 改自己的設定 `{ avatar?, sharePosition?, tutorialHidden? }`，只給要改的就好，回傳跟 `GET /players/me` 一樣 |
| `GET` | `/players/team/pings` | 自己這隊現在還在的標記，還有可以選的種類 `{ pings, kinds, lifeSec, cooldownSec }`，格式看上面「隊伍標記」那節 |
| `POST` | `/players/team/pings` | 標一個地方給隊友看 `{ lat, lng, kind, buildingId? }`，Socket.IO 斷線的時候用，回傳跟 `ping:send` 一樣 |
| `DELETE` | `/players/team/pings/mine` | 收回自己的標記，回 `{ removed }`（本來就沒有的話是 `false`） |
| `GET` | `/players/team` | 現在線上的隊友在哪 `{ teammates: [{ playerId, nickname, teamId, avatar, lat, lng, at }], freshSec }`，只有同隊、有分享、在校園裡的，不包含自己 |
| `GET` | `/players/me` | 自己的資料（隊伍、墨水、有沒有設密碼 `hasPassword`、角色 `avatar`、有沒有分享位置 `sharePosition`）。墨水會自己回復，`inkRegen` 是回復的規則，前端可以定時拿一次。通行證不能用了（例如資料庫清空過）回 `401` |
| `GET` | `/players/me/progress` | 自己的成就（全部列出來，沒解鎖的 `unlockedAt` 是 `null`）、這局任務的進度（`progress`、`completedAt`）、新手教學（`tutorial`，格式看上面「新手教學」那節） |
| `POST` | `/players/me/password` | 設密碼（綁定帳號）`{ password, oldPassword? }`。還沒設過的直接設；已經有密碼的是改密碼，要帶 `oldPassword`，沒帶回 `OLD_PASSWORD_REQUIRED`，錯的回 `WRONG_PASSWORD` |
| `POST` | `/players/me/location` | 回報位置 `{ lat, lng, accuracy }`，Socket.IO 斷線的時候用 |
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
| `POST` | `/admin/round/end` | 主持人結束這一局，header 要帶 `X-Admin-Key`。可以帶 `{ roundId }` 指定結束第幾局，按兩次也只會結束那一局；帶 `{ nextBosses: [建築 id] }` 指定下一局的大魔王（`[]` 就是不要）。回傳 `{ round, next }` |
| `GET` | `/map/buildings` | 3D 畫布：全校建築的 GeoJSON（`src/data/ntu-buildings.json`），不用登入，會叫瀏覽器記一小時 |
| `GET` | `/map/canvas` | 3D 畫布：這一局有漆的建築、最新的 600 個水花、各隊分數、這局的大魔王（`bosses`）、前端要用的規則（`rules`），不用登入 |
| `GET` | `/map/boss-candidates` | 能當大魔王的建築 `{ perRound, candidates: [{ buildingId, name, lat, lng }] }`，照筆畫排。2D 頁主持人挑下一局大魔王的選單用，不用登入 |
| `POST` | `/paint/shoot` | 3D 畫布噴一發 `{ lat, lng, mode, buildingId? }`，Socket.IO 斷線的時候用，回傳跟 `paint:shoot` 一樣 |

`/map/cells` 有 659 格，`/map/boundary` 也有 13 KB，進遊戲拿一次就好，之後靠 Socket.IO 的通知更新（一局結束的時候再拿一次）。

出錯的時候會回 `{ error: { code, message, details? } }`，常見的 `code`：

- 400：`BAD_REQUEST`（格式不對，`details` 裡會寫哪個欄位）、`TEAM_REQUIRED`、`TEAM_NOT_FOUND`、`OLD_PASSWORD_REQUIRED`、`TOO_CLOSE`、`BAD_DIRECTION`、`UNKNOWN_BUILDING`（沒有這棟建築，噴漆或指定大魔王的時候）、`NOT_ON_BUILDING`（點的地方離那棟太遠）
- 401：`UNAUTHORIZED`、`WRONG_PASSWORD`、`NOT_ADMIN`（主持人密碼不對）
- 404：`NOT_FOUND`
- 409：`COOLDOWN`（`details.readyAt` 是什麼時候可以再用）、`NOT_ENOUGH_INK`、`LOCATION_STALE`、`OUTSIDE_CAMPUS`、`TOO_FAR`、`INK_FULL`、`NOT_ENOUGH_ITEMS`、`NICKNAME_TAKEN`、`TRADE_CLOSED`、`ROUND_CLOSED`（那局已經結束了）
- 429：`TOO_MANY_ATTEMPTS`（密碼錯太多次，`details.retryAt` 是幾點可以再試）
- 500：`INTERNAL`，這個就是後端有 bug，跟我說

### Socket.IO

連線的時候帶 token：`io(後端網址, { auth: { token } })`。token 不對會連不上（`connect_error` 的訊息是 `UNAUTHORIZED`）。

大螢幕那種只看不玩的，連的時候改帶 `{ spectator: true }`，不用登入，只收得到送給「所有人」的事件（`canvas:painted`、`round:ended`、`achievement:unlocked`、`mission:completed`），也不能送事件。

前端送事件的時候可以帶 callback，會收到 `{ ok: true, data }` 或 `{ ok: false, error: { code, message } }`，`data` 跟 API 回傳的一樣。

| 誰送給誰 | 事件 | 內容 |
|---|---|---|
| 前端 → 後端 | `location:update` | `{ lat, lng, accuracy }` |
| 前端 → 後端 | `ability:cast` | `{ ability, direction: { x, z }, distance }` |
| 後端 → 同一隊 | `cells:updated` | `{ cells: [{ id, ownerTeamId, shieldUntil }] }`，只會有你們隊看得到的格子 |
| 後端 → 同一隊 | `cells:revealed` | 格式一樣，是剛開視野的格子 |
| 後端 → 看得到的隊伍 | `ability:cast` | `{ castId, playerId, teamId, ability, origin, direction, distance, cellIds }`，拿來播特效 |
| 後端 → 找到的人 | `shrine:found` | `{ landmarkId, name, itemCode }` |
| 後端 → 被邀請的人 | `trade:incoming` | `{ tradeId, fromId, offer }` |
| 後端 → 交易的兩個人 | `trade:updated` | `{ tradeId, status }` |
| 後端 → 所有人 | `round:ended` | `{ round, next }`。`round.result` 是結算：`{ teams: [{ id, name, color, cells, capturedBuildings, splatters, points }], winnerTeamId, decidedBy, mvp: [{ nickname, teamId, cells }], canvasMvp: [{ playerId, nickname, teamId, points, splatters }], bosses }`，`next` 是新的那一局（`next.bosses` 是新的大魔王）。收到之後格子、地標、背包、墨水、交易、3D 畫布都要重新拿一次 |
| 前端 → 後端 | `paint:shoot` | 3D 畫布噴一發 `{ lat, lng, mode: "SINGLE" \| "BOMB" \| "TRAIL", buildingId? }`，回 `{ ink, cooldownUntil, splatter, updatedBuildings, blockedBuildings, score, achievements, missions, tutorial, bonusInk }`（後面四個是這發解鎖的成就、完成的任務、做到的新手教學步驟、任務獎勵補了多少墨水） |
| 後端 → 所有人 | `canvas:painted` | 有人噴了一發：`{ roundId, playerId, nickname, avatar, teamId, splatter, updatedBuildings, score }`。被擋下來的建築只回給噴的人，不廣播 |
| 後端 → 同一隊 | `teammate:moved` | 隊友移動了：`{ playerId, nickname, teamId, avatar, lat, lng, at }`。自己的也會收到，跳過就好 |
| 後端 → 同一隊 | `teammate:hidden` | 隊友關掉分享位置了：`{ playerId }`，把他從地圖上拿掉 |
| 前端 → 後端 | `ping:send` | 隊伍標記 `{ lat, lng, kind: "here" \| "attack" \| "defend" \| "danger", buildingId? }`，回覆就是那個標記 |
| 前端 → 後端 | `ping:clear` | 收回自己的標記，回 `{ removed }` |
| 後端 → 同一隊 | `ping:placed` | 有人標了：`{ id, playerId, nickname, avatar, teamId, kind, emoji, label, lat, lng, building, at, expiresAt }`。自己標的也會收到 |
| 後端 → 同一隊 | `ping:removed` | 有人收回標記：`{ id, playerId }`。時間到不會送這個，前端照 `expiresAt` 自己拿掉 |
| 後端 → 所有人 | `achievement:unlocked` | 有人解鎖成就：`{ playerId, nickname, teamId, avatar, achievement: { id, emoji, name, description }, unlockedAt }` |
| 後端 → 自己 | `tutorial:updated` | 新手教學做到一步：`{ steps: [{ id, emoji, title, text }], done, total, finished }`，`steps` 是剛做到的，`finished` 是全部做完了 |
| 後端 → 所有人 | `mission:completed` | 有人完成這局的任務：`{ roundId, playerId, nickname, teamId, avatar, mission: { id, text, target, rewardInk } }` |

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

- `npm test`：單元測試（格子換算、校園邊界、技能打到哪幾格、佔領規則、道具、墨水回復、一局誰贏、通道網址、擋亂試密碼、3D 畫布的規則跟分數、多邊形計算、預設名字跟角色、隨機分派、隊友位置的少送一點、QR code、成就的門檻、每局抽任務、回放怎麼壓小、隊伍標記的冷卻跟過期、找最近的建築、加到主畫面的說明書跟圖示檔、新手教學什麼時候算做到、大魔王誰能當跟怎麼挑），也會檢查每個地標都在遊戲範圍裡、每棟建築都在校界裡。不用資料庫，一秒內跑完。
- `npm run test:e2e`：真的去叫 API 跟 Socket.IO。`scripts/smoke.ts` 用三個玩家把登入、擋亂試密碼、走路塗色、高塔視野、技能、戰爭迷霧、記分板、排行榜、神廟、道具、交易、補給、墨水回復、校園邊界、一局結束、3D 畫布全部走一遍，最後再測免密碼進場、角色、隊友位置（只給同隊、校外不給、關掉就不見、每秒最多一次）、大螢幕的觀戰連線跟 QR code、成就跟本局任務（解鎖一次就好、完成任務補墨水不超過上限、大螢幕收得到、三座神廟都找到）、縮時回放（播完每棟建築都跟結算前一樣）、隊伍標記（只給同隊、大螢幕收不到、標太快會擋、一個人只有一個、一局結束清掉）、加到主畫面要用的檔案、新手教學（一步一步做到畢業、只通知自己、大螢幕只收到一次畢業、收起來再打開）、本局大魔王（照設定挑幾隻、主持人指定、15 層才塗滿、加 50 分、打倒的人拿成就、結算跟回放都有、下一局不會重複、主持人的選單）、進場的時候填密碼（新名字註冊、自己的名字登回去、密碼錯、撞名、空字串當沒填）、3D 頁要用的檔案都拿得到、打開網址會轉去 3D 版（276 個檢查，裡面有一段會等 10 秒看墨水有沒有回）。3D 畫布那段就是規格書第 9 節的聯合驗收：兩個同隊的人輪流打總圖、一層一層塗滿到 5 樓，一個人連打第 2 發會被擋但地上照樣留水花，重新拿畫布戰況還在。`scripts/stress.ts` 讓幾個人同時丟幾十個請求（包含 3D 畫布對同一棟噴、丟水彈），確認不會卡死、建築的層數不會亂掉。

smoke 需要全新的資料，所以跑 `test:e2e` 之前要先準備一個乾淨的後端，兩種都可以：

- 用一鍵 demo：`npm run demo -- --reset --no-open`（會清掉 demo 的資料）
- 用自己的資料庫：`npm run db:reset`（會清空資料庫），再 `npm run dev`

然後另開一個終端機跑 `npm run test:e2e`。後端不是開在 3000 的話：`BASE=http://localhost:xxxx npm run test:e2e`。smoke 會自己去找主持人密碼（`ADMIN_KEY` 環境變數、`.env`、demo 的 `.data/admin-key`，都沒有就試 `dev-admin`）。`stress.ts` 不用清資料庫，可以一直重跑。

- **3D 頁的瀏覽器測試**（`test/ui/`）：用電腦上的 Chrome 假裝是手機，真的去點 3D 頁。`play3d.cjs` 從進場玩到一局結束（40 項），`features4.cjs` 測射程圈、拋物線、建築透視、朝前（20 項）。要先在 `test/ui` 裡 `npm install` 一次，怎麼跑寫在 [test/ui/README.md](test/ui/README.md)。一樣要在乾淨的 demo 上跑，不要拿去測正式網址。

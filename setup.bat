@echo off
chcp 65001 >nul
rem NTU Splatoon 一鍵安裝＋開 demo（Windows：對這個檔案點兩下就好）
rem
rem 點兩下之後會問你要怎麼開：
rem   1 一般 demo：這台電腦，還有同一個 Wi-Fi 的人可以玩（直接按 Enter 就是這個）
rem   2 手機版：多一個 https 網址跟 QR code，同學用手機 4G 也連得到、GPS 也能用
rem   3 清掉 demo 的資料，從頭開始（會再問一次，確定才清）
rem 會用終端機的話也可以直接帶參數，就不會問：setup.bat --online、setup.bat --reset
rem
rem 它做的事：檢查有沒有解壓縮、有沒有裝 Node.js（22 版以上）→ 第一次或套件有變才 npm install → npm run demo 開 demo
rem 小提醒（給改這個檔案的人）：if 後面括號裡的 echo 不能有半形的括號，不然 Windows 會看錯，所以這裡都用全形的
cd /d "%~dp0"

rem 直接在 zip 裡面點的話，旁邊的檔案都不在
if not exist package.json (
  echo 找不到專案的其他檔案。要先把 zip 解壓縮（對 zip 按右鍵 → 全部解壓縮），再點解壓縮出來的資料夾裡的 setup.bat
  pause
  exit /b 1
)

where node >nul 2>nul
if errorlevel 1 (
  echo 這台電腦還沒裝 Node.js。幫你打開下載頁面，裝好（22 版以上）之後再點一次這個檔案。
  start "" "https://nodejs.org/zh-tw/download"
  pause
  exit /b 1
)

for /f %%v in ('node -p "parseInt(process.versions.node)"') do set NODE_MAJOR=%%v
if %NODE_MAJOR% LSS 22 (
  echo Node.js 版本太舊，要 22 版以上。幫你打開下載頁面，裝好之後再點一次這個檔案。
  start "" "https://nodejs.org/zh-tw/download"
  pause
  exit /b 1
)

rem 套件：跟上次裝好的時候比，套件清單（package-lock.json）跟資料表（schema.prisma）都沒變就不用再裝
rem 這樣第二次之後開得比較快，沒網路也開得起來
if not exist node_modules\.ntu-installed-lock goto install
fc /b package-lock.json node_modules\.ntu-installed-lock >nul 2>nul
if errorlevel 1 goto install
fc /b prisma\schema.prisma node_modules\.ntu-installed-schema >nul 2>nul
if errorlevel 1 goto install
echo ▶ 套件已經裝好了，直接開
goto choose

:install
echo ▶ 安裝套件（第一次比較久，大概 1～3 分鐘）
call npm install --no-audit --no-fund
if errorlevel 1 (
  echo.
  echo 套件裝失敗了，先確定有連上網路再點一次。還是不行的話，把上面的訊息截圖給負責後端的人看
  pause
  exit /b 1
)
rem 記下這次裝的是哪一版，下次比對用
copy /y package-lock.json node_modules\.ntu-installed-lock >nul
copy /y prisma\schema.prisma node_modules\.ntu-installed-schema >nul

:choose
rem 有帶參數就照參數開，沒帶（就是點兩下開的）就問要怎麼開，問的部分在 scripts\demo.ts 的 askMode
set "DEMO_ARGS=%*"
if "%~1"=="" set "DEMO_ARGS=--menu"
call npm run demo -- %DEMO_ARGS%
pause

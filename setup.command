#!/bin/bash
# NTU Splatoon 一鍵安裝＋開 demo（Mac：在 Finder 裡對這個檔案點兩下就好）
#
# 點兩下之後會問你要怎麼開：
#   1 一般 demo：這台電腦，還有同一個 Wi-Fi 的人可以玩（直接按 Enter 就是這個）
#   2 手機版：多一個 https 網址跟 QR code，同學用手機 4G 也連得到、GPS 也能用
#   3 清掉 demo 的資料，從頭開始（會再問一次，確定才清）
# 會用終端機的話也可以直接帶參數，就不會問：./setup.command --online、./setup.command --reset
#
# 它做的事：檢查有沒有解壓縮、有沒有裝 Node.js（22 版以上）→ 第一次或套件有變才 npm install → npm run demo 開 demo
cd "$(dirname "$0")" || exit 1

# 最後停一下，不然視窗一下就關掉，看不到錯誤訊息
pause() {
  echo
  read -n 1 -s -r -p "按任意鍵關掉這個視窗…"
  echo
}

# 直接在 zip 裡面點的話，旁邊的檔案都不在
if [ ! -f package.json ]; then
  echo "找不到專案的其他檔案。要先把 zip 解壓縮，再點解壓縮出來的資料夾裡的 setup.command"
  pause
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "這台電腦還沒裝 Node.js。幫你打開下載頁面，裝好（22 版以上）之後再點一次這個檔案。"
  open "https://nodejs.org/zh-tw/download"
  pause
  exit 1
fi

major=$(node -p "parseInt(process.versions.node)")
if [ "$major" -lt 22 ]; then
  echo "Node.js 版本太舊（現在是 $(node -v)），要 22 版以上。幫你打開下載頁面，裝好之後再點一次這個檔案。"
  open "https://nodejs.org/zh-tw/download"
  pause
  exit 1
fi

# 套件：跟上次裝好的時候比，套件清單（package-lock.json）跟資料表（schema.prisma）都沒變就不用再裝
# 這樣第二次之後開得比較快，沒網路也開得起來
if [ -d node_modules ] &&
  cmp -s package-lock.json node_modules/.ntu-installed-lock &&
  cmp -s prisma/schema.prisma node_modules/.ntu-installed-schema; then
  echo "▶ 套件已經裝好了，直接開"
else
  echo "▶ 安裝套件（第一次比較久，大概 1～3 分鐘）"
  if ! npm install --no-audit --no-fund; then
    echo
    echo "套件裝失敗了，先確定有連上網路再點一次。還是不行的話，把上面的訊息截圖給負責後端的人看"
    pause
    exit 1
  fi
  # 記下這次裝的是哪一版，下次比對用
  cp package-lock.json node_modules/.ntu-installed-lock
  cp prisma/schema.prisma node_modules/.ntu-installed-schema
fi

# 沒帶參數（就是點兩下開的）就問要怎麼開，問的部分在 scripts/demo.ts 的 askMode
if [ $# -eq 0 ]; then
  npm run demo -- --menu
else
  npm run demo -- "$@"
fi
pause

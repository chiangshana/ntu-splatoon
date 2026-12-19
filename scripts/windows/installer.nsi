; NTU Splatoon 的 Windows 安裝檔
; 不用直接改這個檔案，跑 npm run build:win 就會用它做出 release/NTU-Splatoon-Setup.exe（見 scripts/build-windows.ts）
;
; 裝了什麼：Windows 版的 Node.js（只有 node.exe）＋整個遊戲（Windows 版的套件都先裝好了），所以同學不用自己裝 Node.js
; 裝在哪裡：使用者自己的資料夾（%LOCALAPPDATA%\Programs\NTU Splatoon），不用管理員權限
; 裝好之後：桌面跟開始選單會有「NTU Splatoon」，點兩下就會問要怎麼開（跟 setup.command 一樣的選單）
;
; 這是 NSIS 的寫法，分號開頭的是註解。下面 ${...} 的值是 build-windows.ts 傳進來的：
;   VERSION（版本）、OUT_FILE（做出來的 exe）、APP_DIR（遊戲）、NODE_DIR（node.exe）、ICON_FILE（圖示）

Unicode true
ManifestDPIAware true
!include "MUI2.nsh"
!include "FileFunc.nsh"

!define APP_NAME "NTU Splatoon"
!define REG_KEY "Software\NTU Splatoon"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\NTU Splatoon"
; 捷徑要帶的參數：用 tsx 跑 demo，先問要怎麼開，出錯的時候停住讓人看得到錯誤
!define LAUNCH_ARGS "--import tsx scripts\demo.ts --menu --pause-on-error"

Name "${APP_NAME}"
OutFile "${OUT_FILE}"
InstallDir "$LOCALAPPDATA\Programs\NTU Splatoon"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
BrandingText "${APP_NAME} ${VERSION}"

; ---- 安裝畫面 ----
!define MUI_ICON "${ICON_FILE}"
!define MUI_UNICON "${ICON_FILE}"
!define MUI_ABORTWARNING

!define MUI_WELCOMEPAGE_TITLE "安裝 NTU Splatoon"
!define MUI_WELCOMEPAGE_TEXT "台大校園塗地遊戲的 demo。$\r$\n$\r$\n裝好之後桌面會有一個「NTU Splatoon」，點兩下就能開，不用另外裝 Node.js，也不用打指令。$\r$\n$\r$\n如果之前裝過、而且 NTU Splatoon 現在正開著，先把那個黑色的視窗關掉再按下一步。舊的遊戲資料會留著。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES

!define MUI_FINISHPAGE_TITLE "裝好了"
!define MUI_FINISHPAGE_TEXT "桌面上的「NTU Splatoon」點兩下就能開。$\r$\n$\r$\n第一次開的時候 Windows 可能會問要不要讓 node 連網路，選「允許」，同一個 Wi-Fi 的同學才連得進來。$\r$\n$\r$\n開始選單裡還有「進度與功能說明」跟「解除安裝」。"
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "現在就開 NTU Splatoon"
!define MUI_FINISHPAGE_RUN_FUNCTION StartGame
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "TradChinese"

; exe 的「內容」分頁會看到的資訊
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=${LANG_TRADCHINESE} "ProductName" "${APP_NAME}"
VIAddVersionKey /LANG=${LANG_TRADCHINESE} "FileDescription" "${APP_NAME} 安裝程式"
VIAddVersionKey /LANG=${LANG_TRADCHINESE} "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=${LANG_TRADCHINESE} "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=${LANG_TRADCHINESE} "LegalCopyright" "NTU Splatoon"

; 最後一頁勾「現在就開」的話，就跟點桌面捷徑一樣
Function StartGame
  ExecShell "" "$SMPROGRAMS\NTU Splatoon\NTU Splatoon.lnk"
FunctionEnd

; ---- 安裝 ----
Section "NTU Splatoon"
  SetShellVarContext current

  ; 裝新版的時候先把舊版的程式清掉（不然刪掉的檔案會一直留著），demo 的資料（app\.data）不動
  RMDir /r "$INSTDIR\node"
  RMDir /r "$INSTDIR\app\node_modules"
  RMDir /r "$INSTDIR\app\src"
  RMDir /r "$INSTDIR\app\scripts"
  RMDir /r "$INSTDIR\app\public"
  RMDir /r "$INSTDIR\app\prisma"

  SetOutPath "$INSTDIR\node"
  File /r "${NODE_DIR}/*"
  SetOutPath "$INSTDIR\app"
  File /r "${APP_DIR}/*"
  SetOutPath "$INSTDIR"
  File "/oname=icon.ico" "${ICON_FILE}"

  ; 捷徑的「開始位置」要是 app 資料夾，node 才找得到 tsx，所以先 SetOutPath 到那裡
  SetOutPath "$INSTDIR\app"
  CreateShortCut "$DESKTOP\NTU Splatoon.lnk" "$INSTDIR\node\node.exe" "${LAUNCH_ARGS}" "$INSTDIR\icon.ico"
  CreateDirectory "$SMPROGRAMS\NTU Splatoon"
  CreateShortCut "$SMPROGRAMS\NTU Splatoon\NTU Splatoon.lnk" "$INSTDIR\node\node.exe" "${LAUNCH_ARGS}" "$INSTDIR\icon.ico"
  CreateShortCut "$SMPROGRAMS\NTU Splatoon\進度與功能說明.lnk" "$INSTDIR\app\NTU-Splatoon-guide.pdf"
  CreateShortCut "$SMPROGRAMS\NTU Splatoon\解除安裝 NTU Splatoon.lnk" "$INSTDIR\uninstall.exe"

  ; 「設定 → 應用程式」裡面看得到、可以從那邊解除安裝
  WriteUninstaller "$INSTDIR\uninstall.exe"
  WriteRegStr HKCU "${REG_KEY}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "EstimatedSize" $0
SectionEnd

; ---- 解除安裝 ----
; 只刪自己裝的東西，不用 RMDir /r 整個資料夾，免得刪到別的檔案
; 遊戲資料（app\.data）會一起刪掉
Section "Uninstall"
  SetShellVarContext current
  Delete "$DESKTOP\NTU Splatoon.lnk"
  RMDir /r "$SMPROGRAMS\NTU Splatoon"
  RMDir /r "$INSTDIR\node"
  RMDir /r "$INSTDIR\app"
  Delete "$INSTDIR\icon.ico"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
  DeleteRegKey HKCU "${REG_KEY}"
SectionEnd

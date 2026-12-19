/**
 * 把 docs/guide.html（進度與功能說明）印成專案資料夾裡的 NTU-Splatoon-guide.pdf：npm run guide
 *
 * 用的是電腦上的 Chrome（沒有的話用 Edge）內建的「列印成 PDF」，不用另外裝套件
 * 要改說明的內容就改 docs/guide.html（用瀏覽器打開就能看），改完再跑一次這個
 * 紙張大小、頁碼寫在 guide.html 最上面的 @page；圖片放在 docs/img/
 * Chrome 不在平常的位置的話：CHROME="瀏覽器的路徑" npm run guide
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = join(__dirname, "..");
const HTML = join(ROOT, "docs", "guide.html");
const PDF = join(ROOT, "NTU-Splatoon-guide.pdf");

// Mac、Windows、Linux 上 Chrome 跟 Edge 常見的位置
const BROWSERS = [
  process.env.CHROME,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
];

const browser = BROWSERS.find((p): p is string => !!p && existsSync(p));
if (!browser) {
  console.error("找不到 Chrome 或 Edge。裝一個再跑，或是用 CHROME=\"瀏覽器的路徑\" npm run guide 指定");
  process.exit(1);
}
if (!existsSync(HTML)) {
  console.error(`找不到 ${HTML}`);
  process.exit(1);
}

// 先刪掉舊的，才知道這次真的有印出來
rmSync(PDF, { force: true });
// 用一個暫時的使用者資料夾，才不會跟平常開著的 Chrome 搶
const profile = mkdtempSync(join(tmpdir(), "ntu-guide-"));
const result = spawnSync(
  browser,
  [
    "--headless",
    "--disable-gpu",
    "--no-first-run",
    "--no-pdf-header-footer", // 不要瀏覽器自己的頁首頁尾（日期、網址），頁碼用 guide.html 自己的
    `--user-data-dir=${profile}`,
    `--print-to-pdf=${PDF}`,
    pathToFileURL(HTML).href,
  ],
  { stdio: ["ignore", "ignore", "pipe"], timeout: 120_000 },
);
rmSync(profile, { recursive: true, force: true });

if (!existsSync(PDF)) {
  console.error("沒有印出來。瀏覽器最後說的話：");
  console.error(result.stderr?.toString().trim().split("\n").slice(-10).join("\n") || result.error?.message || "（什麼都沒說）");
  process.exit(1);
}
const mb = (statSync(PDF).size / 1024 / 1024).toFixed(1);
console.log(`做好了：${PDF}（${mb} MB）`);
console.log("記得用 PDF 閱讀器翻一下有沒有怪怪的（表格被切開、圖片太大）；要打包給同學的話，再跑 npm run share、npm run build:win");

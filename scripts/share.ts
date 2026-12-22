/**
 * 把整個專案打包成一個 zip 傳給同學：npm run share → 會產生 release/ntu-splatoon-demo.zip
 *
 * 不會包進去的：node_modules（套件，同學點 setup 會自己裝）、.data（demo 的資料）、.env（密碼那些）
 * 所以 zip 很小，只有幾百 KB
 * 用的是 Mac 內建的 zip 指令，所以要在 Mac 上跑
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";

const ROOT = join(__dirname, "..");
const FOLDER = basename(ROOT);
const OUTPUT = join(ROOT, "release", "ntu-splatoon-demo.zip");
// 不要打包的東西
const EXCLUDE = ["node_modules/*", ".data/*", "dist/*", "build/*", "release/*", ".env", ".git/*", "*.DS_Store", "test/ui/node_modules/*", "test/ui/shots/*"];

mkdirSync(dirname(OUTPUT), { recursive: true });
rmSync(OUTPUT, { force: true });

// 從上一層打包，解壓縮出來會是一整個資料夾，不會散得到處都是
const result = spawnSync("zip", ["-r", "-q", OUTPUT, FOLDER, "-x", ...EXCLUDE.map((p) => `${FOLDER}/${p}`)], {
  cwd: dirname(ROOT),
  stdio: "inherit",
});
if (result.error || result.status !== 0) {
  console.error("打包失敗了（這台電腦有 zip 指令嗎？）");
  process.exit(1);
}

const mb = (statSync(OUTPUT).size / 1024 / 1024).toFixed(1);
console.log(`打包好了：${OUTPUT}（${mb} MB）`);
console.log("傳給用 Mac 的同學：解壓縮 → 點 setup.command。用 Windows 的同學直接給安裝檔比較簡單（npm run build:win 做出 release/NTU-Splatoon-Setup.exe）");

/**
 * 做 Windows 的安裝檔：npm run build:win → release/NTU-Splatoon-Setup.exe
 *
 * 同學拿到這個 exe，點兩下一路按下一步，桌面就會有「NTU Splatoon」，點兩下就能玩
 * 不用自己裝 Node.js，也不用打指令（安裝檔裡已經包好 Windows 版的 Node.js 跟所有套件）
 *
 * 要在 Mac 上跑，而且要先裝 NSIS（做安裝檔的工具）：brew install makensis
 * 第一次會下載 Windows 版的 Node.js（大概 30 MB），之後就用 build/cache 裡的
 *
 * 會依序做：
 * 1. 把專案複製到 build/win/app（不包 node_modules、.data、release、setup 那些）
 * 2. 只裝跑 demo 需要的套件，而且是 Windows 版的（npm install --os=win32 --cpu=x64）
 * 3. 下載 Prisma 在 Windows 上要用的檔案，產生 Prisma Client
 * 4. 從 nodejs.org 下載 Windows 版的 Node.js，對過官方的 SHA256 才用，只拿 node.exe
 * 5. 檢查該有的檔案都在，再用 NSIS 照 scripts/windows/installer.nsi 包成安裝檔
 *
 * npm run build:win -- --check-on-this-mac
 *   用一樣的方法裝一份「這台 Mac 用的」到 build/check/app，可以直接在 Mac 上試跑，
 *   確定套件沒有少（Windows 版沒辦法在 Mac 上跑，只能這樣先檢查）
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "..");
const CHECK = process.argv.includes("--check-on-this-mac");
const OUT_DIR = join(ROOT, "build", CHECK ? "check" : "win");
const APP = join(OUT_DIR, "app");
const NODE_DIR = join(OUT_DIR, "node");
const CACHE = join(ROOT, "build", "cache");
const SETUP_EXE = join(ROOT, "release", "NTU-Splatoon-Setup.exe");
const NODE_VERSION = process.version; // 跟做安裝檔這台電腦的 Node.js 同一個版本

// 要裝哪個平台的套件
const TARGET = CHECK ? { os: process.platform, cpu: process.arch } : { os: "win32", cpu: "x64" };
// 這台 Mac 在 Prisma 裡的名字。產生 Prisma Client 是在 Mac 上做的，所以 Mac 的也要先有，做完再刪掉
const MAC_PRISMA = process.arch === "arm64" ? "darwin-arm64" : "darwin";
const PRISMA_TARGETS = CHECK ? MAC_PRISMA : `windows,${MAC_PRISMA}`;

// demo 會用到、但寫在 devDependencies（開發的時候才裝的那一區）的套件，安裝版要搬到一般的 dependencies
const RUNTIME_FROM_DEV = ["embedded-postgres", "prisma", "tsx", "qrcode-terminal"];
// 不用放進安裝檔的
const EXCLUDE = ["node_modules", ".data", "release", "build", "dist", ".env", ".DS_Store", ".git", "setup.command", "setup.bat", "test"];

const step = (text: string) => console.log(`\n▶ ${text}`);

function run(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}): void {
  const r = spawnSync(command, args, { cwd, stdio: "inherit", env: { ...process.env, ...env } });
  if (r.error || r.status !== 0) throw new Error(`「${command} ${args.join(" ")}」失敗了，看一下上面的訊息`);
}

// Prisma 給 Mac 用的檔案（libquery_engine-darwin-arm64.dylib.node、schema-engine-darwin-arm64 這種）
// 只認 Prisma 的檔名，不能看到 darwin 就刪：資料庫的時區資料裡有一個叫 Australia/Darwin 的檔案
const isMacPrismaEngine = (name: string) => /^(lib)?(query_engine|schema-engine)-darwin/.test(name);

// 把資料夾裡（包含子資料夾）檔名符合的檔案都找出來
function findFiles(dir: string, match: (name: string) => boolean): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...findFiles(path, match));
    else if (match(entry.name)) found.push(path);
  }
  return found;
}

function sha256(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

async function download(url: string, file: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`下載失敗（${res.status}）：${url}`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

// 1. 複製專案
function copyProject(): void {
  step(`把專案複製到 ${APP}`);
  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(APP, { recursive: true });
  run("rsync", ["-a", ...EXCLUDE.map((e) => `--exclude=${e}`), `${ROOT}/`, `${APP}/`], ROOT);

  // demo 要用的套件搬到 dependencies，開發用的都不裝
  const pkgFile = join(APP, "package.json");
  const pkg = JSON.parse(readFileSync(pkgFile, "utf8"));
  for (const name of RUNTIME_FROM_DEV) pkg.dependencies[name] = pkg.devDependencies[name];
  delete pkg.devDependencies;
  writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + "\n");

  // Prisma Client 要多產生一份 Windows 用的
  if (!CHECK) {
    const schemaFile = join(APP, "prisma", "schema.prisma");
    const schema = readFileSync(schemaFile, "utf8");
    const patched = schema.replace('provider = "prisma-client-js"\n}', 'provider = "prisma-client-js"\n  binaryTargets = ["native", "windows"]\n}');
    if (patched === schema) throw new Error("schema.prisma 的 generator 寫法變了，要改一下 build-windows.ts");
    writeFileSync(schemaFile, patched);
  }
}

// 2、3. 裝套件、準備 Prisma 跟內建資料庫
function installPackages(): void {
  step(`裝 ${TARGET.os}-${TARGET.cpu} 版的套件（只裝跑 demo 要用的）`);
  // --ignore-scripts：套件的安裝腳本會以為要裝給這台 Mac 用，所以先不跑，下面自己做該做的
  run("npm", ["install", "--omit=dev", `--os=${TARGET.os}`, `--cpu=${TARGET.cpu}`, "--ignore-scripts", "--no-audit", "--no-fund"], APP);

  step("下載 Prisma 要用的檔案、產生 Prisma Client");
  const env = { PRISMA_CLI_BINARY_TARGETS: PRISMA_TARGETS, CHECKPOINT_DISABLE: "1" };
  run(process.execPath, ["scripts/postinstall.js"], join(APP, "node_modules/@prisma/engines"), env);
  run(process.execPath, ["node_modules/prisma/build/index.js", "generate"], APP, env);

  // 內建資料庫的安裝腳本（Mac 版要補一些捷徑檔，Windows 版其實什麼都不用做）
  const pgPackage = join(APP, "node_modules/@embedded-postgres", `${TARGET.os === "win32" ? "windows" : TARGET.os}-${TARGET.cpu}`);
  run(process.execPath, ["scripts/hydrate-symlinks.js"], pgPackage);

  // npm 在 Mac 上做的 .bin 捷徑在 Windows 上不能用，demo 也用不到
  rmSync(join(APP, "node_modules/.bin"), { recursive: true, force: true });

  // 3D 版的 MapLibre 只用得到 dist 裡編譯好的 maplibre-gl.js 跟 .css，其他（原始碼、除錯版、.map 檔）快 40 MB，不用包
  const maplibre = join(APP, "node_modules/maplibre-gl");
  if (existsSync(maplibre)) {
    rmSync(join(maplibre, "src"), { recursive: true, force: true });
    const keep = new Set(["maplibre-gl.js", "maplibre-gl.css", "LICENSE.txt", "package.json"]);
    for (const file of readdirSync(join(maplibre, "dist"))) if (!keep.has(file)) rmSync(join(maplibre, "dist", file), { recursive: true, force: true });
  }

  if (!CHECK) {
    // 只留 Windows 用的 Prisma 檔案；Prisma 指令本身那份也放一個 Windows 的
    for (const file of findFiles(join(APP, "node_modules"), isMacPrismaEngine)) rmSync(file);
    copyFileSync(
      join(APP, "node_modules/@prisma/engines/query_engine-windows.dll.node"),
      join(APP, "node_modules/prisma/query_engine-windows.dll.node"),
    );
  }
}

// 4. Windows 版的 Node.js
async function prepareNode(): Promise<void> {
  step(`準備 Windows 版的 Node.js ${NODE_VERSION}`);
  mkdirSync(CACHE, { recursive: true });
  const name = `node-${NODE_VERSION}-win-x64`;
  const zip = join(CACHE, `${name}.zip`);
  const base = `https://nodejs.org/dist/${NODE_VERSION}`;
  const sums = await fetch(`${base}/SHASUMS256.txt`).then((r) => {
    if (!r.ok) throw new Error(`拿不到 Node.js 的 SHASUMS256.txt（${r.status}）`);
    return r.text();
  });
  const expected = sums.split("\n").find((line) => line.endsWith(`  ${name}.zip`))?.split(" ")[0];
  if (!expected) throw new Error(`SHASUMS256.txt 裡面找不到 ${name}.zip`);
  if (!existsSync(zip) || sha256(zip) !== expected) {
    console.log(`下載 ${base}/${name}.zip`);
    await download(`${base}/${name}.zip`, zip);
  }
  if (sha256(zip) !== expected) throw new Error("下載的 Node.js 跟官方的 SHA256 對不起來，不要用，再跑一次看看");
  mkdirSync(NODE_DIR, { recursive: true });
  run("unzip", ["-o", "-q", "-j", zip, `${name}/node.exe`, `${name}/LICENSE`, "-d", NODE_DIR], ROOT);
}

// 5. 檢查、包成安裝檔
function checkFiles(): void {
  step("檢查安裝檔裡該有的檔案");
  const must = [
    join(NODE_DIR, "node.exe"),
    join(APP, "node_modules/@embedded-postgres/windows-x64/native/bin/postgres.exe"),
    join(APP, "node_modules/@embedded-postgres/windows-x64/native/bin/initdb.exe"),
    join(APP, "node_modules/@prisma/engines/schema-engine-windows.exe"),
    join(APP, "node_modules/.prisma/client/query_engine-windows.dll.node"),
    join(APP, "node_modules/@esbuild/win32-x64/esbuild.exe"),
    join(APP, "node_modules/tsx/package.json"),
    join(APP, "scripts/demo.ts"),
    join(APP, "NTU-Splatoon-guide.pdf"),
    join(APP, "public/play/index.html"),
    join(APP, "node_modules/maplibre-gl/dist/maplibre-gl.js"),
    join(APP, "node_modules/maplibre-gl/dist/maplibre-gl.css"),
  ];
  const missing = must.filter((file) => !existsSync(file));
  if (missing.length) throw new Error(`少了這些檔案：\n${missing.join("\n")}`);
  if (readFileSync(join(NODE_DIR, "node.exe")).subarray(0, 2).toString() !== "MZ") throw new Error("node.exe 不是 Windows 的程式");
  const leftovers = findFiles(join(APP, "node_modules"), (name) => isMacPrismaEngine(name) || name.endsWith(".dylib"));
  if (leftovers.length) throw new Error(`還有 Mac 用的檔案沒刪：\n${leftovers.join("\n")}`);
  console.log("都在");
}

function makeInstaller(): void {
  step("用 NSIS 包成安裝檔");
  const version = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version as string;
  mkdirSync(join(ROOT, "release"), { recursive: true });
  rmSync(SETUP_EXE, { force: true });
  const r = spawnSync("makensis", [
    "-INPUTCHARSET", "UTF8",
    "-V2",
    `-DVERSION=${version}`,
    `-DOUT_FILE=${SETUP_EXE}`,
    `-DAPP_DIR=${APP}`,
    `-DNODE_DIR=${NODE_DIR}`,
    `-DICON_FILE=${join(ROOT, "scripts/windows/icon.ico")}`,
    join(ROOT, "scripts/windows/installer.nsi"),
  ], { stdio: "inherit" });
  if (r.error) throw new Error("找不到 makensis，先跑 brew install makensis");
  if (r.status !== 0) throw new Error("NSIS 包安裝檔失敗了，看一下上面的訊息");
  const mb = (statSync(SETUP_EXE).size / 1024 / 1024).toFixed(0);
  console.log(`\n做好了：${SETUP_EXE}（${mb} MB）`);
  console.log("傳給用 Windows 的同學，點兩下安裝，桌面就會有 NTU Splatoon");
}

async function main() {
  if (process.platform !== "darwin") throw new Error("這個要在 Mac 上跑");
  copyProject();
  installPackages();
  if (CHECK) {
    console.log(`\n裝好了：${APP}`);
    console.log(`試跑：cd "${APP}" && node --import tsx scripts/demo.ts --no-open`);
    return;
  }
  await prepareNode();
  checkFiles();
  makeInstaller();
}

main().catch((err) => {
  console.error(`\n✗ ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});

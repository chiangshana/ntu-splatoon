/**
 * 一鍵開 demo（npm run demo，setup.command / setup.bat 最後也是跑這個）
 *
 * 會依序做：開內建的資料庫（不用裝 Docker）→ 建資料表 → 放初始資料 → 開後端 → 打開瀏覽器
 *   npm run demo                # 資料存在 .data/ 資料夾，關掉再開還在
 *   npm run demo -- --reset     # 把 demo 的資料清掉，從頭開始
 *   npm run demo -- --no-open   # 不要自動開瀏覽器
 *   npm run demo:online         # 順便開一條 Cloudflare 的通道，拿到 https 網址，同學用手機 4G 也連得到、GPS 也能用（見 tunnel.ts）
 *   npm run demo -- --menu      # 先問要怎麼開（1 一般、2 手機版、3 清資料），setup 跟 Windows 安裝版點兩下就是這個
 *   --pause-on-error            # 出錯的時候先停住、按 Enter 才關，不然視窗一下就不見了，看不到錯誤（Windows 安裝版用的）
 *
 * 同一個 Wi-Fi 的同學可以用畫面上印出來的網址一起玩
 * 自己開的那個網址後面會多一段 ?admin=…，有它才看得到「結束這一局」的按鈕，不要傳給別人
 * 按 Ctrl+C 會把後端跟資料庫一起關掉
 *
 * 這裡的資料庫跟 .env 裡的 DATABASE_URL 無關，平常開發用的 npm run dev 不會被影響
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
// 這個套件要整包拿進來用（qrcode.generate），單獨把 generate 拿出來的話它會讀不到自己的設定而出錯
import qrcode = require("qrcode-terminal");
import { openTunnel, type Tunnel } from "./tunnel";

const ROOT = join(__dirname, "..");
const DATA_DIR = join(ROOT, ".data");
const PG_DIR = join(DATA_DIR, "postgres");
const DB_PORT = 54329; // 內建資料庫的 port，故意挑一個不常見的，不會跟電腦上本來的 PostgreSQL 撞到
const PORT = Number(process.env.PORT ?? 3000);

// 指令後面帶了哪些參數（--reset、--online…），選單選完也會加進來
const flags = new Set(process.argv.slice(2));

// Windows 的黑色視窗上面會顯示這個名字，不然只會看到一串 node.exe 的路徑
if (process.platform === "win32") process.title = "NTU Splatoon";

const step = (text: string) => console.log(`\n▶ ${text}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 點兩下開的時候先問要怎麼開，不會用終端機的同學才用得到手機版跟清資料
async function askMode(): Promise<void> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  // 一行一行排隊讀，打字比問題還快（或是一次貼兩行）的時候才不會漏掉
  // 沒有人可以回答的時候（輸入直接結束了）就當作空白，也就是選 1
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (question: string) => {
    process.stdout.write(question);
    const next = await lines.next();
    return next.done ? "" : next.value;
  };
  try {
    console.log("\n要怎麼開？");
    console.log("  1  一般 demo：這台電腦，還有同一個 Wi-Fi 的人可以玩（直接按 Enter 就是這個）");
    console.log("  2  手機版：多一個 https 網址跟 QR code，同學用手機 4G 也連得到、GPS 也能用");
    console.log("  3  清掉 demo 的資料，從頭開始");
    const choice = (await ask("輸入 1、2 或 3，再按 Enter：")).trim();
    if (choice === "2") flags.add("--online");
    if (choice === "3") {
      const sure = await ask("確定要清掉嗎？所有帳號、地圖、之前每一局的結果都會不見（輸入 y 確定，其他就照一般 demo 開）：");
      if (sure.trim().toLowerCase() === "y") flags.add("--reset");
    }
  } finally {
    rl.close();
  }
}

// 出錯要關掉之前先停住，等人看完錯誤訊息按 Enter（Windows 安裝版的捷徑會帶 --pause-on-error）
async function pauseIfAsked(): Promise<void> {
  if (!flags.has("--pause-on-error") || !process.stdin.isTTY) return;
  console.log("\n按 Enter 關掉這個視窗…");
  await new Promise((resolve) => {
    process.stdin.resume();
    process.stdin.once("data", resolve);
  });
}

// 隨機產生一組密碼存在 .data 裡，之後重開 demo 都用同一組
// JWT 密鑰存起來，重開 demo 大家才不用重新登入；主持人密碼存起來，網址才不會每次都變
// Prisma 產生程式的時候會把當時的 schema.prisma 存一份在 node_modules/.prisma/client 裡，
// 跟現在的不一樣，就代表資料表改過了、程式要重新產生
function prismaClientOutdated(): boolean {
  try {
    const generated = readFileSync(join(ROOT, "node_modules/.prisma/client/schema.prisma"), "utf8");
    return generated !== readFileSync(join(ROOT, "prisma/schema.prisma"), "utf8");
  } catch {
    return true;
  }
}

function secretFile(name: string): string {
  const file = join(DATA_DIR, name);
  if (!existsSync(file)) writeFileSync(file, randomBytes(name === "admin-key" ? 6 : 32).toString("hex"));
  return readFileSync(file, "utf8").trim();
}

// 用 node 直接跑指令，不經過終端機的 shell，這樣 Mac 跟 Windows 都一樣
function runNode(args: string[], env: NodeJS.ProcessEnv): void {
  const r = spawnSync(process.execPath, args, { cwd: ROOT, env, stdio: "inherit" });
  if (r.status !== 0) throw new Error(`「${args.join(" ")}」失敗了，看一下上面的錯誤訊息`);
}

// 這個 port 是不是已經有程式在用了
function portInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(port, "127.0.0.1");
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

// 一直問後端「好了沒」，最多等一分鐘
async function waitForServer(server: ChildProcess): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`後端沒開起來。是不是 ${PORT} 這個 port 被別的程式用了？可以換一個：PORT=3001 npm run demo`);
    }
    const ok = await fetch(`http://localhost:${PORT}/health`)
      .then((r) => r.ok)
      .catch(() => false);
    if (ok) return;
    await sleep(300);
  }
  throw new Error("等了一分鐘後端還沒好，看一下上面有沒有錯誤訊息");
}

// 這台電腦在區網裡的網址（同一個 Wi-Fi 的人用這個連）
function lanUrls(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((n) => n && n.family === "IPv4" && !n.internal)
    .map((n) => `http://${n!.address}:${PORT}`);
}

function openBrowser(url: string): void {
  const command = process.platform === "darwin" ? `open "${url}"` : process.platform === "win32" ? `start "" "${url}"` : `xdg-open "${url}"`;
  spawn(command, { shell: true, stdio: "ignore", detached: true }).unref();
}

async function main() {
  // 不先檢查的話，舊的後端還開著的時候，新的會開不起來，卻被舊的回應騙成「開好了」
  if (await portInUse(PORT)) {
    throw new Error(`${PORT} 這個 port 已經有人在用了，demo 是不是已經開著了？要再開一個的話換個 port：PORT=3001 npm run demo`);
  }
  if (flags.has("--menu")) await askMode();
  if (flags.has("--reset")) {
    step("清掉 demo 的資料");
    rmSync(DATA_DIR, { recursive: true, force: true });
  }
  mkdirSync(DATA_DIR, { recursive: true });

  step("開內建的 PostgreSQL");
  const { default: EmbeddedPostgres } = await import("embedded-postgres");
  const pg = new EmbeddedPostgres({
    databaseDir: PG_DIR,
    user: "postgres",
    password: "postgres",
    port: DB_PORT,
    persistent: true, // 關掉之後資料留著
    // 一定要指定 UTF-8：不指定的話，系統語言是中文的 Windows 會讓資料庫用 BIG5，然後直接建不起來
    // 只有第一次建資料庫的時候有用，已經有的 .data 不受影響
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => {},
    // PostgreSQL 平常會印一大堆訊息，只印真的出錯的
    onError: (message) => {
      if (/ERROR|FATAL|PANIC/.test(String(message))) console.error(String(message).trim());
    },
  });
  // 第一次開的話要先初始化資料夾
  if (!existsSync(join(PG_DIR, "PG_VERSION"))) await pg.initialise();

  let ownsDatabase = true; // 資料庫是不是這次開的（是的話關 demo 的時候要負責關掉它）
  try {
    await pg.start();
  } catch (err) {
    // 上次沒關乾淨（例如直接關掉終端機視窗）的話，資料庫可能還開著，那就直接用它（上次已經建好資料庫了）
    if (!(await portInUse(DB_PORT))) throw err;
    console.log(`上次的資料庫還開著（port ${DB_PORT}），直接沿用`);
    ownsDatabase = false;
  }
  if (ownsDatabase) {
    await pg.createDatabase("ntu_splatoon").catch((err: unknown) => {
      if (!String(err).includes("already exists")) throw err;
    });
  }

  // 按 Ctrl+C 的時候，PostgreSQL 自己也會收到、通常已經先關了，這時候再叫它 stop() 會一直等下去
  // 所以先看它還有沒有開著，開著才叫它關，而且最多等 5 秒
  const stopDatabase = async () => {
    if (!ownsDatabase || !(await portInUse(DB_PORT))) return;
    await Promise.race([pg.stop().catch(() => {}), sleep(5000)]);
  };

  try {
    const adminKey = secretFile("admin-key");
    // 傳給後端的設定（就是平常放在 .env 裡的那些）
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: `postgresql://postgres:postgres@localhost:${DB_PORT}/ntu_splatoon`,
      PORT: String(PORT),
      JWT_SECRET: secretFile("jwt-secret"),
      ADMIN_KEY: adminKey,
    };
    const prisma = join(ROOT, "node_modules/prisma/build/index.js");

    // 資料表改過了、可是 Prisma 的程式還是舊的，就重新產生一次
    // 用「把新檔案複製到 app 資料夾」更新的人不會重跑 npm install，不做這步的話一開就會壞掉
    if (prismaClientOutdated()) {
      step("資料表改過了，更新 Prisma 的程式");
      runNode([prisma, "generate"], { ...env, CHECKPOINT_DISABLE: "1" });
    }

    step("建資料表");
    runNode([prisma, "migrate", "deploy"], env);
    step("放初始資料");
    runNode(["--import", "tsx", "prisma/seed.ts"], env);

    step("開後端");
    const server = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], { cwd: ROOT, env, stdio: "inherit" });
    let tunnel: Tunnel | null = null;
    let stopping = false;
    const stop = async (code = 0) => {
      if (stopping) return;
      stopping = true;
      console.log("\n關閉中…");
      tunnel?.process.kill();
      if (server.exitCode === null) {
        server.kill("SIGINT");
        await Promise.race([new Promise((r) => server.once("exit", r)), sleep(5000)]);
      }
      await stopDatabase();
      if (code !== 0) await pauseIfAsked();
      process.exit(code);
    };
    // Ctrl+C、關掉終端機視窗的時候
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => stop());
    server.once("exit", (code) => {
      if (!stopping) {
        console.error("後端停掉了");
        stop(code ?? 1);
      }
    });

    await waitForServer(server);
    const url = `http://localhost:${PORT}`;
    // 有 3D 版（public/play/）就先開 3D 版；2D 版還在，網址是 /index.html（打開 / 會直接轉去 3D 版）
    const page = existsSync(join(ROOT, "public/play/index.html")) ? "/play/" : "/";
    const hostUrl = `${url}${page}?admin=${adminKey}`;
    console.log("\n==============================================");
    console.log(` demo 開好了：${url}${page}`);
    if (page !== "/") console.log(` 原本的 2D 版：${url}/index.html`);
    const lans = lanUrls();
    for (const lan of lans) console.log(` 同一個 Wi-Fi 的人可以開：${lan}${page}`);
    // 大螢幕頁的 QR code 是照打開它的網址產生的，所以要用別人連得到的網址開
    console.log(` 大螢幕（投影用，有掃了就能加入的 QR code）：${lans[0] ?? url}/screen.html`);
    console.log(` 主持人（你自己）用這個開，才有「結束這一局」的按鈕：${hostUrl}`);
    console.log(" 這個主持人網址不要傳給別人");
    console.log(" 想自己跟自己對打的話，另外開一個無痕視窗再進來一次");
    console.log(" 要關掉的話按 Ctrl+C");
    console.log("==============================================\n");
    if (!flags.has("--no-open")) openBrowser(hostUrl);

    if (flags.has("--online")) {
      step("開 Cloudflare 的通道，讓手機用 https 連進來");
      try {
        tunnel = await openTunnel(PORT);
        console.log("\n==============================================");
        const phoneUrl = page === "/" ? tunnel.url : `${tunnel.url}${page}`;
        console.log(` 手機用這個網址（4G 也連得到，GPS 也能用）：${phoneUrl}`);
        console.log(" 或是直接掃下面的 QR code：");
        try {
          qrcode.generate(phoneUrl, { small: true }, (qr) => console.log(qr));
        } catch {
          console.log(" （QR code 印不出來，直接用上面的網址就好）");
        }
        console.log(` 主持人自己用手機的話開這個（不要傳給別人）：${tunnel.url}${page}?admin=${adminKey}`);
        console.log(` 大螢幕用這個開，上面的 QR code 大家用手機掃就能加入：${tunnel.url}/screen.html`);
        console.log(" 拿到網址的人都進得來，只傳給要玩的同學就好；demo 關掉網址就失效，下次會換一個新的");
        console.log(" 手機可以按「📲 加到主畫面」，打開就像 App；不過網址下次會換，到時候要用新的網址重新加");
        console.log("==============================================\n");
        // 通道中途斷掉的話講一聲，demo 本身繼續開著
        const { recent } = tunnel;
        tunnel.process.once("exit", () => {
          if (stopping) return;
          console.error("Cloudflare 的通道斷掉了，手機的網址連不到了。要的話 Ctrl+C 關掉再重開一次");
          console.error(`cloudflared 最後說的話：\n${recent.join("\n")}`);
        });
      } catch (err) {
        console.error(`\n通道沒開成功：${err instanceof Error ? err.message : err}`);
        console.error("demo 還是開著，同一個 Wi-Fi 的網址一樣可以用，只是手機不能用 GPS\n");
      }
    }
  } catch (err) {
    await stopDatabase();
    throw err;
  }
}

main().catch(async (err) => {
  console.error(`\n✗ ${err instanceof Error ? err.message : err}`);
  await pauseIfAsked();
  process.exit(1);
});

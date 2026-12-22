/**
 * 開一條 Cloudflare 的臨時通道，讓手機可以用 https 連到這台電腦上的 demo（npm run demo:online 會用到）
 *
 * 為什麼要這個：瀏覽器只有在 https 的網址才會給 GPS 定位，區網的 http://192.168.x.x 不行
 * 開了通道之後會拿到一個像 https://隨機的字.trycloudflare.com 的網址，
 * 同學用手機的 4G 也連得到，不用跟你連同一個 Wi-Fi，GPS 也能用
 *
 * - 免費、不用註冊帳號，用的是 Cloudflare 官方的 cloudflared 程式
 * - 第一次用會自動下載 cloudflared（20～50 MB），放在 node_modules/.cache 裡，之後就不用再下載
 * - 網址每次開都不一樣，demo 關掉網址就失效
 * - 拿到網址的人都連得進來，所以網址只傳給要玩的同學就好
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { Resolver } from "node:dns/promises";
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";
import { join } from "node:path";

// 用哪一版的 cloudflared。想換新版的話，到 https://github.com/cloudflare/cloudflared/releases 看最新的版本號改這裡
const VERSION = "2026.10.7";
const BIN_DIR = join(__dirname, "../node_modules/.cache/cloudflared", VERSION);
const EXE = join(BIN_DIR, process.platform === "win32" ? "cloudflared.exe" : "cloudflared");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 這台電腦要下載哪一個檔案（Mac 是壓縮檔，Windows 跟 Linux 直接就是程式）
function assetName(): string {
  const cpu = process.arch === "arm64" ? "arm64" : "amd64";
  if (process.platform === "darwin") return `cloudflared-darwin-${cpu}.tgz`;
  if (process.platform === "win32") return "cloudflared-windows-amd64.exe";
  if (process.platform === "linux") return `cloudflared-linux-${cpu}`;
  throw new Error(`不知道這台電腦（${process.platform} ${process.arch}）要用哪個版本的 cloudflared`);
}

/** 確定 cloudflared 已經下載好，回傳它在哪裡 */
async function ensureCloudflared(): Promise<string> {
  if (existsSync(EXE)) return EXE;
  const name = assetName();
  const url = `https://github.com/cloudflare/cloudflared/releases/download/${VERSION}/${name}`;
  console.log("第一次用，先下載 Cloudflare 的通道程式（20～50 MB，等一下）…");
  const res = await fetch(url);
  if (!res.ok) throw new Error(`下載 cloudflared 失敗（${res.status}），檢查一下網路`);

  // 先放在暫存資料夾，全部弄好才搬過去，下載到一半被中斷的話才不會留下壞掉的檔案
  const tmp = `${BIN_DIR}.tmp`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const file = join(tmp, name);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  if (name.endsWith(".tgz")) {
    const r = spawnSync("tar", ["-xzf", file, "-C", tmp]);
    if (r.status !== 0) throw new Error("解壓縮 cloudflared 失敗");
    rmSync(file);
  } else {
    renameSync(file, join(tmp, process.platform === "win32" ? "cloudflared.exe" : "cloudflared"));
  }
  if (process.platform !== "win32") chmodSync(join(tmp, "cloudflared"), 0o755);
  rmSync(BIN_DIR, { recursive: true, force: true });
  renameSync(tmp, BIN_DIR);
  return EXE;
}

/**
 * 從 cloudflared 印的一行訊息裡找出通道的網址，找不到回傳 null
 * 臨時通道的網址長得像 https://字-字-字-字.trycloudflare.com（中間一定有 -）
 * 要特別避開 https://api.trycloudflare.com，那是 cloudflared 連不上的時候錯誤訊息裡會出現的，不是我們的網址
 */
export function findTunnelUrl(line: string): string | null {
  return /https:\/\/[a-z0-9]+(?:-[a-z0-9]+)+\.trycloudflare\.com/.exec(line)?.[0] ?? null;
}

export interface Tunnel {
  url: string; // https://….trycloudflare.com
  process: ChildProcess; // 關 demo 的時候要把它一起關掉
  recent: string[]; // cloudflared 最後印的幾行，通道斷掉的時候印出來看原因
}

/**
 * 開通道，等到確定連得到才回傳
 *
 * 步驟：
 * 1. 開 cloudflared，從它的訊息裡抓出網址，再等它說「Registered tunnel connection」（真的跟 Cloudflare 連上了）
 * 2. 用公開的 DNS（1.1.1.1、8.8.8.8）查這個網址，查到 IP 之後直接連那個 IP，看後端的 /health 有沒有回應
 *
 * 為什麼不直接用 fetch 去連網址：網址剛拿到的那幾秒 DNS 還查不到，
 * 這時候用電腦自己的 DNS 去查，Mac 會記住「這個網址不存在」好幾分鐘，之後就一直連不到（真的踩過）
 * 用公開的 DNS 查就不會碰到電腦自己的記錄，網址印出來之後在這台電腦上打開也沒問題
 */
export async function openTunnel(port: number): Promise<Tunnel> {
  const exe = await ensureCloudflared();
  // --protocol http2：預設的 QUIC 走 UDP，學校或公司的網路常常會擋或不穩（測試的時候真的遇到連線一直斷），
  // 改走一般的 TCP 比較穩，速度對我們這種小遊戲沒差
  const child = spawn(exe, ["tunnel", "--url", `http://127.0.0.1:${port}`, "--no-autoupdate", "--protocol", "http2"], {
    stdio: ["ignore", "pipe", "pipe"],
  });

  // cloudflared 印的訊息要一直讀，就算之後用不到也要讀
  // 沒人讀的話訊息會塞住，cloudflared 寫不出去就整個卡住，通道也跟著斷
  const recent: string[] = [];
  let found: string | null = null;
  let registered = false;
  let onProgress = () => {};
  const onData = (chunk: Buffer) => {
    for (const line of chunk.toString().split("\n").filter(Boolean)) {
      recent.push(line);
      if (recent.length > 8) recent.shift();
      found ??= findTunnelUrl(line);
      if (line.includes("Registered tunnel connection")) registered = true;
    }
    onProgress();
  };
  child.stdout?.on("data", onData);
  child.stderr?.on("data", onData);

  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => fail(found ? "拿到網址了，可是 60 秒內沒跟 Cloudflare 連上" : "等了 60 秒還沒拿到網址"), 60_000);
    const onExit = (code: number | null) => fail(`cloudflared 停掉了（代碼 ${code}）`);
    const onError = (err: Error) => fail(`cloudflared 開不起來：${err.message}`);
    function finish() {
      clearTimeout(timer);
      onProgress = () => {};
      child.off("exit", onExit);
      child.off("error", onError);
    }
    function fail(reason: string) {
      finish();
      child.kill();
      reject(new Error(`${reason}\n${recent.join("\n")}`));
    }
    onProgress = () => {
      if (found && registered) {
        finish();
        resolve(found);
      }
    };
    child.once("exit", onExit);
    child.once("error", onError);
  });

  // 用公開的 DNS 查 IP，再直接連那個 IP 確認後端有回應（最多 90 秒，中間斷線重連也來得及）
  const host = new URL(url).hostname;
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const ip = await publicLookup(host);
    if (ip && (await healthCheckVia(url, ip))) return { url, process: child, recent };
    await sleep(2000);
  }
  child.kill();
  throw new Error(`通道開好了，可是等了 90 秒還連不進來\n${recent.join("\n")}`);
}

// 用公開的 DNS 查網址的 IP，查不到回傳 null
async function publicLookup(host: string): Promise<string | null> {
  const resolver = new Resolver({ timeout: 3000, tries: 1 });
  resolver.setServers(["1.1.1.1", "8.8.8.8"]);
  try {
    const [ip] = await resolver.resolve4(host);
    return ip ?? null;
  } catch {
    return null;
  }
}

// 直接連 ip，但網址照樣用原本的（https 憑證才對得上），看 /health 有沒有回 200
function healthCheckVia(url: string, ip: string): Promise<boolean> {
  // Node 有時候要一個 IP、有時候要一串，兩種都給它
  const lookup = ((_host: string, options: { all?: boolean }, callback: (...args: unknown[]) => void) => {
    if (options?.all) callback(null, [{ address: ip, family: 4 }]);
    else callback(null, ip, 4);
  }) as unknown as LookupFunction;
  return new Promise((resolve) => {
    const req = httpsRequest(`${url}/health`, { lookup, timeout: 5000 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(false));
    req.end();
  });
}

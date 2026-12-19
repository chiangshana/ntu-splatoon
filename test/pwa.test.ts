// 測「加到手機主畫面」要用的東西：說明書（manifest）、圖示檔都在而且大小對、Service Worker 要存的檔案都在
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { APP_ICONS, webManifest } from "../src/lib/manifest";

const PUBLIC = join(__dirname, "../public");
const file = (url: string) => join(PUBLIC, url);

// 讀 PNG：檢查檔頭、解壓縮之後拿到每個點的顏色（只支援 make-icons.ts 寫出來的那種）
function readPng(path: string) {
  const buf = readFileSync(path);
  expect([...buf.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let width = 0;
  let height = 0;
  let colorType = -1;
  const idat: Buffer[] = [];
  for (let o = 8; o < buf.length; ) {
    const len = buf.readUInt32BE(o);
    const type = buf.toString("ascii", o + 4, o + 8);
    const data = buf.subarray(o + 8, o + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9];
    }
    if (type === "IDAT") idat.push(data);
    o += 12 + len;
  }
  const rows = inflateSync(Buffer.concat(idat));
  expect(rows.length).toBe((width * 4 + 1) * height);
  const pixel = (x: number, y: number) => [...rows.subarray(y * (width * 4 + 1) + 1 + x * 4, y * (width * 4 + 1) + 1 + x * 4 + 4)];
  return { width, height, colorType, pixel };
}

describe("manifest（加到主畫面的說明書）", () => {
  const m = webManifest({ startUrl: "/" });

  it("有名字、打開沒有網址列、主畫面上的字不會太長", () => {
    expect(m.name).toBeTruthy();
    expect(m.short_name.length).toBeLessThanOrEqual(12);
    expect(m.display).toBe("standalone");
    expect(m.scope).toBe("/");
  });

  it("有 192 跟 512 的圖示，還有給 Android 裁圓形的那張", () => {
    const sizes = m.icons.filter((i) => i.type === "image/png" && i.purpose === "any").map((i) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    expect(m.icons.some((i) => i.purpose === "maskable")).toBe(true);
  });

  it("從主畫面打開的頁面可以換（有 3D 版就是 /play/），但 id 不變，手機才不會當成兩個 App", () => {
    const play = webManifest({ startUrl: "/play/" });
    expect(play.start_url).toBe("/play/");
    expect(play.id).toBe(m.id);
  });
});

describe("圖示檔", () => {
  it("說明書裡寫的每一張都在 public/ 裡", () => {
    for (const icon of APP_ICONS) expect(existsSync(file(icon.src)), icon.src).toBe(true);
    expect(existsSync(file("/icons/apple-touch-icon.png"))).toBe(true);
  });

  it("PNG 的大小跟說明書寫的一樣，都是 RGBA", () => {
    for (const icon of APP_ICONS.filter((i) => i.type === "image/png")) {
      const png = readPng(file(icon.src));
      expect(`${png.width}x${png.height}`, icon.src).toBe(icon.sizes);
      expect(png.colorType, icon.src).toBe(6);
    }
    expect(readPng(file("/icons/apple-touch-icon.png")).width).toBe(180);
  });

  it("一般的圖示四個角是透明的；給 Android 裁的、給 iPhone 的背景要鋪滿（它們會自己切）", () => {
    expect(readPng(file("/icons/icon-512.png")).pixel(0, 0)[3]).toBe(0);
    expect(readPng(file("/icons/icon-maskable-512.png")).pixel(0, 0)[3]).toBe(255);
    expect(readPng(file("/icons/apple-touch-icon.png")).pixel(0, 0)[3]).toBe(255);
  });

  it("中間是螢光粉的漆", () => {
    expect(readPng(file("/icons/icon-512.png")).pixel(300, 300)).toEqual([0xff, 0x2a, 0x85, 255]);
  });
});

describe("頁面跟 Service Worker", () => {
  it("2D demo 頁有接上說明書、圖示、pwa.js", () => {
    const html = readFileSync(file("/index.html"), "utf8");
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain('src="/pwa.js"');
  });

  it("有地圖的頁面沒有 id=\"bind\" 的東西（會變成 window.bind，Leaflet 在手機上點兩下會當掉）", () => {
    for (const page of ["/index.html", "/screen.html"]) {
      const html = readFileSync(file(page), "utf8");
      expect(html, page).not.toMatch(/id=["']bind["']/);
    }
  });

  it("sw.js 要先存起來的檔案都在", () => {
    const sw = readFileSync(file("/sw.js"), "utf8");
    const list = /OFFLINE_FILES = (\[[^\]]*\])/.exec(sw)?.[1];
    expect(list).toBeDefined();
    const files: string[] = JSON.parse(list!);
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) expect(existsSync(file(f)), f).toBe(true);
  });
});

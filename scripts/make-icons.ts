/**
 * 畫遊戲的圖示（加到手機主畫面的那個圖、瀏覽器分頁上的小圖）
 *
 * 跑法：npm run icons
 * 會寫出 public/icons/ 裡面的這幾張：
 * - icon.svg：分頁上的小圖（向量的，放大不會糊）
 * - icon-192.png、icon-512.png：Android 跟電腦版 Chrome 用的，四個角是圓的
 * - icon-maskable-512.png：Android 會自己把它裁成圓形、方形或水滴形，所以背景鋪滿、圖案縮小一點放中間
 * - apple-touch-icon.png：iPhone 用的（180×180），iPhone 會自己幫它切圓角，所以背景要鋪滿
 *
 * 圖案就是一灘螢光粉的漆，旁邊噴到另外三隊的顏色（隊伍顏色跟 config.ts 一樣）
 * 想改圖案的話改下面的 SHAPES，座標是在一張 512×512 的紙上，(0, 0) 是左上角
 *
 * 不用裝任何套件：PNG 是自己一個點一個點畫的，再用 Node 內建的 zlib 壓起來
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const OUT = join(__dirname, "../public/icons");
const SIZE = 512; // 下面的座標都是照 512×512 寫的
const BG = "#111827";
const PINK = "#ff2a85";
const CYAN = "#00d4ff";
const LIME = "#84cc16";
const ORANGE = "#ff6b00";

type Shape =
  | { kind: "circle"; x: number; y: number; r: number; color: string }
  | { kind: "drip"; x: number; y1: number; y2: number; r: number; color: string }; // 往下流的漆：一條兩頭圓圓的直線

const circle = (x: number, y: number, r: number, color = PINK): Shape => ({ kind: "circle", x, y, r, color });
const drip = (x: number, y1: number, y2: number, r: number, color = PINK): Shape => ({ kind: "drip", x, y1, y2, r, color });

// 後面的會蓋在前面的上面
const SHAPES: Shape[] = [
  // 噴到的別隊顏色
  circle(122, 120, 28, CYAN),
  circle(404, 112, 20, ORANGE),
  circle(408, 404, 28, LIME),
  // 中間那一大灘粉紅色
  circle(256, 248, 118),
  circle(256, 128, 46),
  circle(360, 186, 50),
  circle(378, 288, 40),
  circle(146, 178, 44),
  circle(132, 280, 50),
  circle(196, 356, 46),
  circle(326, 348, 44),
  drip(302, 330, 418, 20),
  circle(302, 424, 24),
  drip(214, 350, 396, 15),
  circle(214, 400, 18),
  // 旁邊噴出去的小點
  circle(392, 228, 12),
  circle(142, 404, 14),
  circle(96, 222, 10),
  // 反光，看起來比較像一灘濕濕的漆
  circle(212, 196, 26, "#ffffff"),
  circle(250, 176, 11, "#ffffff"),
];

// ---- 算一個點有沒有被某個形狀蓋到 ----

function covers(s: Shape, x: number, y: number): boolean {
  if (s.kind === "circle") return (x - s.x) ** 2 + (y - s.y) ** 2 <= s.r ** 2;
  const cy = Math.min(Math.max(y, s.y1), s.y2); // 直線上離這個點最近的地方
  return (x - s.x) ** 2 + (y - cy) ** 2 <= s.r ** 2;
}

function insideRoundRect(x: number, y: number, size: number, radius: number): boolean {
  if (x < 0 || y < 0 || x > size || y > size) return false;
  const cx = Math.min(Math.max(x, radius), size - radius);
  const cy = Math.min(Math.max(y, radius), size - radius);
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/**
 * 畫一張 size×size 的圖
 * corner：背景四個角的圓角（照 512 算），0 就是鋪滿的方形
 * scale：圖案縮放（以中心為準），maskable 那張要縮小，才不會被 Android 裁掉
 */
function render(size: number, corner: number, scale: number): Uint8Array {
  const pixels = new Uint8Array(size * size * 4);
  const N = 4; // 每個像素切成 4×4 個小點，邊邊才會平滑不會鋸齒
  const k = SIZE / size;
  const bg = rgb(BG);
  const colors = SHAPES.map((s) => rgb(s.color));
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < N; sy++) {
        for (let sx = 0; sx < N; sx++) {
          // 換成 512 的座標，再照 scale 換回圖案原本的座標
          const x = (px + (sx + 0.5) / N) * k;
          const y = (py + (sy + 0.5) / N) * k;
          if (!insideRoundRect(x, y, SIZE, corner)) continue;
          const ux = SIZE / 2 + (x - SIZE / 2) / scale;
          const uy = SIZE / 2 + (y - SIZE / 2) / scale;
          let c = bg;
          for (let i = SHAPES.length - 1; i >= 0; i--) {
            if (covers(SHAPES[i], ux, uy)) {
              c = colors[i];
              break;
            }
          }
          r += c[0];
          g += c[1];
          b += c[2];
          a += 1;
        }
      }
      const o = (py * size + px) * 4;
      if (a > 0) {
        pixels[o] = Math.round(r / a);
        pixels[o + 1] = Math.round(g / a);
        pixels[o + 2] = Math.round(b / a);
      }
      pixels[o + 3] = Math.round((a / (N * N)) * 255);
    }
  }
  return pixels;
}

// ---- 把像素存成 PNG 檔 ----

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

function encodePng(size: number, pixels: Uint8Array): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0); // 寬
  header.writeUInt32BE(size, 4); // 高
  header[8] = 8; // 每個顏色 8 bit
  header[9] = 6; // RGBA
  const rows = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    rows[y * (size * 4 + 1)] = 0; // 每一列前面要放一個「沒有特別處理」的記號
    Buffer.from(pixels.buffer, y * size * 4, size * 4).copy(rows, y * (size * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---- SVG（分頁上的小圖）----

function svg(): string {
  const parts = SHAPES.map((s) =>
    s.kind === "circle"
      ? `<circle cx="${s.x}" cy="${s.y}" r="${s.r}" fill="${s.color}"/>`
      : `<line x1="${s.x}" y1="${s.y1}" x2="${s.x}" y2="${s.y2}" stroke="${s.color}" stroke-width="${s.r * 2}" stroke-linecap="round"/>`,
  );
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}">`,
    `<rect width="${SIZE}" height="${SIZE}" rx="96" fill="${BG}"/>`,
    ...parts,
    "</svg>",
    "",
  ].join("\n");
}

function main(): void {
  mkdirSync(OUT, { recursive: true });
  const files: [string, Buffer | string][] = [
    ["icon.svg", svg()],
    ["icon-192.png", encodePng(192, render(192, 96, 1))],
    ["icon-512.png", encodePng(512, render(512, 96, 1))],
    ["icon-maskable-512.png", encodePng(512, render(512, 0, 0.78))],
    ["apple-touch-icon.png", encodePng(180, render(180, 0, 0.92))],
  ];
  for (const [name, data] of files) {
    writeFileSync(join(OUT, name), data);
    console.log(`寫好了 public/icons/${name}`);
  }
}

main();

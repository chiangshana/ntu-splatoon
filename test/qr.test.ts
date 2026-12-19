// 測網址變成 QR code 的 SVG（大螢幕頁的「掃我加入」）
import { describe, expect, it } from "vitest";
import { qrSvg } from "../src/lib/qr";

describe("qrSvg", () => {
  const svg = qrSvg("https://example-tunnel.trycloudflare.com/play/")!;

  it("產生得出來，是一張 SVG", () => {
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+"/);
  });

  it("三個角落有 QR code 的定位方塊（左上、右上、左下的角是黑的，右下沒有）", () => {
    const size = Number(/viewBox="0 0 (\d+) /.exec(svg)![1]);
    const n = size - 8; // 四周各留 4 格白邊
    const dark = (row: number, col: number) => svg.includes(`M${col + 4} ${row + 4}h1v1h-1z`);
    expect(dark(0, 0)).toBe(true);
    expect(dark(0, n - 1)).toBe(true);
    expect(dark(n - 1, 0)).toBe(true);
    // 定位方塊裡面那圈是白的
    expect(dark(1, 1)).toBe(false);
  });

  it("同一個網址每次產生的都一樣", () => {
    expect(qrSvg("https://example-tunnel.trycloudflare.com/play/")).toBe(svg);
  });
});

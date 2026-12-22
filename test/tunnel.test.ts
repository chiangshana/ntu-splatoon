// 測 demo:online 從 cloudflared 的訊息裡抓網址：要抓到通道的網址，不能抓錯成別的
import { describe, expect, it } from "vitest";
import { findTunnelUrl } from "../scripts/tunnel";

describe("findTunnelUrl", () => {
  it("從通道開好的那行抓出網址", () => {
    const line = "2026-11-09T03:00:00Z INF |  https://pink-river-quiet-lamp.trycloudflare.com                          |";
    expect(findTunnelUrl(line)).toBe("https://pink-river-quiet-lamp.trycloudflare.com");
  });

  it("錯誤訊息裡的 api.trycloudflare.com 不算", () => {
    const line = 'ERR failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": dial tcp: i/o timeout';
    expect(findTunnelUrl(line)).toBeNull();
  });

  it("其他網址不算", () => {
    expect(findTunnelUrl("INF Thank you for trying Cloudflare Tunnel. https://www.cloudflare.com/website-terms/")).toBeNull();
  });
});

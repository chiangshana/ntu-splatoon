// 說明書用的截圖：先讓四隊在總圖附近塗幾棟（層數不一樣），再用手機跟電腦拍 3D 畫面
const { chromium } = require("playwright-core");
require("fs").mkdirSync(__dirname + "/shots", { recursive: true });
const { io } = require("socket.io-client");
const BASE = process.env.BASE || "http://localhost:3000";
const ADMIN = process.env.ADMIN_KEY;
const OUT = __dirname + "/shots";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (path, body, headers = {}) =>
  (await fetch(BASE + path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) })).json();

(async () => {
  // 開一局新的
  const cur = await (await fetch(BASE + "/rounds")).json();
  await post("/admin/round/end", { roundId: cur.current.id, nextBosses: ["rel_14045849"].slice(0, 0) }, { "X-Admin-Key": ADMIN });
  const fc = await (await fetch(BASE + "/map/buildings")).json();
  const lib = fc.features.find((f) => f.properties.name === "總圖書館").properties;
  const dist = (p) => Math.hypot((p.centroidLng - lib.centroidLng) * 101000, (p.centroidLat - lib.centroidLat) * 110540);
  const near = fc.features.map((f) => f.properties).filter((p) => p.maxHp === 5).sort((a, b) => dist(a) - dist(b)).slice(0, 14);
  const plan = [
    ["pink", 5], ["cyan", 3], ["lime", 5], ["orange", 2], ["pink", 2], ["cyan", 5], ["lime", 1],
    ["orange", 5], ["pink", 4], ["cyan", 1], ["lime", 3], ["orange", 4],
  ];
  const players = {};
  for (const team of ["pink", "cyan", "lime", "orange"]) {
    players[team] = [];
    for (let i = 0; i < 2; i++) {
      const r = await post("/auth/guest", { teamId: team });
      const s = io(BASE, { auth: { token: r.token }, transports: ["websocket"] });
      await new Promise((res) => s.on("connect", res));
      players[team].push(s);
    }
  }
  const shoot = (s, b) =>
    new Promise((res) => s.timeout(5000).emit("paint:shoot", { lat: b.centroidLat, lng: b.centroidLng, mode: "SINGLE", buildingId: b.id }, (e, r) => res(r)));
  for (let k = 0; k < plan.length; k++) {
    const [team, n] = plan[k];
    const b = near[k];
    for (let i = 0; i < n; i++) {
      const r = await shoot(players[team][i % 2], b);
      if (!r?.ok) console.log("shot failed", b.name, r?.error);
      await sleep(350);
    }
  }
  for (const list of Object.values(players)) for (const s of list) s.close();

  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  });
  async function shot(ctxOpts, file, view) {
    const ctx = await browser.newContext(ctxOpts);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => console.log("pageerror", e.message));
    await page.goto(BASE + "/play/");
    await page.waitForSelector("#login:not([hidden])");
    await page.waitForFunction(() => document.getElementById("guest-name").value.length > 0);
    await page.selectOption("#team-select", "pink");
    await page.click("#guest-form button[type=submit]");
    await page.waitForFunction(() => state.canvasReady === true);
    await page.click("#help-close");
    await page.evaluate(async (v) => {
      map.jumpTo(v);
      await new Promise((r) => map.once("idle", r));
    }, view);
    await page.evaluate(() => document.querySelectorAll("#toasts .toast").forEach((t) => t.remove()));
    await sleep(2500);
    await page.evaluate(() => document.querySelectorAll("#toasts .toast").forEach((t) => t.remove()));
    await page.screenshot({ path: OUT + "/" + file });
    await ctx.close();
  }
  const center = [lib.centroidLng + 0.0004, lib.centroidLat + 0.0006];
  await shot(
    { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    "guide-phone.png",
    { center, zoom: 16.9, pitch: 58, bearing: -18 },
  );
  await shot({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }, "guide-desktop.png", { center, zoom: 16.9, pitch: 60, bearing: -25 });
  await browser.close();
  console.log("done");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

// 說明書用：透視、拋物線（飛到一半）、朝前＋射程圈。先跑 shot-guide.cjs 讓總圖附近有漆
const { chromium } = require("playwright-core");
require("fs").mkdirSync(__dirname + "/shots", { recursive: true });
const BASE = process.env.BASE || "http://localhost:3000";
const OUT = __dirname + "/shots";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.grantPermissions(["geolocation"], { origin: BASE });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  await page.goto(BASE + "/play/");
  await page.waitForSelector("#login:not([hidden])");
  await page.waitForFunction(() => document.getElementById("guest-name").value.length > 0);
  await page.selectOption("#team-select", "pink");
  await page.click("#guest-form button[type=submit]");
  await page.waitForFunction(() => state.canvasReady === true);
  await page.click("#help-close");
  const clean = () => page.evaluate(() => document.querySelectorAll("#toasts .toast").forEach((t) => t.remove()));
  const lib = await page.evaluate(() => [...state.buildings.values()].find((b) => b.props.name === "總圖書館").center);
  const view = { center: [lib[0] + 0.0002, lib[1] - 0.0009], zoom: 17.1, pitch: 60, bearing: 0 };
  // 1. 透視
  await page.evaluate(async (v) => { map.jumpTo(v); await new Promise((r) => map.once("idle", r)); }, view);
  await page.click("#xray");
  await sleep(1500);
  await clean();
  await page.screenshot({ path: OUT + "/g-xray.png" });
  await page.click("#xray");
  await sleep(800);
  // 2. 拋物線：慢動作拍飛到一半
  await page.evaluate(() => { const real = performance.now.bind(performance); const t0 = real(); performance.now = () => t0 + (real() - t0) / 4; const raf = window.requestAnimationFrame; window.requestAnimationFrame = (cb) => raf(() => cb(performance.now())); });
  await clean();
  await page.evaluate((c) => throwArc([c[0] + 0.0006, c[1] + 0.0002]), lib);
  await sleep(420);
  await page.screenshot({ path: OUT + "/g-arc.png" });
  await page.reload();
  await page.waitForFunction(() => state.canvasReady === true);
  // 3. 朝前＋射程圈：站在總圖南邊，往東北走
  const start = { latitude: lib[1] - 0.0007, longitude: lib[0] - 0.0004 };
  await ctx.setGeolocation({ ...start, accuracy: 8 });
  await page.click("#gps");
  await page.waitForFunction(() => state.gpsLastFixAt > 0);
  await sleep(800);
  await page.click("#follow");
  for (let i = 1; i <= 4; i++) {
    await ctx.setGeolocation({ latitude: start.latitude + i * 0.00004, longitude: start.longitude + i * 0.00004, accuracy: 8 });
    await sleep(1300);
  }
  await sleep(2500);
  await clean();
  await page.screenshot({ path: OUT + "/g-follow.png" });
  await browser.close();
  console.log("done");
})();

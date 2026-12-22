// 說明書用：拍漆彈飛到一半的樣子（把時間放慢，才拍得到）
const { chromium } = require("playwright-core");
require("fs").mkdirSync(__dirname + "/shots", { recursive: true });
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
  await page.goto((process.env.BASE || "http://localhost:3000") + "/play/");
  await page.waitForSelector("#login:not([hidden])");
  await page.waitForFunction(() => document.getElementById("guest-name").value.length > 0);
  await page.click("#guest-form button[type=submit]");
  await page.waitForFunction(() => state.canvasReady === true);
  await page.click("#help-close");
  await page.evaluate(async () => { map.jumpTo({ center: [121.5397, 25.0168], zoom: 16.6, pitch: 55, bearing: -18 }); await new Promise((r) => map.once("idle", r)); });
  // 慢動作：把 performance.now 放慢 4 倍，拍飛到一半的樣子
  await page.evaluate(() => { const real = performance.now.bind(performance); const t0 = real(); performance.now = () => t0 + (real() - t0) / 4; const raf = window.requestAnimationFrame; window.requestAnimationFrame = (cb) => raf(() => cb(performance.now())); });
  await page.waitForTimeout(3500);
  await page.evaluate(() => document.querySelectorAll("#toasts .toast").forEach((t) => t.remove()));
  await page.evaluate(() => { const lib = [...state.buildings.values()].find((b) => b.props.name === "總圖書館"); throwArc(lib.center); });
  await page.waitForTimeout(380);
  await page.screenshot({ path: __dirname + "/shots/g-arc.png" });
  await browser.close();
})();

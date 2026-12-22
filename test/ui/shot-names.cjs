// 看建築名稱、校外遮罩長怎樣：手機全校、手機拉近總圖、電腦全校
const { chromium } = require("playwright-core");
require("fs").mkdirSync(__dirname + "/shots", { recursive: true });
const BASE = process.env.BASE || "http://localhost:3000";
const OUT = __dirname + "/shots";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  });
  async function run(ctxOpts, prefix, views) {
    const ctx = await browser.newContext(ctxOpts);
    const page = await ctx.newPage();
    const logs = [];
    page.on("pageerror", (e) => logs.push("pageerror " + e.message));
    page.on("console", (m) => (m.type() === "warning" || m.type() === "error") && logs.push(m.type() + " " + m.text()));
    await page.goto(BASE + "/play/");
    await page.waitForSelector("#login:not([hidden])");
    await page.waitForFunction(() => document.getElementById("guest-name").value.length > 0);
    await page.click("#guest-form button[type=submit]");
    await page.waitForFunction(() => state.canvasReady === true);
    await page.click("#help-close");
    await page.evaluate(() => new Promise((r) => (map.loaded() ? r() : map.once("idle", r))));
    await sleep(1500);
    const info = await page.evaluate(() => ({
      zoom: map.getZoom().toFixed(2),
      center: map.getCenter().toArray().map((x) => x.toFixed(4)),
      labels: map.queryRenderedFeatures({ layers: ["bld-names"] }).length,
      bossHidden: document.getElementById("boss-section").hidden,
    }));
    console.log(prefix, "fit", JSON.stringify(info));
    await page.evaluate(() => document.querySelectorAll("#toasts .toast").forEach((t) => t.remove()));
    await page.screenshot({ path: `${OUT}/${prefix}-overview.png` });
    for (const [name, view] of views) {
      await page.evaluate(async (v) => {
        map.jumpTo(v);
        await new Promise((r) => map.once("idle", r));
      }, view);
      await sleep(1200);
      const n = await page.evaluate(() => map.queryRenderedFeatures({ layers: ["bld-names"] }).length);
      console.log(prefix, name, "labels", n);
      await page.evaluate(() => document.querySelectorAll("#toasts .toast").forEach((t) => t.remove()));
      await page.screenshot({ path: `${OUT}/${prefix}-${name}.png` });
    }
    console.log(prefix, "logs", logs.slice(0, 8));
    await ctx.close();
  }
  const lib = [121.5397, 25.0174];
  await run({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, "names-phone", [
    ["lib", { center: lib, zoom: 17, pitch: 55, bearing: -18 }],
    ["out", { center: [121.528, 25.012], zoom: 14, pitch: 55, bearing: -18 }],
  ]);
  await run({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }, "names-desk", []);
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

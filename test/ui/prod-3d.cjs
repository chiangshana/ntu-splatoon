// 正式網址的 3D 頁：只看不寫。打開、等建築畫出來、截圖，不按「開始玩」（不會在正式資料庫開角色）
const { chromium } = require("playwright-core");
require("fs").mkdirSync(__dirname + "/shots", { recursive: true });
(async () => {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto("https://ntu-splatoon.onrender.com/");
  console.log("url", page.url());
  await page.waitForSelector("#login:not([hidden])", { timeout: 60000 });
  await page.waitForFunction(() => map && map.getLayer("bld-white") && state.buildings.size > 0, null, { timeout: 60000 });
  await page.waitForTimeout(3000);
  const info = await page.evaluate(() => ({
    buildings: state.buildings.size,
    name: document.getElementById("guest-name").value,
    teams: [...document.querySelectorAll("#team-select option")].map((o) => o.textContent),
    rendered: map.queryRenderedFeatures({ layers: ["bld-white"] }).length,
    labels: map.getLayer("bld-names") ? map.queryRenderedFeatures({ layers: ["bld-names"] }).length : -1,
    mask: !!map.getLayer("outside-mask"),
  }));
  console.log(JSON.stringify(info));
  await page.waitForTimeout(2500);
  await page.screenshot({ path: __dirname + "/shots/prod-login.png" });
  console.log("errors", JSON.stringify(errors));
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

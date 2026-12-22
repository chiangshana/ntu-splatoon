// 2D 頁（/index.html）的主持人區：大魔王關掉之後，「下一局要不要大魔王」預設「不要」、沒有「隨機挑」
const { chromium } = require("playwright-core");
require("fs").mkdirSync(__dirname + "/shots", { recursive: true });
const BASE = process.env.BASE || "http://localhost:3000";
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource|tile/.test(m.text()) && errors.push(m.text()));
  const { token } = await (await fetch(BASE + "/auth/guest", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).json();
  await page.goto(`${BASE}/index.html`);
  await page.evaluate((t) => { localStorage.setItem("token", t); sessionStorage.setItem("token", t); }, token);
  await page.goto(`${BASE}/index.html?admin=${process.env.ADMIN_KEY}`);
  await page.waitForTimeout(5000);
  const r = await page.evaluate(() => ({
    hostVisible: !document.getElementById("host-section").hidden,
    noneChecked: document.querySelector('input[name="next-boss"][value="none"]').checked,
    randomHidden: getComputedStyle(document.getElementById("next-boss-random")).display === "none",
    picks: document.querySelectorAll("#next-boss-picks select").length,
  }));
  console.log("2D", JSON.stringify(r));
  const s = await ctx.newPage();
  s.on("pageerror", (e) => errors.push("screen " + e.message));
  await s.goto(`${BASE}/screen.html`);
  await s.waitForTimeout(3000);
  console.log("screen bosses-card hidden", await s.evaluate(() => document.getElementById("bosses-card").hidden));
  console.log("errors", errors);
  await browser.close();
})();

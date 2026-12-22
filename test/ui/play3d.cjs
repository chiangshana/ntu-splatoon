// 3D 頁的實機測試：模擬手機打開 /play/，登入、點建築噴漆、水彈、主持人結束一局
const { chromium } = require("playwright-core");
const fs = require("fs");
const BASE = process.env.BASE || "http://localhost:3000";
const ADMIN = process.env.ADMIN_KEY;
const OUT = __dirname + "/shots";
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const extraErrors = [];
const check = (name, ok, extra) => {
  results.push([ok, name]);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || extra === undefined ? "" : "  → " + JSON.stringify(extra)}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function newPlayer(browser, { mobile = true, admin = false } = {}) {
  const ctx = await browser.newContext(
    mobile
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" }
      : { viewport: { width: 1280, height: 800 } },
  );
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !/tile\.openstreetmap|Failed to load resource/.test(m.text())) errors.push("console: " + m.text());
  });
  page.on("dialog", (d) => d.accept());
  await page.goto(BASE + (admin ? `/?admin=${ADMIN}` : "/"));
  return { ctx, page, errors };
}

async function login(page, { teamId } = {}) {
  await page.waitForSelector("#login:not([hidden])", { timeout: 30000 });
  await page.waitForFunction(() => document.getElementById("guest-name").value.length > 0);
  if (teamId) await page.selectOption("#team-select", teamId);
  await page.click("#guest-form button[type=submit]");
  await page.waitForSelector("#hud:not([hidden])", { timeout: 20000 });
  await page.waitForFunction(() => state.canvasReady === true, null, { timeout: 20000 });
}

// 讓地圖飛到某棟建築，回傳那棟建築在螢幕上的位置（點它的中心）
async function aimAt(page, name) {
  return page.evaluate(async (name) => {
    const b = [...state.buildings.values()].find((x) => x.props.name === name);
    if (!b) return null;
    map.jumpTo({ center: b.center, zoom: 17.6, pitch: 50, bearing: -18 });
    await new Promise((r) => map.once("idle", r));
    // 從屋頂往下找一個真的點得到這棟的點
    const ground = map.project(b.center);
    for (let dy = 0; dy <= 120; dy += 6) {
      const p = { x: ground.x, y: ground.y - dy };
      const hit = map.queryRenderedFeatures([p.x, p.y], { layers: ["bld-paint", "bld-white"] })[0];
      if (hit?.properties?.id === b.props.id) return { id: b.props.id, x: p.x, y: p.y };
    }
    return { id: b.props.id, x: ground.x, y: ground.y, miss: true };
  }, name);
}

const hpOf = (page, id) => page.evaluate((id) => state.states.get(id)?.hp ?? 0, id);
const paintHeight = (page, id) => page.evaluate((id) => paintAnim.get(id)?.cur ?? 0, id);
const toasts = (page) => page.$$eval("#toasts .toast", (ts) => ts.map((t) => t.textContent));

(async () => {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  });

  // 先開一局新的（前面跑過的自動測試留下很多漆），這樣數字比較好對
  const cur = await (await fetch(BASE + "/rounds")).json();
  await fetch(BASE + "/admin/round/end", { method: "POST", headers: { "Content-Type": "application/json", "X-Admin-Key": ADMIN }, body: JSON.stringify({ roundId: cur.current.id }) });

  // ---- 主持人（手機）----
  const A = await newPlayer(browser, { admin: true });
  check("打開 / 會轉到 /play/，主持人密碼從網址上拿掉了", A.page.url() === BASE + "/play/", A.page.url());
  await A.page.waitForFunction(() => map && map.getLayer("bld-white") && map.getSource("buildings"), null, { timeout: 30000 });
  const nb = await A.page.evaluate(() => state.buildings.size);
  check(`3D 建築載入了（${nb} 棟）`, nb > 300, nb);
  await A.page.waitForTimeout(1500);
  await A.page.screenshot({ path: OUT + "/01-login.png" });
  await login(A.page, { teamId: "pink" });
  check("登入之後看得到上面的狀態列、下面的按鈕", await A.page.isVisible("#hud") && (await A.page.isVisible("#actions")));
  check("第一次進來會跳「怎麼玩」", await A.page.isVisible("#help"));
  await A.page.click("#help-close");
  check("主持人看得到 🎤 按鈕", await A.page.isVisible("#host-open"));
  const scoreChips = await A.page.$$eval("#scores li", (l) => l.length);
  check("四隊的分數都在", scoreChips === 4, scoreChips);
  await A.page.waitForTimeout(2500);
  await A.page.screenshot({ path: OUT + "/02-overview.png" });

  // ---- 12/20：建築名稱、校外蓋掉、點校外 ----
  const labelCount = await A.page.evaluate(() => map.queryRenderedFeatures({ layers: ["bld-names"] }).length);
  check(`地圖上有建築名稱（整個校園的畫面有 ${labelCount} 個）`, labelCount >= 15, labelCount);
  const maskOk = await A.page.evaluate(() => !!map.getLayer("outside-mask") && map.getPaintProperty("outside-mask", "fill-opacity") === 1);
  check("校外整片蓋掉了", maskOk);
  const outsidePt = await A.page.evaluate(() => {
    for (let y = 300; y <= 650; y += 10) {
      for (let x = 20; x <= 370; x += 10) {
        const ll = map.unproject([x, y]);
        const onBuilding = map.queryRenderedFeatures([x, y], { layers: ["bld-paint", "bld-white"] }).length > 0;
        if (!onBuilding && !inCampus([ll.lng, ll.lat])) return { x, y };
      }
    }
    return null;
  });
  const splatsBeforeOut = await A.page.evaluate(() => state.splats.length);
  if (outsidePt) await A.page.touchscreen.tap(outsidePt.x, outsidePt.y);
  await A.page.waitForTimeout(1200);
  check(
    "點校外不會噴，會說那裡是校外",
    !!outsidePt && (await toasts(A.page)).some((t) => t.includes("校外")) && (await A.page.evaluate(() => state.splats.length)) === splatsBeforeOut,
    { outsidePt, toasts: await toasts(A.page) },
  );

  // ---- 點總圖書館噴一發（總圖剛好是大魔王的話換一棟）----
  const TARGET = await A.page.evaluate(() => {
    const bosses = new Set(currentBosses().map((b) => b.buildingId));
    const named = [...state.buildings.values()].filter((b) => b.props.name && !bosses.has(b.props.id));
    return (named.find((b) => b.props.name === "總圖書館") ?? named.sort((a, b) => b.props.area - a.props.area)[0]).props.name;
  });
  console.log("目標建築：", TARGET);
  const lib = await aimAt(A.page, TARGET);
  check("找得到總圖書館、點得到它", lib && !lib.miss, lib);
  await A.page.touchscreen.tap(lib.x, lib.y);
  await A.page.waitForFunction((id) => (state.states.get(id)?.hp ?? 0) >= 1, lib.id, { timeout: 8000 }).catch(() => {});
  check("點了一下，總圖塗上 1 層", (await hpOf(A.page, lib.id)) === 1, await hpOf(A.page, lib.id));
  await A.page.waitForTimeout(1200);
  const h1 = await paintHeight(A.page, lib.id);
  const libInfo = await A.page.evaluate((id) => { const b = state.buildings.get(id); return { base: b.base, top: b.top }; }, lib.id);
  check(`顏料長到大約 1/5 的高度（${h1.toFixed(1)} 公尺，屋頂 ${libInfo.top}）`, Math.abs(h1 - (libInfo.base + (libInfo.top - libInfo.base) / 5)) < 0.5, { h1, libInfo });
  const splats = await A.page.evaluate(() => state.splats.length);
  check("地上有水花", splats >= 1, splats);
  check("有跳「打到總圖」的訊息", (await toasts(A.page)).some((t) => t.includes(TARGET) && t.includes("1/5")), await toasts(A.page));
  await A.page.screenshot({ path: OUT + "/03-first-hit.png" });

  // 同一個人連打同一棟 → 被擋
  await A.page.waitForTimeout(500);
  await A.page.touchscreen.tap(lib.x, lib.y);
  await A.page.waitForTimeout(1200);
  check("連打同一棟會被擋下來、有講原因", (await hpOf(A.page, lib.id)) === 1 && (await toasts(A.page)).some((t) => /連續|接力|別棟/.test(t)), await toasts(A.page));

  // ---- 隊友（另一支手機）接力 ----
  const B = await newPlayer(browser);
  await login(B.page, { teamId: "pink" });
  await B.page.click("#help-close");
  const libB = await aimAt(B.page, TARGET);
  await B.page.touchscreen.tap(libB.x, libB.y);
  await B.page.waitForFunction((id) => (state.states.get(id)?.hp ?? 0) >= 2, lib.id, { timeout: 8000 }).catch(() => {});
  check("隊友接力打第 2 層", (await hpOf(B.page, lib.id)) === 2, await hpOf(B.page, lib.id));
  await A.page.waitForFunction((id) => (state.states.get(id)?.hp ?? 0) >= 2, lib.id, { timeout: 5000 }).catch(() => {});
  check("主持人那支手機也即時看到第 2 層", (await hpOf(A.page, lib.id)) === 2, await hpOf(A.page, lib.id));

  // 塗滿：A、B 輪流打到 5 層
  for (let i = 0; i < 3; i++) {
    const P = i % 2 === 0 ? A : B;
    const t = await aimAt(P.page, TARGET);
    await P.page.touchscreen.tap(t.x, t.y);
    await P.page.waitForFunction(([id, n]) => (state.states.get(id)?.hp ?? 0) >= n, [lib.id, 3 + i], { timeout: 8000 }).catch(() => {});
    await P.page.waitForTimeout(400);
  }
  check("輪流打到 5 層 = 塗滿", (await hpOf(A.page, lib.id)) === 5, await hpOf(A.page, lib.id));
  await A.page.waitForTimeout(1500);
  const hFull = await paintHeight(A.page, lib.id);
  check("塗滿的時候顏料蓋到屋頂", hFull >= libInfo.top, { hFull, top: libInfo.top });
  const pinkScore = await A.page.$eval("#scores li.mine span:last-child", (s) => Number(s.textContent));
  check(`自己隊的分數有加上去（${pinkScore} 分）`, pinkScore >= 5, pinkScore);
  await A.page.evaluate(() => map.easeTo({ zoom: 17.2, pitch: 58, duration: 0 }));
  await A.page.waitForTimeout(1500);
  await A.page.screenshot({ path: OUT + "/04-full.png" });

  // ---- 別隊來洗（等別隊剛塗滿的保護期過了）----
  const fullAt = Date.now();
  const C = await newPlayer(browser);
  await login(C.page, { teamId: "cyan" });
  await C.page.click("#help-close");
  const cd = await A.page.evaluate(() => state.rules.buildingCooldownSec);
  await sleep(Math.max(0, cd * 1000 + 800 - (Date.now() - fullAt)));
  const libC = await aimAt(C.page, TARGET);
  await C.page.touchscreen.tap(libC.x, libC.y);
  await A.page.waitForFunction((id) => (state.states.get(id)?.hp ?? 0) === 4, lib.id, { timeout: 8000 }).catch(() => {});
  check("別隊打一發，洗掉一層（5 → 4）", (await hpOf(A.page, lib.id)) === 4, await hpOf(A.page, lib.id));

  // ---- 超大水彈 ----
  const ink0 = await C.page.evaluate(() => state.me.ink);
  await C.page.click("#bomb");
  check("按水彈之後變成瞄準模式", await C.page.evaluate(() => state.bombArmed));
  const near = await aimAt(C.page, TARGET);
  await C.page.touchscreen.tap(near.x + 40, near.y + 60);
  await C.page.waitForTimeout(1500);
  const ink1 = await C.page.evaluate(() => state.me.ink);
  check(`水彈丟出去了，墨水少 25（${ink0} → ${ink1}）`, ink0 - ink1 >= 24, { ink0, ink1, toasts: await toasts(C.page) });
  check("水彈進入冷卻", /冷卻/.test(await C.page.textContent("#bomb")), await C.page.textContent("#bomb"));
  await C.page.screenshot({ path: OUT + "/05-bomb.png" });

  // ---- 選單 ----
  await A.page.click("#menu-open");
  await A.page.waitForTimeout(800);
  const missions = await A.page.$$eval("#mission-list li", (l) => l.length);
  check("選單裡有本局任務", missions >= 1, missions);
  check("這局沒有大魔王，選單裡就不放大魔王那塊", (await A.page.evaluate(() => currentBosses().length)) === 0 && !(await A.page.isVisible("#boss-section")));
  check(
    "主持人的「下一局要不要大魔王」預設是「不要」，一局 0 隻的時候「隨機挑」藏起來",
    (await A.page.isChecked('input[name="next-boss"][value="none"]')) && !(await A.page.isVisible("#next-boss-random")),
  );
  await A.page.screenshot({ path: OUT + "/06-drawer.png" });
  await A.page.click("#names-toggle");
  const namesOff = await A.page.evaluate(() => map.getLayoutProperty("bld-names", "visibility"));
  await A.page.click("#names-toggle");
  const namesOn2 = await A.page.evaluate(() => map.getLayoutProperty("bld-names", "visibility"));
  check("選單裡可以關掉建築名稱，再打開又出現", namesOff === "none" && namesOn2 === "visible", { namesOff, namesOn2 });
  await A.page.click("#menu-close");

  // ---- 開 GPS 走路，腳下會留下一路漆（別人也看得到）----
  const E = await newPlayer(browser);
  extraErrors.push(E.errors);
  await E.ctx.grantPermissions(["geolocation"], { origin: BASE });
  const walk = { latitude: 25.01725, longitude: 121.5378 };
  await E.ctx.setGeolocation({ ...walk, accuracy: 8 });
  await login(E.page, { teamId: "lime" });
  await E.page.click("#help-close");
  const eId = await E.page.evaluate(() => state.me.id);
  const startInCampus = await E.page.evaluate(([lng, lat]) => inCampus([lng, lat]), [walk.longitude, walk.latitude]);
  const myTrails = async () => ((await (await fetch(BASE + "/map/canvas")).json()).splatters ?? []).filter((x) => x.playerId === eId && x.mode === "TRAIL").length;
  const bSplats0 = await B.page.evaluate(() => state.splats.length);
  await E.page.click("#gps");
  await E.page.waitForTimeout(800);
  check("按 GPS 會說走路會在地上留下一路漆", (await toasts(E.page)).some((t) => t.includes("留下一路漆")), await toasts(E.page));
  for (let i = 1; i <= 4; i++) {
    await E.ctx.setGeolocation({ latitude: walk.latitude, longitude: walk.longitude + i * 0.00006, accuracy: 8 }); // 一步大約 6 公尺
    await E.page.waitForTimeout(1900);
  }
  const walked = await myTrails();
  check(`開 GPS 往前走 4 步（每步 6 公尺），地上留下 ${walked} 個腳印`, startInCampus && walked >= 3, { startInCampus, walked });
  for (let i = 0; i < 3; i++) {
    await E.ctx.setGeolocation({ latitude: walk.latitude + 0.000003 * (i % 2), longitude: walk.longitude + 4 * 0.00006, accuracy: 8 }); // 站著不動（GPS 飄不到 1 公尺）
    await E.page.waitForTimeout(1900);
  }
  const stood = await myTrails();
  check("站著不動就不會一直疊腳印", stood === walked, { walked, stood });
  const bSplats1 = await B.page.evaluate(() => state.splats.length);
  check("別的玩家也即時看到那一路漆", bSplats1 - bSplats0 >= walked, { bSplats0, bSplats1, walked });
  await E.page.screenshot({ path: OUT + "/05b-trail.png" });
  await E.ctx.close();

  // ---- 主持人結束這一局 ----
  const r0 = await A.page.evaluate(() => state.round.id);
  await A.page.click("#host-open");
  await A.page.waitForTimeout(400);
  await A.page.click("#end-round");
  await A.page.waitForSelector("#round-end:not([hidden])", { timeout: 10000 }).catch(() => {});
  check("主持人按結束，跳出結算", await A.page.isVisible("#round-end"));
  check("結算有寫誰贏", /贏了|平手/.test(await A.page.textContent("#round-end-winner")), await A.page.textContent("#round-end-winner"));
  await A.page.screenshot({ path: OUT + "/07-round-end.png" });
  await B.page.waitForSelector("#round-end:not([hidden])", { timeout: 10000 }).catch(() => {});
  check("其他玩家也同時看到結算", await B.page.isVisible("#round-end"));
  await A.page.click("#round-end-close");
  await A.page.waitForTimeout(1500);
  const r1 = await A.page.evaluate(() => state.round.id);
  check(`新的一局開始了（第 ${r0} → ${r1} 局）`, r1 === r0 + 1, { r0, r1 });
  check("新的一局建築都變回白的", (await A.page.evaluate(() => state.states.size)) === 0 && (await paintHeight(A.page, lib.id)) === 0);

  // ---- 電腦版 ----
  const D = await newPlayer(browser, { mobile: false });
  await login(D.page);
  await D.page.click("#help-close");
  await D.page.waitForTimeout(3000);
  await D.page.screenshot({ path: OUT + "/08-desktop.png" });
  check("電腦版也能進", await D.page.isVisible("#hud"));

  // ---- 重新整理會記得自己 ----
  const nameBefore = await B.page.textContent("#me-name");
  await B.page.reload();
  await B.page.waitForSelector("#hud:not([hidden])", { timeout: 20000 }).catch(() => {});
  check("重新整理之後直接進遊戲、還是同一個角色", (await B.page.textContent("#me-name")) === nameBefore && !(await B.page.isVisible("#login")));

  const allErrors = [...A.errors, ...B.errors, ...C.errors, ...D.errors, ...extraErrors.flat()];
  check("整個過程網頁沒有出錯", allErrors.length === 0, allErrors);

  await browser.close();
  const failed = results.filter(([ok]) => !ok).length;
  console.log(failed ? `${failed} FAILED` : `ALL ${results.length} PASSED`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

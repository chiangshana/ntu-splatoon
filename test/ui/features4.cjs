// 12/20 加的四個功能：射程圈、拋物線、建築透視、朝前模式
const { chromium } = require("playwright-core");
require("fs").mkdirSync(__dirname + "/shots", { recursive: true });
const BASE = process.env.BASE || "http://localhost:3000";
const OUT = __dirname + "/shots";
const results = [];
const check = (name, ok, extra) => {
  results.push([ok, name]);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || extra === undefined ? "" : "  → " + JSON.stringify(extra)}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  });
  // 先開一局新的，總圖才是白的
  const cur = await (await fetch(BASE + "/rounds")).json();
  await fetch(BASE + "/admin/round/end", { method: "POST", headers: { "Content-Type": "application/json", "X-Admin-Key": process.env.ADMIN_KEY }, body: JSON.stringify({ roundId: cur.current.id }) });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.grantPermissions(["geolocation"], { origin: BASE });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => m.type() === "error" && !/tile\.openstreetmap|Failed to load resource/.test(m.text()) && errors.push(m.text()));
  page.on("dialog", (d) => d.accept());
  await page.goto(BASE + "/play/");
  await page.waitForSelector("#login:not([hidden])", { timeout: 30000 });
  await page.waitForFunction(() => document.getElementById("guest-name").value.length > 0);
  await page.selectOption("#team-select", "cyan");
  await page.click("#guest-form button[type=submit]");
  await page.waitForFunction(() => state.canvasReady === true, null, { timeout: 20000 });
  await page.click("#help-close");
  const toasts = () => page.$$eval("#toasts .toast", (ts) => ts.map((t) => t.textContent));
  const clearToasts = () => page.evaluate(() => document.querySelectorAll("#toasts .toast").forEach((t) => t.remove()));
  const rangeCount = () => page.evaluate(async () => (await map.getSource("range").getData()).features.length);

  // 總圖南邊 20 公尺的空地
  const spot = await page.evaluate(() => {
    const lib = [...state.buildings.values()].find((b) => b.props.name === "總圖書館");
    const g = lib.feature.geometry;
    const pts = (g.type === "MultiPolygon" ? g.coordinates.flat(2) : g.coordinates.flat());
    const south = Math.min(...pts.map((p) => p[1]));
    return { libId: lib.props.id, lib: lib.center, start: { lng: lib.center[0], lat: south - 20 / 110540 } };
  });
  check("沒開 GPS 的時候沒有射程圈", (await rangeCount()) === 0);

  // ---- 1. 射程圈 ----
  await ctx.setGeolocation({ latitude: spot.start.lat, longitude: spot.start.lng, accuracy: 8 });
  await page.click("#gps");
  await page.waitForFunction(() => state.gpsLastFixAt > 0 && state.position, null, { timeout: 10000 });
  await sleep(1500);
  const radius = await page.evaluate(async () => {
    const f = (await map.getSource("range").getData()).features[0];
    if (!f) return null;
    const [lng, lat] = f.geometry.coordinates[0][0];
    return metersBetween([state.position.lng, state.position.lat], [lng, lat]);
  });
  check(`開 GPS 之後腳下有射程圈（半徑 ${radius?.toFixed(1)} 公尺）`, radius !== null && Math.abs(radius - 45) < 1, radius);
  const markerOff = await page.evaluate(() => {
    const list = [[state.meMarker, state.position], ...[...state.teammates.values()].map((t) => [t.marker, t.marker.getLngLat()])];
    return list.map(([m, at]) => {
      const r = m.getElement().getBoundingClientRect();
      const p = map.project([at.lng, at.lat]);
      return Math.round(Math.hypot(r.left + r.width / 2 - p.x, r.top + r.height / 2 - p.y));
    });
  });
  check(`自己跟隊友的頭像都在對的位置上（${markerOff.length} 個，最多差 ${Math.max(...markerOff)} 像素）`, markerOff.length >= 1 && Math.max(...markerOff) <= 3, markerOff);
  check("提示改成「點腳下那一圈裡面的建築」", (await page.textContent("#hint")).includes("那一圈"), await page.textContent("#hint"));

  // 圈裡面的總圖：點了會有拋物線，落地才塗上去，水花在離自己最近的那面牆
  const aim = (id) =>
    page.evaluate(async (id) => {
      const b = state.buildings.get(id);
      map.jumpTo({ center: [(b.center[0] + state.position.lng) / 2, (b.center[1] + state.position.lat) / 2], zoom: 17.3, pitch: 50, bearing: 0 });
      await new Promise((r) => map.once("idle", r));
      const ground = map.project(b.center);
      for (let dy = 0; dy <= 120; dy += 6) {
        const hit = map.queryRenderedFeatures([ground.x, ground.y - dy], { layers: [...BUILDING_LAYERS, ...GHOST_LAYERS] })[0];
        if (hit?.properties?.id === id) return { x: ground.x, y: ground.y - dy };
      }
      return null;
    }, id);
  const libPt = await aim(spot.libId);
  const splats0 = await page.evaluate(() => state.splats.length);
  await clearToasts();
  await page.touchscreen.tap(libPt.x, libPt.y);
  await sleep(120);
  const ballMid = await page.$$eval("#fx .ball", (b) => b.length);
  const hpMid = await page.evaluate((id) => state.states.get(id)?.hp ?? 0, spot.libId);
  await page.screenshot({ path: OUT + "/f-arc.png" });
  check("點下去先看到一顆漆彈在飛（拋物線），還沒落地前建築還沒塗", ballMid === 1 && hpMid === 0, { ballMid, hpMid });
  await page.waitForFunction((id) => (state.states.get(id)?.hp ?? 0) >= 1, spot.libId, { timeout: 8000 }).catch(() => {});
  const ballAfter = await page.$$eval("#fx .ball", (b) => b.length);
  check("落地之後漆彈不見、總圖塗上 1 層", ballAfter === 0 && (await page.evaluate((id) => state.states.get(id)?.hp ?? 0, spot.libId)) === 1);
  const shotAt = await page.evaluate(async () => {
    const r = await fetch("/map/canvas").then((x) => x.json());
    const mine = r.splatters.filter((s) => s.playerId === state.me.id && s.mode === "SINGLE").pop();
    return mine ? metersBetween([state.position.lng, state.position.lat], [mine.lng, mine.lat]) : null;
  });
  check(`水花在離自己最近的那面牆（離自己 ${shotAt?.toFixed(1)} 公尺，在射程裡）`, shotAt !== null && shotAt <= 45 && shotAt >= 15, shotAt);

  // 圈外面的建築：丟不到
  const far = await page.evaluate(() => {
    const here = state.position;
    const cands = [...state.buildings.values()]
      .filter((b) => b.props.hasRealName && b.props.area > 600)
      .map((b) => ({ id: b.props.id, name: b.props.name, d: metersBetween([here.lng, here.lat], b.center) }))
      .filter((x) => x.d > 130 && x.d < 220)
      .sort((a, b) => a.d - b.d);
    return cands[0];
  });
  const farPt = await aim(far.id);
  await clearToasts();
  const splatsBefore = await page.evaluate(() => state.splats.length);
  await page.touchscreen.tap(farPt.x, farPt.y);
  await sleep(1200);
  check(
    `點射程圈外面的「${far.name}」（${Math.round(far.d)} 公尺）：說太遠、沒有丟出去`,
    (await toasts()).some((t) => t.includes("太遠")) && (await page.evaluate(() => state.splats.length)) === splatsBefore,
    await toasts(),
  );
  await page.click("#bomb");
  await page.touchscreen.tap(farPt.x, farPt.y);
  await sleep(800);
  check("水彈丟到圈外也不行，水彈還留著（還在瞄準）", await page.evaluate(() => state.bombArmed));
  await page.click("#bomb");

  // ---- 3. 建築透視 ----
  await page.click("#xray");
  const op1 = await page.evaluate(() => map.getPaintProperty("bld-white", "fill-extrusion-opacity"));
  await page.screenshot({ path: OUT + "/f-xray.png" });
  await page.click("#xray");
  const op2 = await page.evaluate(() => map.getPaintProperty("bld-white", "fill-extrusion-opacity"));
  check("按 👓 建築變半透明，再按一次變回來", op1 === 0.35 && op2 === 1, { op1, op2 });
  // 自己走進總圖：總圖自己變透明
  await ctx.setGeolocation({ latitude: spot.lib[1], longitude: spot.lib[0], accuracy: 8 });
  await page.waitForFunction((id) => state.ghostIds.includes(id), spot.libId, { timeout: 6000 }).catch(() => {});
  const ghost = await page.evaluate(() => ({ ids: state.ghostIds, filter: JSON.stringify(map.getFilter("bld-white-ghost")) }));
  check("走進總圖：擋住自己的總圖自動變透明", ghost.ids.includes(spot.libId) && ghost.filter.includes(spot.libId), ghost);
  await page.screenshot({ path: OUT + "/f-ghost.png" });
  await ctx.setGeolocation({ latitude: spot.start.lat, longitude: spot.start.lng, accuracy: 8 });
  await page.waitForFunction((id) => !state.ghostIds.includes(id), spot.libId, { timeout: 6000 }).catch(() => {});
  check("走出來之後總圖變回不透明", !(await page.evaluate((id) => state.ghostIds.includes(id), spot.libId)));

  // ---- 4. 朝前模式 ----
  await clearToasts();
  await page.click("#follow");
  await sleep(1200);
  const f1 = await page.evaluate(() => ({ follow: state.follow, on: document.getElementById("follow").classList.contains("on"), top: map.getPadding().top, pitch: map.getPitch() }));
  check("按 🧭 進入朝前模式：自己放在畫面下面、鏡頭斜一點", f1.follow && f1.on && f1.top > 200 && f1.pitch > 58, f1);
  for (let i = 1; i <= 4; i++) {
    await ctx.setGeolocation({ latitude: spot.start.lat, longitude: spot.start.lng + i * 0.00006, accuracy: 8 });
    await sleep(1200);
  }
  await sleep(2500);
  const b1 = await page.evaluate(() => ({ bearing: map.getBearing(), travel: state.travelHeading }));
  check(`往東走，地圖轉成朝東（${b1.bearing.toFixed(0)} 度）`, Math.abs(b1.bearing - 90) < 15, b1);
  const center1 = await page.evaluate(() => {
    const p = map.project([state.position.lng, state.position.lat]);
    return { x: p.x, y: p.y, h: map.getContainer().clientHeight };
  });
  check("自己在畫面中間偏下（前面看得比較多）", Math.abs(center1.x - 195) < 40 && center1.y > center1.h * 0.55, center1);
  await page.screenshot({ path: OUT + "/f-follow.png" });
  // 指南針說朝西
  const evName = await page.evaluate(() => ("ondeviceorientationabsolute" in window ? "deviceorientationabsolute" : "deviceorientation"));
  for (let i = 0; i < 12; i++) {
    await page.evaluate((name) => window.dispatchEvent(new DeviceOrientationEvent(name, { alpha: 90, beta: 0, gamma: 0, absolute: true })), evName);
    await sleep(250);
  }
  const b2 = await page.evaluate(() => map.getBearing());
  check(`手機指南針朝西，地圖跟著轉成朝西（${b2.toFixed(0)} 度）`, Math.abs(((b2 + 360) % 360) - 270) < 15, b2);
  // 自己拖地圖：朝前關掉
  await clearToasts();
  await page.mouse.move(195, 500);
  await page.mouse.down();
  await page.mouse.move(195, 560, { steps: 6 });
  await page.mouse.move(195, 620, { steps: 6 });
  await page.mouse.up();
  await sleep(600);
  check("自己拖地圖，朝前模式就關掉、有講", !(await page.evaluate(() => state.follow)) && (await toasts()).some((t) => t.includes("朝前")), await toasts());
  // 再開一次，按 🗺️ 回到整個校園也會關掉
  await page.click("#follow");
  await sleep(900);
  await page.click("#recenter");
  await sleep(1200);
  const f2 = await page.evaluate(() => ({ follow: state.follow, top: map.getPadding().top }));
  check("按 🗺️ 回到整個校園：朝前關掉、畫面位移拿掉", !f2.follow && f2.top === 0, f2);
  // 關掉 GPS：射程圈不見、點哪裡都能丟
  await page.click("#gps");
  await sleep(500);
  check("關掉 GPS 射程圈就不見（教室模式點哪裡都能丟）", (await rangeCount()) === 0 && !(await page.evaluate(() => rangeOn())));
  check("整個過程網頁沒有出錯", errors.length === 0, errors);
  await browser.close();
  const failed = results.filter(([ok]) => !ok).length;
  console.log(failed ? `${failed} FAILED` : `ALL ${results.length} PASSED`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

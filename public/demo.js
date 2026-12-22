// NTU Splatoon 的 demo 頁面：用一張 2D 地圖，把後端的功能都玩一遍
// 正式的前端（Three.js 那個）還在做，這頁是拿來 demo 跟測後端的
//
// 大概的流程：
// 1. 打開頁面 → boot()：拿地圖大小、畫校園外框、開始倒數這一局
// 2. 登入 → enterGame()：拿格子、地標、技能、道具、交易，接上即時連線（Socket.IO）
// 3. 之後點地圖就走路、按 1～6 放技能；別人做的事情會從即時連線推過來，畫面跟著更新
//
// 登入狀態是一個分頁一份，開兩個分頁、選不同隊登入，就可以自己跟自己對打
// 網址後面有 ?admin=主持人密碼 的話，會多一顆「結束這一局」的按鈕（npm run demo 會印出這個網址）
"use strict";

const M_PER_DEG_LAT = 111320; // 緯度 1 度大約幾公尺
const STEP_METERS = 40; // 走路時每一步走多遠；後端不會把 50 公尺內的移動當成 GPS 亂跳
const STEP_MS = 250; // 每一步隔多久（毫秒）
const ICONS = { TOWER: "🗼", BUILDING: "🏛️", SHRINE: "⛩️", CONVENIENCE_STORE: "🏪", RESTAURANT: "🍱", WATER_FOUNTAIN: "🚰" };
const SUPPLY_NAMES = { CONVENIENCE_STORE: "便利商店", RESTAURANT: "餐廳", WATER_FOUNTAIN: "飲水機" };
const HINT_SPAWN = "先在虛線的校園範圍裡點一下，選你的出生點";
const HINT_WALK = "點地圖就會走過去，一路塗色。按 1～6 或點下面的技能來瞄準";
const HINT_GPS = "GPS 定位中，人走到哪就塗到哪。點下面的技能可以瞄準";
const HINT_GPS_ONLY = "現在是正式模式，只能用 GPS 玩：按「📍 用 GPS 定位」開始";

// 沒在瞄準的時候，下面那行提示要寫什麼
const idleHint = () => {
  if (state.gpsWatch !== null) return HINT_GPS;
  if (state.playMode === "gps") return HINT_GPS_ONLY;
  return state.position ? HINT_WALK : HINT_SPAWN;
};

// 整個頁面現在的狀態都放這裡
const state = {
  token: null, // 登入之後拿到的通行證
  me: null, // 自己的資料（暱稱、隊伍、墨水）
  grid: null, // 地圖的方格長怎樣
  teams: new Map(), // 隊伍 id → { name, color }
  cells: new Map(), // id → { rect, ownerTeamId, shieldUntil, visible }
  abilities: [],
  position: null, // 自己的位置（經緯度）
  lastDir: { x: 0, z: -1 },
  aiming: null, // 正在瞄準的技能
  pickingShield: false, // 正在選要加護盾的格子
  walkTimer: null,
  gpsWatch: null, // 用 GPS 定位的時候，watchPosition 的編號
  gpsFirstFix: false, // 開 GPS 之後拿到第一個位置了沒（第一次要把地圖移過去）
  wakeLock: null, // 叫手機螢幕不要自己暗掉的那個東西，GPS 關掉的時候要還回去
  catalog: new Map(), // 所有道具：code → { name, description, tradable }
  items: [], // 自己背包裡的道具
  socket: null, // 即時連線
  round: null, // 現在這一局：{ id, startedAt, endsAt }
  clockOffset: 0, // 伺服器的時鐘比這台電腦快幾毫秒，倒數用伺服器的時間才準
  playMode: "test", // 後端說現在是測試模式（test，可以點地圖走路）還是正式模式（gps，只能用 GPS）
};

// 主持人密碼：從網址的 ?admin=… 拿，拿到之後存在這個分頁裡，再把它從網址上拿掉，免得分享螢幕的時候被看到
const adminKey = (() => {
  const params = new URLSearchParams(location.search);
  const fromUrl = params.get("admin");
  try {
    if (fromUrl) {
      sessionStorage.setItem("adminKey", fromUrl);
      history.replaceState(null, "", location.pathname);
    }
    return fromUrl ?? sessionStorage.getItem("adminKey");
  } catch {
    return fromUrl;
  }
})();

const TRADE_STATUS = { PENDING: "等對方回覆", ACCEPTED: "成交", REJECTED: "被拒絕", CANCELLED: "取消了" };
const itemName = (code) => state.catalog.get(code)?.name ?? code;

const $ = (id) => document.getElementById(id);

// ---- 地圖（用 Leaflet 這個套件畫的，底圖是 OpenStreetMap） ----

const map = L.map("map", { preferCanvas: true, zoomSnap: 0.5 });
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
}).addTo(map);
// 地圖上分好幾層，像疊透明片一樣，每一層可以分開清掉重畫
const cellLayer = L.layerGroup().addTo(map); // 格子
const landmarkLayer = L.layerGroup().addTo(map); // 地標的圖示
const fxLayer = L.layerGroup().addTo(map); // 技能特效
const aimLayer = L.layerGroup().addTo(map); // 瞄準的預覽
let playerMarker = null; // 自己的那個圓點

// ---- 小工具 ----

// 登入的通行證存在這個分頁裡（sessionStorage），重新整理不用再登入，關掉分頁就沒了
function saveToken(token) {
  try {
    if (token) sessionStorage.setItem("token", token);
    else sessionStorage.removeItem("token");
  } catch {
    // 無痕模式之類的存不了，就每次重新登入
  }
}

function loadToken() {
  try {
    return sessionStorage.getItem("token");
  } catch {
    return null;
  }
}

// 叫後端的 API。成功回傳 JSON，失敗就丟出錯誤（訊息是後端給的中文）
async function api(method, path, body, extraHeaders = {}) {
  const headers = { "Content-Type": "application/json", ...extraHeaders };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(json?.error?.message ?? `伺服器回傳 ${res.status}`), { code: json?.error?.code });
  return json;
}

// 用即時連線送事件給後端，後端處理完會回 { ok, data } 或 { ok, error }（跟 API 一樣的格式）
// 10 秒都沒回就當成失敗
function emit(event, body) {
  return new Promise((resolve) => {
    if (!state.socket?.connected) {
      resolve({ ok: false, error: { message: "即時連線還沒連上，等一下再試" } });
      return;
    }
    state.socket.timeout(10_000).emit(event, body, (err, res) => {
      resolve(err ? { ok: false, error: { message: "伺服器沒有回應" } } : res);
    });
  });
}

// 做一個 HTML 元素，例如 el("li", "文字", "class 名字")
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, onClick, className) {
  const b = el("button", text, className);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

// 在右邊「動態」加一行，kind 決定顏色：info 一般、good 綠、warn 黃、error 紅
function log(text, kind = "info") {
  const time = new Date().toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  $("log").prepend(el("li", `${time}　${text}`, kind));
  while ($("log").children.length > 60) $("log").lastChild.remove();
}

const hint = (text) => {
  $("hint").textContent = text;
};
const teamName = (id) => state.teams.get(id)?.name ?? id;
const myColor = () => state.me?.team.color ?? "#6b7280";

// ---- 座標，跟後端 src/domain/geo.ts 一樣的算法：x 往東、z 往南，單位公尺 ----

const mPerLng = () => M_PER_DEG_LAT * Math.cos((state.grid.originLat * Math.PI) / 180);
const toLocal = (p) => ({ x: (p.lng - state.grid.originLng) * mPerLng(), z: (state.grid.originLat - p.lat) * M_PER_DEG_LAT });
const fromLocal = (p) => ({ lat: state.grid.originLat - p.z / M_PER_DEG_LAT, lng: state.grid.originLng + p.x / mPerLng() });
const toLatLng = (p) => [p.lat, p.lng];

function cellIdAt(latlng) {
  const p = toLocal(latlng);
  const size = state.grid.cellSizeMeters;
  return `r${Math.floor(p.z / size)}c${Math.floor(p.x / size)}`;
}

// ---- 格子 ----

// 一格要畫成什麼樣子：迷霧裡是灰的、有隊伍就塗隊伍的顏色、有護盾的框是橘色粗框
function cellStyle(c) {
  if (!c.visible) return { color: "#6b7280", weight: 0.5, fillColor: "#374151", fillOpacity: 0.35 };
  const team = c.ownerTeamId ? state.teams.get(c.ownerTeamId) : null;
  const shielded = c.shieldUntil && new Date(c.shieldUntil) > new Date();
  return {
    color: shielded ? "#f59e0b" : team ? team.color : "#9ca3af",
    weight: shielded ? 3 : 0.6,
    fillColor: team ? team.color : "#ffffff",
    fillOpacity: team ? 0.5 : 0.08,
  };
}

// 跟後端拿全部的格子，整張重畫
async function loadCells() {
  const { cells } = await api("GET", "/map/cells");
  const size = state.grid.cellSizeMeters;
  cellLayer.clearLayers();
  state.cells.clear();
  for (const c of cells) {
    const nw = fromLocal({ x: c.col * size, z: c.row * size });
    const se = fromLocal({ x: (c.col + 1) * size, z: (c.row + 1) * size });
    const cell = { ownerTeamId: c.ownerTeamId, shieldUntil: c.shieldUntil, visible: c.visible };
    cell.rect = L.rectangle([[se.lat, nw.lng], [nw.lat, se.lng]], { ...cellStyle(cell), interactive: false }).addTo(cellLayer);
    state.cells.set(c.id, cell);
  }
}

// 即時連線推來的 cells:updated、cells:revealed，意思都是「你們隊看得到的這幾格，現在長這樣」
function applyCells(list) {
  for (const u of list) {
    const c = state.cells.get(u.id);
    if (!c) continue;
    Object.assign(c, { ownerTeamId: u.ownerTeamId, shieldUntil: u.shieldUntil, visible: true });
    c.rect.setStyle(cellStyle(c));
  }
}

// 護盾會過期，定時重畫一次
function restyleCells() {
  for (const c of state.cells.values()) c.rect.setStyle(cellStyle(c));
}

// ---- 地標 ----

function describeLandmark(l) {
  if (l.type === "TOWER") return `高塔：你們隊佔到這一格，就看得到周圍 ${l.revealRadius} 公尺`;
  if (l.type === "SUPPLY") return `補給點（${SUPPLY_NAMES[l.supplyKind]}）：走到 30 公尺內可以補墨水`;
  if (l.type === "SHRINE") return "神廟：你已經找到了";
  return "建築";
}

function landmarkPopup(l) {
  const box = el("div", undefined, "popup");
  box.append(el("strong", l.name), el("p", describeLandmark(l)));
  const actions = el("div", undefined, "actions");
  actions.append(
    button("走到這裡", () => {
      map.closePopup();
      walkTo({ lat: l.lat, lng: l.lng });
    }),
  );
  if (l.type === "SUPPLY") actions.append(button("補給", () => supply(l)));
  box.append(actions);
  return box;
}

async function loadLandmarks() {
  const { landmarks } = await api("GET", "/map/landmarks");
  landmarkLayer.clearLayers();
  for (const l of landmarks) {
    const icon = L.divIcon({ className: "landmark", html: ICONS[l.supplyKind ?? l.type] ?? "📍", iconSize: [28, 28] });
    L.marker([l.lat, l.lng], { icon, title: l.name }).bindPopup(() => landmarkPopup(l)).addTo(landmarkLayer);
  }
}

async function supply(l) {
  try {
    const r = await api("POST", `/landmarks/${l.id}/supply`);
    setInk(r.ink);
    log(`在「${l.name}」補了 ${r.added} 墨水`, "good");
  } catch (err) {
    log(err.message, "error");
  }
}

// ---- 自己的位置、走路 ----

function setPosition(p) {
  state.position = p;
  if (playerMarker) playerMarker.setLatLng(toLatLng(p));
  else {
    playerMarker = L.circleMarker(toLatLng(p), {
      radius: 9,
      weight: 3,
      color: "#ffffff",
      fillColor: myColor(),
      fillOpacity: 1,
      interactive: false,
    }).addTo(map);
  }
}

function stopWalking() {
  clearInterval(state.walkTimer);
  state.walkTimer = null;
}

// 一步一步走過去，每一步都回報一次位置，所以會一路塗色
function walkTo(target) {
  stopWalking();
  // 正式模式只能用 GPS（地標彈出來的「走到這裡」也一樣）
  if (state.playMode === "gps") {
    log("現在是正式模式，只能用 GPS 定位，不能點地圖走路", "error");
    return;
  }
  if (!state.position) {
    sendLocation(target); // 第一次點是選出生點，直接過去
    return;
  }
  const from = toLocal(state.position);
  const to = toLocal(target);
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / STEP_METERS));
  let i = 0;
  state.walkTimer = setInterval(() => {
    i += 1;
    const t = i / steps;
    sendLocation(fromLocal({ x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t }));
    if (i >= steps) stopWalking();
  }, STEP_MS);
}

// accuracy 是 GPS 誤差（公尺）；在地圖上點的位置是準的，就當 5 公尺
// source 是位置從哪來的：點地圖走路是 manual、手機 GPS 是 gps（正式模式的後端只收 gps）
async function sendLocation(p, accuracy = 5, source = "manual") {
  setPosition(p);
  const res = await emit("location:update", { lat: p.lat, lng: p.lng, accuracy, source });
  if (!res.ok) {
    stopWalking();
    log(res.error.message, "error");
    return;
  }
  const d = res.data;
  if (!d.accepted) {
    if (d.reason === "TOO_FAST") {
      // 後端會把這次的位置記下來，下一次就從這裡開始算，所以不用做什麼
      log(state.gpsWatch !== null ? "GPS 一下子跳太遠，這次不算（防 GPS 亂跳），下一次定位就會恢復" : "一下子移動太遠，這一步不算（防 GPS 亂跳），再點一次就好");
    }
    if (d.reason === "INACCURATE") hint(`GPS 誤差太大（${Math.round(accuracy)} 公尺），這次的位置不算。到空曠一點的地方試試`);
    return;
  }
  setInk(d.ink);
  if (state.aiming || state.pickingShield) return;
  hint(d.cellId === null ? "這裡不在遊戲範圍裡，走回虛線裡面才能塗色" : idleHint());
}

// ---- 用真的 GPS ----

// 拿著手機走路的時候，人走到畫面邊邊就把地圖移過去，不用一直自己拖
function followMe(p) {
  const here = toLatLng(p);
  if (!state.gpsFirstFix) {
    state.gpsFirstFix = true;
    map.setView(here, Math.max(map.getZoom(), 17));
  } else if (!map.getBounds().pad(-0.25).contains(here)) {
    map.panTo(here);
  }
}

// 手機螢幕暗掉的話瀏覽器就拿不到 GPS 了，所以開著 GPS 的時候叫螢幕不要自己暗掉
// 不是每支手機都支援（太舊的 iPhone 沒有），不支援就算了，只是要自己記得不要讓螢幕關掉
async function keepScreenOn() {
  if (state.gpsWatch === null || state.wakeLock || !navigator.wakeLock) return;
  try {
    state.wakeLock = await navigator.wakeLock.request("screen");
    state.wakeLock.addEventListener("release", () => {
      state.wakeLock = null;
    });
  } catch {
    // 省電模式之類的會拒絕，沒關係
  }
}

// 切到別的 App 再切回來的時候，手機會自己取消「螢幕不要暗掉」，要再要一次
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") keepScreenOn();
});

function stopGps() {
  if (state.gpsWatch === null) return;
  navigator.geolocation.clearWatch(state.gpsWatch);
  state.gpsWatch = null;
  state.wakeLock?.release().catch(() => {});
  state.wakeLock = null;
  $("gps").classList.remove("on");
  $("gps").textContent = "📍 用 GPS 定位";
}

function toggleGps() {
  if (state.gpsWatch !== null) {
    stopGps();
    log("關掉 GPS 了，點地圖可以繼續走");
    if (!state.aiming && !state.pickingShield) hint(idleHint());
    return;
  }
  // 瀏覽器只有在 https 或 localhost 才會給定位
  if (!window.isSecureContext || !navigator.geolocation) {
    log("瀏覽器只有在 https 或這台電腦自己（localhost）才給 GPS。手機要用的話，後端要放到有 https 的網址", "error");
    return;
  }
  stopWalking();
  cancelModes();
  state.gpsFirstFix = false;
  state.gpsWatch = navigator.geolocation.watchPosition(
    (pos) => {
      const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      followMe(p);
      sendLocation(p, pos.coords.accuracy, "gps");
    },
    (err) => {
      // 手機給的錯誤訊息常常是空的或是英文，自己翻成看得懂的
      const why = {
        [err.PERMISSION_DENIED]: "你沒有允許這個網頁用定位。要到瀏覽器（或手機的隱私權設定）把定位打開，再按一次 GPS",
        [err.POSITION_UNAVAILABLE]: "暫時拿不到位置，到空曠一點的地方，或確認手機的定位有打開",
        [err.TIMEOUT]: "等了 15 秒還拿不到位置，GPS 會繼續試",
      }[err.code];
      log(`拿不到 GPS：${why ?? err.message}`, "error");
      if (err.code === err.PERMISSION_DENIED) stopGps();
    },
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 },
  );
  $("gps").classList.add("on");
  $("gps").textContent = "📍 GPS 定位中（再按一次關掉）";
  log("開始用 GPS 定位，走到校園裡就會塗色。地圖會跟著你走；手機支援的話，開著 GPS 的時候螢幕也不會自己暗掉", "good");
  keepScreenOn();
}

// 墨水會自己慢慢回，定時跟後端拿一次
async function refreshInk() {
  if (!state.me) return;
  try {
    setInk((await api("GET", "/players/me")).ink);
  } catch {
    // 下一輪再拿
  }
}

function setInk(ink) {
  state.me.ink = ink;
  $("ink-fill").style.width = `${Math.round((ink / state.me.maxInk) * 100)}%`;
  $("ink-text").textContent = `墨水 ${ink} / ${state.me.maxInk}`;
}

// ---- 技能 ----

function abilityDescription(a) {
  const area = a.hit.shape === "LINE" ? `一條線（寬約 ${Math.max(a.hit.halfWidth * 2, 1)} 公尺）` : `終點半徑 ${a.hit.radius} 公尺`;
  const effect =
    a.effect.kind === "SHIELD"
      ? `幫自己隊的格子加 ${a.effect.durationSec / 60} 分鐘護盾`
      : a.effect.breakShield
        ? "塗色，可以打破護盾"
        : "塗色";
  return `${a.aim === "ZONE" ? "圓圈瞄準" : "箭頭瞄準"}，射程 ${a.minRange}～${a.range} 公尺，打到${area}，${effect}`;
}

async function loadAbilities() {
  const { abilities } = await api("GET", "/abilities");
  state.abilities = abilities;
  $("abilities").replaceChildren(
    ...abilities.map((a, i) => {
      const b = button("", () => toggleAim(a), "ability");
      b.dataset.id = a.id;
      b.title = abilityDescription(a);
      b.append(el("span", String(i + 1), "key"), el("span", a.name, "name"), el("span", `${a.inkCost} 墨水 · 冷卻 ${a.cooldownSec} 秒`, "meta"), el("span", "", "cd"));
      return b;
    }),
  );
  tickCooldowns();
}

function tickCooldowns() {
  const now = Date.now();
  for (const b of $("abilities").children) {
    const a = state.abilities.find((x) => x.id === b.dataset.id);
    const left = a?.readyAt ? Math.ceil((new Date(a.readyAt).getTime() - now) / 1000) : 0;
    b.querySelector(".cd").textContent = left > 0 ? `${left} 秒` : "";
    b.classList.toggle("cooling", left > 0);
    b.classList.toggle("active", state.aiming?.id === a?.id);
  }
}

function toggleAim(a) {
  if (state.aiming?.id === a.id) {
    cancelModes();
    return;
  }
  if (!state.position) {
    log("先點地圖選出生點", "error");
    return;
  }
  cancelModes();
  state.aiming = a;
  map.getContainer().classList.add("aiming");
  hint(`瞄準「${a.name}」：移動滑鼠，點一下放出去。Esc 或右鍵取消。${abilityDescription(a)}`);
  tickCooldowns();
}

function cancelModes() {
  state.aiming = null;
  state.pickingShield = false;
  aimLayer.clearLayers();
  map.getContainer().classList.remove("aiming");
  hint(idleHint());
  tickCooldowns();
}

// 跟那個 Three.js repo 的 AimController 一樣：比 minRange 近算無效，超過 range 就縮回 range
function aimAt(a, latlng) {
  const origin = toLocal(state.position);
  const m = toLocal(latlng);
  const dx = m.x - origin.x;
  const dz = m.z - origin.z;
  const raw = Math.hypot(dx, dz);
  if (raw > 1e-6) state.lastDir = { x: dx / raw, z: dz / raw };
  const distance = Math.min(Math.max(raw, a.minRange), a.range);
  return { origin, direction: state.lastDir, distance, valid: raw >= a.minRange };
}

// 技能打到的範圍，畫成地圖上的圖形；瞄準預覽跟別人放的技能都用這個畫
function footprint(a, origin, direction, distance, style) {
  const end = { x: origin.x + direction.x * distance, z: origin.z + direction.z * distance };
  if (a.hit.shape === "LINE") {
    const w = Math.max(a.hit.halfWidth, 3);
    const px = -direction.z * w;
    const pz = direction.x * w;
    const corners = [
      { x: origin.x + px, z: origin.z + pz },
      { x: end.x + px, z: end.z + pz },
      { x: end.x - px, z: end.z - pz },
      { x: origin.x - px, z: origin.z - pz },
    ];
    return [L.polygon(corners.map((p) => toLatLng(fromLocal(p))), { ...style, interactive: false })];
  }
  return [
    L.polyline([toLatLng(fromLocal(origin)), toLatLng(fromLocal(end))], { color: style.color, weight: 2, dashArray: "4 6", interactive: false }),
    L.circle(toLatLng(fromLocal(end)), { ...style, radius: a.hit.radius, interactive: false }),
  ];
}

function drawAim(latlng) {
  const a = state.aiming;
  const aim = aimAt(a, latlng);
  const color = aim.valid ? myColor() : "#dc2626";
  aimLayer.clearLayers();
  L.circle(toLatLng(state.position), { radius: a.range, color: "#111827", weight: 1, dashArray: "2 6", fill: false, interactive: false }).addTo(aimLayer);
  for (const layer of footprint(a, aim.origin, aim.direction, aim.distance, { color, weight: 2, fillColor: color, fillOpacity: 0.25 })) {
    layer.addTo(aimLayer);
  }
}

async function castAt(a, latlng) {
  const aim = aimAt(a, latlng);
  if (!aim.valid) {
    log(`太近了，「${a.name}」至少要放到 ${a.minRange} 公尺外`, "error");
    return;
  }
  cancelModes();
  const res = await emit("ability:cast", { ability: a.id, direction: aim.direction, distance: aim.distance });
  if (!res.ok) {
    log(res.error.message, "error");
    return;
  }
  a.readyAt = res.data.readyAt;
  setInk(res.data.ink);
  const verb = a.effect.kind === "SHIELD" ? "加了護盾" : "塗到";
  log(`✨ ${a.name}：打到 ${res.data.cellIds.length} 格，${verb} ${res.data.affected.length} 格`, "good");
}

// 收到 ability:cast：播一個 2D 的「特效」，正式前端這裡會換成 Three.js 的技能
function showCast(cast) {
  const a = state.abilities.find((x) => x.id === cast.ability);
  if (!a) return;
  const color = state.teams.get(cast.teamId)?.color ?? "#6b7280";
  const layers = footprint(a, cast.origin, cast.direction, cast.distance, { color, weight: 2, fillColor: color, fillOpacity: 0.45 });
  for (const layer of layers) layer.addTo(fxLayer);
  setTimeout(() => layers.forEach((layer) => fxLayer.removeLayer(layer)), 1500);
  if (cast.playerId !== state.me.id) {
    log(`${teamName(cast.teamId)}有人放了「${a.name}」`, cast.teamId === state.me.teamId ? "info" : "warn");
  }
}

// ---- 道具 ----

async function loadItems() {
  const { items } = await api("GET", "/inventory");
  state.items = items;
  renderTradeChoices();
  if (items.length === 0) {
    $("items").replaceChildren(el("p", "還沒有道具，去找找看藏起來的神廟吧", "empty"));
    return;
  }
  $("items").replaceChildren(
    ...items.map((it) => {
      const row = el("div", undefined, "item");
      row.title = it.description;
      row.append(el("span", `${it.name} × ${it.quantity}`), button("使用", () => useItem(it)));
      return row;
    }),
  );
}

async function useItem(it) {
  if (it.code === "SHIELD") {
    cancelModes();
    state.pickingShield = true;
    map.getContainer().classList.add("aiming");
    hint("點一格自己隊的格子加護盾，Esc 或右鍵取消");
    return;
  }
  try {
    await api("POST", `/inventory/${it.code}/use`, {});
    log(`用了「${it.name}」`, "good");
    const me = await api("GET", "/players/me");
    setInk(me.ink);
    await loadItems();
  } catch (err) {
    log(err.message, "error");
  }
}

async function shieldAt(latlng) {
  const cellId = cellIdAt(latlng);
  cancelModes();
  try {
    await api("POST", "/inventory/SHIELD/use", { cellId });
    log(`幫 ${cellId} 加了護盾`, "good");
    await loadItems();
  } catch (err) {
    log(err.message, "error");
  }
}

// ---- 交易（一次只換一個道具，比較好操作） ----

function option(value, text) {
  const o = el("option", text);
  o.value = value;
  return o;
}

function renderTradeChoices() {
  const tradable = [...state.catalog.values()].filter((it) => it.tradable);
  $("trade-give").replaceChildren(
    option("", "（不給東西）"),
    ...state.items.filter((it) => it.tradable).map((it) => option(it.code, `${it.name}（有 ${it.quantity} 個）`)),
  );
  $("trade-want").replaceChildren(option("", "（不要東西）"), ...tradable.map((it) => option(it.code, it.name)));
}

function describeTrade(t) {
  const list = (lines) => lines.map((l) => `${itemName(l.code)}×${l.quantity}`).join("、");
  const mine = t.fromId === state.me.id;
  const give = t.offer.give.length ? `給 ${list(t.offer.give)}` : "不給東西";
  const want = t.offer.want.length ? `想要 ${list(t.offer.want)}` : "不要東西";
  return `${mine ? `你 → ${t.to.nickname}` : `${t.from.nickname} → 你`}：${give}，${want}（${TRADE_STATUS[t.status]}）`;
}

async function loadTrades() {
  const { trades } = await api("GET", "/trades");
  if (trades.length === 0) {
    $("trades").replaceChildren(el("li", "還沒有交易。在上面填對方的暱稱，就可以送東西或換東西"));
    return;
  }
  $("trades").replaceChildren(
    ...trades.slice(0, 6).map((t) => {
      const li = el("li");
      li.append(el("span", describeTrade(t)));
      if (t.status === "PENDING") {
        const actions = el("div", undefined, "actions");
        if (t.toId === state.me.id) actions.append(button("接受", () => answerTrade(t, "accept")), button("拒絕", () => answerTrade(t, "reject")));
        else actions.append(button("取消", () => answerTrade(t, "cancel")));
        li.append(actions);
      }
      return li;
    }),
  );
}

async function answerTrade(t, action) {
  try {
    await api("POST", `/trades/${t.id}/${action}`);
    // 成交的話兩邊都會收到 trade:updated，在那裡講就好
    if (action !== "accept") log(action === "reject" ? "拒絕了這筆交易" : "取消了這筆交易");
  } catch (err) {
    log(err.message, "error");
  }
  await Promise.all([loadTrades(), loadItems()]);
}

$("trade-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const formEl = e.currentTarget; // await 之後 e.currentTarget 會變成 null，先存起來
  const form = new FormData(formEl);
  const line = (code) => (code ? [{ code, quantity: 1 }] : []);
  try {
    await api("POST", "/trades", { toNickname: form.get("to"), give: line(form.get("give")), want: line(form.get("want")) });
    log(`送出交易給 ${form.get("to")}，等對方回覆`, "good");
    formEl.reset();
  } catch (err) {
    log(err.message, "error");
  }
  await loadTrades();
});

// ---- 記分板、排行榜 ----

async function refreshScore() {
  refreshLeaderboard();
  try {
    const s = await api("GET", "/map/score");
    $("score").replaceChildren(
      ...s.teams.map((t) => {
        const chip = el("span", `${t.name} ${t.cells}`, "chip");
        chip.style.setProperty("--team", t.color);
        return chip;
      }),
      el("span", `／共 ${s.totalCells} 格`, "total"),
    );
  } catch {
    // 下一輪再更新
  }
}

async function refreshLeaderboard() {
  try {
    const { players } = await api("GET", "/map/leaderboard");
    if (players.length === 0) {
      $("leaderboard").replaceChildren(el("li", "還沒有人塗色"));
      return;
    }
    $("leaderboard").replaceChildren(
      ...players.slice(0, 5).map((p, i) => {
        const li = el("li");
        const dot = el("span", undefined, "dot");
        dot.style.setProperty("--team", state.teams.get(p.teamId)?.color ?? "#9ca3af");
        li.append(el("span", `${i + 1}.`), dot, el("span", p.nickname), el("span", `${p.cells} 格`, "cells"));
        return li;
      }),
    );
  } catch {
    // 下一輪再更新
  }
}

// 格子一直在變的時候不要每次都去拿記分板，等 0.4 秒沒新變化再拿一次就好
let scoreTimer = null;
function scheduleScore() {
  clearTimeout(scoreTimer);
  scoreTimer = setTimeout(refreshScore, 400);
}

// ---- 一局一局 ----

// 「紅隊 30 格、藍隊 25 格」這種字
const teamCellsText = (teams) => teams.map((t) => `${t.name} ${t.cells} 格`).join("、");
const winnerText = (result) => (result.winnerTeamId ? `${teamName(result.winnerTeamId)}贏了！` : "平手！");

// 跟後端拿現在第幾局、幾點結束，順便把上一局的結果寫在排行榜下面
async function loadRounds() {
  try {
    const r = await api("GET", "/rounds");
    state.round = r.current;
    state.clockOffset = new Date(r.now).getTime() - Date.now();
    const last = r.history[0];
    $("last-round").textContent = last?.result ? `上一局（第 ${last.id} 局）：${teamCellsText(last.result.teams)}，${winnerText(last.result)}` : "";
    tickRound();
  } catch {
    // 下一輪再拿
  }
}

// 上面那條的倒數，每 0.25 秒更新一次
function tickRound() {
  const r = state.round;
  if (!r) {
    $("round").textContent = "";
    return;
  }
  if (!r.endsAt) {
    $("round").textContent = `第 ${r.id} 局（不限時間）`;
    return;
  }
  const left = Math.max(0, new Date(r.endsAt).getTime() - (Date.now() + state.clockOffset));
  const min = Math.floor(left / 60_000);
  const sec = Math.floor(left / 1000) % 60;
  $("round").textContent = left > 0 ? `第 ${r.id} 局・剩 ${min}:${String(sec).padStart(2, "0")}` : `第 ${r.id} 局・結算中…`;
  $("round").classList.toggle("ending", left < 60_000);
}

// 收到 round:ended：跳出結算卡，然後整個畫面重新拿一次（地圖清空了、墨水補滿了、道具清空了）
async function onRoundEnded(p) {
  const { round, next } = p;
  const result = round.result;
  state.round = next;
  tickRound();

  $("round-end-title").textContent = `第 ${round.id} 局結束！`;
  $("round-end-winner").textContent = winnerText(result);
  $("round-end-teams").replaceChildren(
    ...result.teams.map((t) => {
      const li = el("li");
      li.style.setProperty("--team", t.color);
      li.append(el("span", t.name), el("span", `${t.cells} 格`));
      return li;
    }),
  );
  $("round-end-mvp").replaceChildren(
    ...(result.mvp.length ? result.mvp.map((m) => el("li", `${m.nickname}（${teamName(m.teamId)}）${m.cells} 格`)) : [el("li", "這局沒有人塗色")]),
  );
  $("round-end").hidden = false;
  log(`🏁 第 ${round.id} 局結束：${teamCellsText(result.teams)}，${winnerText(result)}第 ${next.id} 局開始了`, "warn");

  cancelModes();
  stopWalking();
  await Promise.all([loadCells(), loadLandmarks(), loadItems(), loadTrades(), loadAbilities(), refreshInk(), loadRounds()]);
  refreshScore();
}

// 主持人按「結束這一局」
async function endRoundNow() {
  if (!state.round || !confirm(`確定要現在結束第 ${state.round.id} 局嗎？會直接結算，然後地圖清空、開下一局`)) return;
  try {
    // 帶上要結束第幾局，不小心按兩次也只會結束這一局
    await api("POST", "/admin/round/end", { roundId: state.round.id }, { "X-Admin-Key": adminKey });
  } catch (err) {
    log(err.message, "error");
  }
}

// ---- 即時連線（Socket.IO）：後端有事情會主動推過來，下面每個 socket.on 就是「收到這種事情要做什麼」 ----

function connectSocket() {
  const socket = io({ auth: { token: state.token } });
  socket.on("connect", () => log("即時連線連上了"));
  socket.on("disconnect", () => log("即時連線斷了，重新連線中…", "error"));
  socket.on("connect_error", (err) => log(`即時連線失敗：${err.message}`, "error"));
  socket.on("cells:updated", (p) => {
    applyCells(p.cells);
    scheduleScore();
  });
  socket.on("cells:revealed", (p) => applyCells(p.cells));
  socket.on("ability:cast", showCast);
  socket.on("shrine:found", (p) => {
    log(`⛩️ 找到神廟「${p.name}」，拿到道具了！`, "good");
    loadItems();
    loadLandmarks();
  });
  socket.on("trade:incoming", () => {
    log("有人想跟你交易，看一下下面的「交易」", "warn");
    loadTrades();
  });
  socket.on("trade:updated", (p) => {
    if (p.status === "ACCEPTED") log("有一筆交易成交了，背包更新了", "good");
    loadTrades();
    loadItems();
  });
  socket.on("round:ended", onRoundEnded);
  state.socket = socket;
}

// ---- 滑鼠、鍵盤、按鈕 ----

map.on("mousemove", (e) => {
  if (state.aiming) drawAim(e.latlng);
});

// 點地圖：瞄準中就放技能、選護盾中就加護盾、開著 GPS 就不給點，不然就是走過去
map.on("click", (e) => {
  if (!state.me) return;
  if (state.aiming) castAt(state.aiming, e.latlng);
  else if (state.pickingShield) shieldAt(e.latlng);
  else if (state.gpsWatch !== null) log("GPS 開著的時候位置跟著 GPS 走，要點地圖走路的話先關掉 GPS");
  else walkTo({ lat: e.latlng.lat, lng: e.latlng.lng }); // 正式模式的話 walkTo 會擋下來
});

$("gps").addEventListener("click", toggleGps);
$("end-round").addEventListener("click", endRoundNow);
$("round-end-close").addEventListener("click", () => {
  $("round-end").hidden = true;
});

map.on("contextmenu", cancelModes);

// 鍵盤：Esc 取消瞄準，1～6 選技能（在輸入框打字的時候不算）
document.addEventListener("keydown", (e) => {
  if (!state.me || e.target instanceof HTMLInputElement) return;
  if (e.key === "Escape") cancelModes();
  const n = Number(e.key);
  if (n >= 1 && n <= state.abilities.length) toggleAim(state.abilities[n - 1]);
});

$("logout").addEventListener("click", () => {
  saveToken(null);
  location.reload();
});

$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = new FormData(e.currentTarget);
  $("login-error").textContent = "";
  try {
    const r = await api("POST", "/auth/login", {
      nickname: form.get("nickname"),
      password: form.get("password"),
      teamId: form.get("teamId"),
    });
    state.token = r.token;
    saveToken(r.token);
    await enterGame();
    log(r.created ? `註冊好了，歡迎加入${teamName(r.player.teamId)}！` : "登入成功", "good");
  } catch (err) {
    $("login-error").textContent = err.message;
  }
});

// ---- 開始 ----

// 登入成功之後：拿自己的資料、把畫面上要登入才有的東西打開、拿地圖上的一切，最後接上即時連線
async function enterGame() {
  state.me = await api("GET", "/players/me");
  $("login").hidden = true;
  $("logout").hidden = false;
  $("ink").hidden = false;
  const { amount, everySec } = state.me.inkRegen;
  $("ink").title = amount > 0 ? `墨水每 ${everySec} 秒自己回 ${amount}，滿了就不回` : "墨水不會自己回，要去補給點補";
  $("me").textContent = `${state.me.nickname}（${state.me.team.name}）`;
  $("me").style.setProperty("--team", state.me.team.color);
  setInk(state.me.ink);
  $("gps").hidden = false;
  $("end-round").hidden = !adminKey; // 網址有帶主持人密碼才顯示
  $("trade-section").hidden = false;
  const { items: catalog } = await api("GET", "/items");
  for (const it of catalog) state.catalog.set(it.code, it);
  await Promise.all([loadCells(), loadLandmarks(), loadAbilities(), loadItems(), loadTrades()]);
  if (state.me.lastLat != null) setPosition({ lat: state.me.lastLat, lng: state.me.lastLng });
  hint(idleHint());
  connectSocket();
}

// 一打開頁面就跑：拿地圖大小跟隊伍、畫校園外框、開始定時更新；之前登入過的話直接進遊戲
async function boot() {
  const { campus, teams, playMode } = await api("GET", "/map/grid");
  state.grid = campus;
  state.playMode = playMode ?? "test";
  for (const t of teams) state.teams.set(t.id, t);
  // 隊伍選單：第一個是「隨機分派」，後端會幫你挑現在人最少的那隊
  $("team-select").replaceChildren(
    option("random", "🎲 隨機分派（人少的隊優先）"),
    ...teams.map((t) => option(t.id, t.name)),
  );

  const boundary = await api("GET", "/map/boundary");
  const outline = L.geoJSON(boundary, {
    style: { color: "#111827", weight: 2, dashArray: "6 4", fill: false },
    interactive: false,
  }).addTo(map);
  map.fitBounds(outline.getBounds(), { padding: [12, 12] });

  refreshScore();
  loadRounds();
  // 每 5 秒更新一次記分板、墨水、護盾的樣子
  setInterval(() => {
    refreshScore();
    refreshInk();
    restyleCells();
    // 倒數到 0 了還沒收到結算（例如還沒登入、沒有即時連線），就自己去問一下現在第幾局
    if (state.round?.endsAt && new Date(state.round.endsAt).getTime() <= Date.now() + state.clockOffset) loadRounds();
  }, 5000);
  // 技能冷卻跟這一局的倒數，每 0.25 秒跳一次
  setInterval(() => {
    tickCooldowns();
    tickRound();
  }, 250);

  state.token = loadToken();
  if (state.token) {
    try {
      await enterGame();
      return;
    } catch {
      saveToken(null);
      state.token = null;
    }
  }
  hint("登入之後就可以開始玩");
  $("login").hidden = false;
}

boot().catch((err) => log(`載入失敗：${err.message}`, "error"));

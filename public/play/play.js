// NTU Splatoon 3D 版：會動的部分
//
// 地圖是 MapLibre（WebGL）。後端給每棟建築的地面形狀跟高度（GET /map/buildings），這裡把它「拉高」成白色的立體建築，
// 有人塗的建築，外面再套一層稍微大一點的彩色方塊，高度照塗了幾層算（規格書第 8 節）：
//   顏料高度 = 地面 + 建築高度 × 塗了幾層 / 要塗幾層
// 所以每噴一發，顏色就會從 1 樓往上爬一格；被別隊洗的時候一格一格往下掉
//
// 跟後端的溝通跟 2D 頁（public/demo.js）一樣：
// - 進場 POST /auth/guest、這局的畫布 GET /map/canvas、噴漆 Socket.IO 的 paint:shoot
// - 別人噴的 canvas:painted、一局結束 round:ended、隊友位置 teammate:moved、任務、成就……
// 登入的通行證跟 2D 頁存在同一個地方，所以兩邊是同一個角色
"use strict";

const $ = (id) => document.getElementById(id);

// 做一個 HTML 元素，例如 el("li", "文字", "class 名字")。玩家取的名字一律用這個放（textContent），不能直接塞 HTML
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

// ---- 一些數字 ----
const CAMPUS_CENTER = [121.5395, 25.0172]; // 地圖一開始看哪裡（經度、緯度），拿到校園邊界之後會再對準
const VIEW = { pitch: 55, bearing: -18 }; // 斜著看的角度、地圖轉幾度
const SPLAT_METERS = { SINGLE: 4.5, BOMB: 12, TRAIL: 3.5 }; // 地上的水花多大（半徑，公尺）。走路的腳印大一點，一個一個才會接成一條路
const PAINT_GROW = 1.012; // 彩色那層比白色建築大一點點，才不會跟牆壁疊在一起閃來閃去（規格書說外擴 1.2%）
const HELP_SEEN_KEY = "ntu3d-help-seen";
const NAMES_KEY = "ntu3d-names"; // 選單裡「顯示建築名稱」有沒有關掉（存在這台手機）
const CAMPUS_PAD_DEG = 0.006; // 地圖最多能拉到校界外面多遠（度，0.001 度差不多 100 公尺），再遠就拉不過去
const TRAIL_MIN_METERS = 3; // 開 GPS 的時候，離上一個腳印走超過幾公尺才留下一個（站著不動就不會一直疊）

const state = {
  token: loadToken(),
  me: null, // GET /players/me
  teams: new Map(), // 隊伍 id → { id, name, color, joinable }
  avatars: new Map(), // 角色 id → { id, name, emoji }
  socket: null,
  clockOffset: 0, // 伺服器的時間 - 這台的時間（倒數用）
  round: null, // 這一局（GET /rounds 的 current）
  rules: null, // 噴漆的規則（GET /map/canvas 的 rules）
  roundId: null, // 現在畫布是第幾局的
  canvasReady: false,
  buildings: new Map(), // 建築 id → { props, feature, base, top, grown, center }
  states: new Map(), // 這局有漆的建築 id → { ownerTeamId, hp, maxHp, ... }
  splats: [], // 地上的水花（GeoJSON，舊的在前面）
  score: null, // 各隊分數
  campusBounds: null,
  campusGeoms: [], // 校界（GeoJSON 的 geometry），點到校外的時候先擋
  lastTrail: null, // 上一個腳印留在哪 [經度, 緯度]
  bombArmed: false,
  bombReadyAt: 0, // 水彈冷卻到什麼時候（這台的時間）
  trailReadyAt: 0,
  gpsWatch: null,
  gpsFirstFix: false,
  gpsLastFixAt: 0, // 最後一次拿到 GPS 位置的時間
  gpsErrorToastAt: 0, // 最後一次講「拿不到 GPS」的時間（室內常常一下有一下沒有，不要一直跳）
  wakeLock: null,
  position: null, // 自己最後的位置 { lat, lng }
  meMarker: null,
  teammates: new Map(), // 隊友 id → { marker, at }
  teammateFreshMs: 120_000,
  pings: new Map(), // 誰標的 → { id, marker, timer }
  bossMarkers: [],
  missions: [],
};

// 主持人密碼：網址的 ?admin=…，拿到之後存在這個分頁裡，再從網址上拿掉（分享螢幕的時候才不會被看到）
const adminKey = (() => {
  const fromUrl = new URLSearchParams(location.search).get("admin");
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

// ---- 登入的通行證（跟 2D 頁存一樣的地方）----

function saveToken(token) {
  try {
    for (const store of [sessionStorage, localStorage]) {
      if (token) store.setItem("token", token);
      else store.removeItem("token");
    }
  } catch {
    // 瀏覽器不給存就每次重新進場
  }
}

function loadToken() {
  try {
    return sessionStorage.getItem("token") ?? localStorage.getItem("token");
  } catch {
    return null;
  }
}

// 叫後端的 API。成功回傳 JSON，失敗丟出錯誤（訊息是後端給的中文，code 是錯誤代碼）
async function api(method, path, body, extraHeaders = {}) {
  const headers = { "Content-Type": "application/json", ...extraHeaders };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(json?.error?.message ?? `伺服器回傳 ${res.status}`), { code: json?.error?.code, status: res.status });
  return json;
}

// 用即時連線送事件，後端回 { ok, data } 或 { ok, error }。10 秒沒回就當失敗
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

const teamOf = (id) => state.teams.get(id);
const teamColor = (id) => teamOf(id)?.color ?? "#94a3b8";
const teamName = (id) => teamOf(id)?.name ?? id ?? "";
const myColor = () => teamColor(state.me?.teamId);

// ---- 跳出來的小訊息 ----

function toast(text, kind = "info", ms = 3200) {
  const box = $("toasts");
  const t = el("div", text, `toast ${kind}`);
  box.prepend(t);
  while (box.children.length > 4) box.lastChild.remove();
  setTimeout(() => {
    t.classList.add("out");
    setTimeout(() => t.remove(), 450);
  }, ms);
}

const hint = (text) => {
  $("hint").textContent = text;
};

function idleHint() {
  if (state.bombArmed) return `💣 點地圖丟出去，周圍 ${state.rules?.bombRadiusMeters ?? 35} 公尺的建築都會塗一層（再按一次取消）`;
  if (state.rules && !state.rules.allowDemoFreePaint) return `開 GPS，點 ${state.rules.maxShootMeters} 公尺內的建築噴漆`;
  return "點白色的建築噴漆，從 1 樓往上塗；同一棟要找隊友接力";
}

// ---- 經緯度 ↔ 公尺（小範圍用，校園這麼小不用管地球是圓的）----

const M_PER_DEG_LAT = 110_540;
const mPerDegLng = (lat) => 111_320 * Math.cos((lat * Math.PI) / 180);

function offsetLngLat([lng, lat], dx, dy) {
  return [lng + dx / mPerDegLng(lat), lat + dy / M_PER_DEG_LAT];
}

// 點有沒有在多邊形裡（ring 是 [lng, lat] 的陣列）
function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inGeometry(pt, geometry) {
  const polygons = geometry.type === "MultiPolygon" ? geometry.coordinates : [geometry.coordinates];
  return polygons.some(([outer, ...holes]) => inRing(pt, outer) && !holes.some((h) => inRing(pt, h)));
}

// 這個點（[經度, 緯度]）在不在台大校界裡（校界還沒拿到就先當成在）
const inCampus = (pt) => state.campusGeoms.length === 0 || state.campusGeoms.some((g) => inGeometry(pt, g));

// 兩個點（[經度, 緯度]）差幾公尺
const metersBetween = (a, b) => Math.hypot((a[0] - b[0]) * mPerDegLng(a[1]), (a[1] - b[1]) * M_PER_DEG_LAT);

// 圓形（射程圈用），回傳 GeoJSON 的 Polygon
function circlePolygon(center, meters, steps = 48) {
  const ring = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    ring.push(offsetLngLat(center, Math.cos(a) * meters, Math.sin(a) * meters));
  }
  return { type: "Polygon", coordinates: [ring] };
}

// ---- 地圖 ----

let map = null;

function webglOk() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

function createMap() {
  if (!window.maplibregl || !webglOk()) return false;
  try {
    map = new maplibregl.Map({
      container: "map",
      style: {
        version: 8,
        sources: {
          osm: {
            type: "raster",
            tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
            tileSize: 256,
            maxzoom: 19,
            attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>',
          },
        },
        layers: [
          { id: "bg", type: "background", paint: { "background-color": "#eef2f6" } },
          // 底圖變成淡淡的灰色，讓白色的建築跟各隊的顏色跳出來
          { id: "osm", type: "raster", source: "osm", paint: { "raster-saturation": -1, "raster-opacity": 0.45, "raster-contrast": -0.25 } },
        ],
      },
      center: CAMPUS_CENTER,
      zoom: 15.3,
      ...VIEW,
      maxPitch: 70,
      minZoom: 13.5, // 最遠只能縮到看得到整個校園，再遠也只是一片灰
      attributionControl: { compact: true },
    });
  } catch {
    return false;
  }
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
  // 連點噴漆的時候不要變成「點兩下放大」；要放大用兩隻手指或 + 按鈕
  map.doubleClickZoom.disable();
  map.on("click", onMapClick);
  return true;
}

const mapLoaded = () => new Promise((resolve) => (map.loaded() ? resolve() : map.once("load", resolve)));

// 校園邊界：校外整片蓋掉、邊界畫虛線、裡面淡淡的白色，順便記下範圍給「回到整個校園」用
async function loadCampus() {
  const boundary = await api("GET", "/map/boundary");
  const geoms = boundary.type === "FeatureCollection" ? boundary.features.map((f) => f.geometry) : [boundary.geometry ?? boundary];
  state.campusGeoms = geoms;
  // 校外的遮罩：一大塊蓋住整個世界，再把校園挖空（台大的校界在 OSM 上分成好幾塊，每塊都挖）
  // 校園裡面如果有不是台大的小洞，那個洞要另外蓋回去
  const holes = [];
  const enclaves = [];
  for (const g of geoms) {
    for (const [outer, ...inner] of g.type === "MultiPolygon" ? g.coordinates : [g.coordinates]) {
      holes.push(outer);
      for (const ring of inner) enclaves.push([ring]);
    }
  }
  const world = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
  map.addSource("outside", {
    type: "geojson",
    data: { type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: [[world, ...holes], ...enclaves] } },
  });
  map.addLayer({ id: "outside-mask", type: "fill", source: "outside", paint: { "fill-color": "#dfe5ec", "fill-opacity": 1 } });
  map.addSource("campus", { type: "geojson", data: boundary });
  map.addLayer({ id: "campus-fill", type: "fill", source: "campus", paint: { "fill-color": "#ffffff", "fill-opacity": 0.45 } });
  map.addLayer({
    id: "campus-line",
    type: "line",
    source: "campus",
    paint: { "line-color": "#334155", "line-width": 2, "line-dasharray": [2, 2], "line-opacity": 0.7 },
  });
  const bounds = new maplibregl.LngLatBounds();
  const walk = (c) => (typeof c[0] === "number" ? bounds.extend(c) : c.forEach(walk));
  for (const g of geoms) walk(g.coordinates);
  state.campusBounds = bounds;
  // 地圖最多只能拉到校園外面一點點（CAMPUS_PAD_DEG，在檔案最上面）
  const pad = CAMPUS_PAD_DEG;
  map.setMaxBounds([
    [bounds.getWest() - pad, bounds.getSouth() - pad],
    [bounds.getEast() + pad, bounds.getNorth() + pad],
  ]);
  fitCampus(0);
}

// 回到整個校園。斜著看的時候 fitBounds 會留太多空白，電腦的螢幕比較寬，再拉近一點
function fitCampus(duration = 800) {
  if (!state.campusBounds) return;
  const narrow = innerWidth < 900;
  const cam = map.cameraForBounds(state.campusBounds, {
    padding: narrow ? { top: 150, bottom: 130, left: 10, right: 10 } : { top: 60, bottom: 130, left: 60, right: 60 },
    ...VIEW,
  });
  if (!cam) return;
  map.easeTo({ center: cam.center, zoom: cam.zoom + (narrow ? 0 : 0.5), ...VIEW, duration });
}

// 把建築的每個點以中心往外推一點點（彩色那層用）
function grow(geometry, [cx, cy]) {
  const scale = (ring) => ring.map(([x, y]) => [cx + (x - cx) * PAINT_GROW, cy + (y - cy) * PAINT_GROW]);
  if (geometry.type === "MultiPolygon") return { type: "MultiPolygon", coordinates: geometry.coordinates.map((p) => p.map(scale)) };
  return { type: "Polygon", coordinates: geometry.coordinates.map(scale) };
}

// 選單裡的「顯示建築名稱」：預設開著，關掉的話記在這台手機
function namesOn() {
  try {
    return localStorage.getItem(NAMES_KEY) !== "off";
  } catch {
    return true;
  }
}

function setNames(on) {
  try {
    localStorage.setItem(NAMES_KEY, on ? "on" : "off");
  } catch {
    // 記不住就算了，這次還是照按的
  }
  if (map?.getLayer("bld-names")) map.setLayoutProperty("bld-names", "visibility", on ? "visible" : "none");
}

// 建築（只要拿一次）：白色的立體建築一層、彩色的顏料一層、地上的水花一層、建築名稱一層
async function loadBuildings() {
  const data = await api("GET", "/map/buildings");
  for (const f of data.features) {
    const p = f.properties;
    f.properties = { ...p, boss: false };
    const center = [p.centroidLng, p.centroidLat];
    state.buildings.set(p.id, {
      props: p,
      feature: f,
      base: p.rawBase ?? 0,
      top: Math.max(p.rawHeight ?? 10, (p.rawBase ?? 0) + 3),
      center,
      grown: grow(f.geometry, center),
    });
  }
  map.addSource("splats", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({ id: "splats", type: "fill", source: "splats", paint: { "fill-color": ["get", "color"], "fill-opacity": 0.85 } });
  map.addSource("range", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({ id: "range-fill", type: "fill", source: "range", paint: { "fill-color": ["get", "color"], "fill-opacity": 0.08 } });
  map.addLayer({
    id: "range-line",
    type: "line",
    source: "range",
    paint: { "line-color": ["get", "color"], "line-width": 2, "line-dasharray": [2, 1.5] },
  });
  map.addSource("buildings", { type: "geojson", data });
  map.addLayer({
    id: "bld-white",
    type: "fill-extrusion",
    source: "buildings",
    paint: {
      // 大魔王是淡紫色的，其他都是白的
      "fill-extrusion-color": ["case", ["get", "boss"], "#e4d7ff", "#ffffff"],
      "fill-extrusion-height": ["max", ["get", "rawHeight"], 3],
      "fill-extrusion-base": ["coalesce", ["get", "rawBase"], 0],
      "fill-extrusion-opacity": 1,
      "fill-extrusion-vertical-gradient": true,
    },
  });
  map.addSource("paint", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: "bld-paint",
    type: "fill-extrusion",
    source: "paint",
    paint: {
      "fill-extrusion-color": ["get", "color"],
      "fill-extrusion-height": ["get", "h"],
      "fill-extrusion-base": ["get", "base"],
      "fill-extrusion-opacity": 0.96,
      "fill-extrusion-vertical-gradient": true,
    },
  });
  // 建築名稱：只標 OSM 上有真的名字的（「校內館舍 #1」那種沒名字的不標）
  // 字疊在一起的時候 MapLibre 會自己藏掉一些，大棟的先標（symbol-sort-key 越小越先）；拉近一點就會多出來
  // 樣式沒給字型網址，所以字是用手機自己的字型畫的（中文才不用另外下載字型檔）
  const names = data.features
    .filter((f) => f.properties.hasRealName)
    .map((f) => ({
      type: "Feature",
      properties: { name: f.properties.name, area: f.properties.area ?? 0 },
      geometry: { type: "Point", coordinates: [f.properties.centroidLng, f.properties.centroidLat] },
    }));
  map.addSource("names", { type: "geojson", data: { type: "FeatureCollection", features: names } });
  map.addLayer({
    id: "bld-names",
    type: "symbol",
    source: "names",
    layout: {
      "text-field": ["get", "name"],
      // 手機沒有這個字型就會用內建的黑體；名字裡有 Medium，MapLibre 就會畫粗一點點
      "text-font": ["Noto Sans TC Medium"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 15, 11, 17, 13, 19, 16],
      "text-max-width": 6, // 名字太長就換行（大約 6 個字）
      "text-padding": 3,
      "symbol-sort-key": ["-", 0, ["get", "area"]],
      visibility: namesOn() ? "visible" : "none",
    },
    paint: { "text-color": "#1e293b", "text-halo-color": "rgba(255,255,255,0.95)", "text-halo-width": 1.6 },
  });
  // 滑鼠移到建築上面變成手指（電腦版）
  map.on("mouseenter", "bld-white", () => (map.getCanvas().style.cursor = state.bombArmed ? "crosshair" : "pointer"));
  map.on("mouseleave", "bld-white", () => (map.getCanvas().style.cursor = state.bombArmed ? "crosshair" : ""));
}

// ---- 顏料一格一格往上爬的動畫 ----

const paintAnim = new Map(); // 建築 id → { cur, target, base, color }
let animating = false;

// 照這棟現在的狀態，算顏料要爬到多高。instant：不要動畫（換局、剛拿到畫布的時候）
function setPaintTarget(id, instant = false) {
  const b = state.buildings.get(id);
  if (!b) return;
  const s = state.states.get(id);
  const ratio = s?.ownerTeamId && s.hp > 0 ? Math.min(1, s.hp / s.maxHp) : 0;
  // 塗滿的時候高一點點，蓋過白色的屋頂
  const target = b.base + (b.top - b.base) * ratio + (ratio >= 1 ? 0.3 : 0);
  const a = paintAnim.get(id);
  if (!a) {
    if (ratio === 0) return;
    paintAnim.set(id, { cur: instant ? target : b.base, target, base: b.base, color: teamColor(s.ownerTeamId) });
  } else {
    a.target = target;
    if (s?.ownerTeamId) a.color = teamColor(s.ownerTeamId);
    if (instant) a.cur = target;
  }
  if (instant) drawPaint();
  else kickPaint();
}

function kickPaint() {
  if (animating) return;
  animating = true;
  requestAnimationFrame(stepPaint);
}

function stepPaint() {
  let moving = false;
  for (const [id, a] of paintAnim) {
    const d = a.target - a.cur;
    if (Math.abs(d) < 0.05) a.cur = a.target;
    else {
      a.cur += d * 0.16;
      moving = true;
    }
    if (a.cur <= a.base + 0.01 && a.target <= a.base) paintAnim.delete(id);
  }
  drawPaint();
  if (moving) requestAnimationFrame(stepPaint);
  else animating = false;
}

function drawPaint() {
  const features = [];
  for (const [id, a] of paintAnim) {
    if (a.cur <= a.base + 0.05) continue;
    features.push({ type: "Feature", properties: { id, color: a.color, h: a.cur, base: a.base }, geometry: state.buildings.get(id).grown });
  }
  map.getSource("paint")?.setData({ type: "FeatureCollection", features });
}

// ---- 地上的水花：同一個 seed 每個人畫出來的形狀都一樣（規格書第 8 節的 mulberry32）----

function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function splatFeature(sp) {
  const rnd = mulberry32(sp.seed ?? 1);
  const r = SPLAT_METERS[sp.mode] ?? 4;
  const center = [sp.lng, sp.lat];
  const polys = [];
  // 中間一大坨：邊緣凹凹凸凸
  const n = 12 + Math.floor(rnd() * 6);
  const ring = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd() * 0.25;
    const rr = r * (0.7 + rnd() * 0.5);
    ring.push(offsetLngLat(center, Math.cos(a) * rr, Math.sin(a) * rr));
  }
  ring.push(ring[0]);
  polys.push([ring]);
  // 旁邊噴出去的小墨滴
  const drops = 3 + Math.floor(rnd() * 4);
  for (let k = 0; k < drops; k++) {
    const a = rnd() * Math.PI * 2;
    const dist = r * (1.15 + rnd() * 0.9);
    const dr = r * (0.1 + rnd() * 0.16);
    const c = offsetLngLat(center, Math.cos(a) * dist, Math.sin(a) * dist);
    const drop = [];
    for (let i = 0; i <= 8; i++) {
      const b = (i / 8) * Math.PI * 2;
      drop.push(offsetLngLat(c, Math.cos(b) * dr, Math.sin(b) * dr));
    }
    polys.push([drop]);
  }
  return { type: "Feature", properties: { color: teamColor(sp.teamId) }, geometry: { type: "MultiPolygon", coordinates: polys } };
}

let splatPending = false;
function addSplat(sp) {
  state.splats.push(splatFeature(sp));
  const max = state.rules?.maxActiveSplatters ?? 600;
  while (state.splats.length > max) state.splats.shift();
  if (splatPending) return;
  splatPending = true;
  requestAnimationFrame(() => {
    splatPending = false;
    map.getSource("splats")?.setData({ type: "FeatureCollection", features: state.splats });
  });
}

// 點下去的那一下：一圈擴散出去（自己才看得到，馬上有反應）
function splashAt(lngLat, bomb = false) {
  const node = el("div", undefined, bomb ? "splash bomb" : "splash");
  node.style.setProperty("--team", myColor());
  const m = new maplibregl.Marker({ element: node }).setLngLat(lngLat).addTo(map);
  setTimeout(() => m.remove(), 600);
}

// ---- 這局的畫布 ----

async function loadCanvas() {
  const canvas = await api("GET", "/map/canvas");
  state.rules = canvas.rules;
  const newRound = state.roundId !== canvas.roundId;
  state.roundId = canvas.roundId;
  const old = [...state.states.keys()];
  state.states.clear();
  for (const b of canvas.buildings) state.states.set(b.buildingId, b);
  for (const id of new Set([...old, ...state.states.keys()])) setPaintTarget(id, newRound || !state.canvasReady);
  state.splats = [];
  for (const sp of canvas.splatters) state.splats.push(splatFeature(sp));
  map.getSource("splats")?.setData({ type: "FeatureCollection", features: state.splats });
  state.canvasReady = true;
  renderScore(canvas.score);
  renderBosses();
  tickBomb();
  updateRange();
  hint(idleHint());
}

function renderScore(score) {
  if (score) state.score = score;
  const byId = new Map((state.score?.teams ?? []).map((t) => [t.id, t]));
  const teams = [...state.teams.values()].filter((t) => t.joinable);
  $("scores").replaceChildren(
    ...teams.map((t) => {
      const li = el("li");
      li.style.setProperty("--team", t.color);
      if (t.id === state.me?.teamId) li.classList.add("mine");
      li.title = `${t.name}：塗滿 ${byId.get(t.id)?.capturedBuildings ?? 0} 棟`;
      li.append(el("span", t.name.replace("螢光", "")), el("span", String(byId.get(t.id)?.points ?? 0)));
      return li;
    }),
  );
}

// ---- 噴漆 ----

function onMapClick(e) {
  if (!state.me || !state.canvasReady) return;
  const hit = map.queryRenderedFeatures(e.point, { layers: ["bld-paint", "bld-white"] })[0];
  const buildingId = hit?.properties?.id;
  // 點到校外（灰灰的那片）：不用問後端，直接講（水彈也先留著）
  if (!buildingId && !inCampus([e.lngLat.lng, e.lngLat.lat])) {
    toast("那裡是校外，點校園裡面的建築", "info", 1800);
    return;
  }
  shoot(e.lngLat, buildingId);
}

// 點到建築的時候，水花放在建築朝向我們（畫面下面）那一面的牆腳，才看得到
// 作法：從建築中心往畫面下方走，走出建築外面再多 2 公尺
function frontOf(buildingId) {
  const b = state.buildings.get(buildingId);
  if (!b) return null;
  const c = map.getCanvas();
  const viewer = map.unproject([c.clientWidth / 2, c.clientHeight]);
  const [cx, cy] = b.center;
  const dx = (viewer.lng - cx) * mPerDegLng(cy);
  const dy = (viewer.lat - cy) * M_PER_DEG_LAT;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  for (let m = 0; m <= 120; m += 1.5) {
    const p = offsetLngLat(b.center, ux * m, uy * m);
    if (!inGeometry(p, b.feature.geometry)) {
      const out = offsetLngLat(b.center, ux * (m + 2), uy * (m + 2));
      return { lng: out[0], lat: out[1] };
    }
  }
  return { lng: cx, lat: cy };
}

async function shoot(lngLat, buildingId) {
  const mode = state.bombArmed ? "BOMB" : "SINGLE";
  if (state.bombArmed) disarmBomb();
  // 打建築的時候水花放在牆腳；在校界旁邊的建築，牆腳可能剛好在校外（後端會擋），那就放在建築正中間
  let at = { lng: lngLat.lng, lat: lngLat.lat };
  if (buildingId) {
    const front = frontOf(buildingId);
    const center = state.buildings.get(buildingId)?.center;
    if (front && inCampus([front.lng, front.lat])) at = front;
    else if (center) at = { lng: center[0], lat: center[1] };
  }
  splashAt([at.lng, at.lat], mode === "BOMB");
  const body = { lat: at.lat, lng: at.lng, mode };
  if (buildingId) body.buildingId = buildingId;
  const r = await emit("paint:shoot", body);
  if (!r.ok) {
    // 單發連點太快的冷卻不用講，其他的都講
    if (!(mode === "SINGLE" && r.error.code === "COOLDOWN")) toast(r.error.message, "error");
    return;
  }
  const d = r.data;
  setInk(d.ink);
  if (mode === "BOMB") state.bombReadyAt = new Date(d.cooldownUntil).getTime() - state.clockOffset;
  for (const b of d.blockedBuildings) toast(b.message, "warn");
  for (const b of d.updatedBuildings ?? []) {
    const boss = bossOf(b.buildingId);
    const full = b.hp >= b.maxHp;
    if (mode === "SINGLE") toast(`${boss ? "👹 " : "🎯 "}「${b.name}」${teamName(b.ownerTeamId)} ${b.hp}/${b.maxHp}${full ? " 🏁 塗滿了！" : ""}`, full ? "good" : "info", 1800);
  }
  if (mode === "BOMB" && d.updatedBuildings?.length) toast(`💣 水彈塗到 ${d.updatedBuildings.length} 棟建築`, "good");
  if (mode === "SINGLE" && !buildingId) toast("噴在地上了，點在建築上面才會塗上去", "info", 1800);
  // 水花跟建築等 canvas:painted 來再畫（自己噴的也會收到）
}

// 收到 canvas:painted（自己噴的也會收到）
function onPainted(p) {
  if (!state.canvasReady || !state.me) return;
  if (p.roundId !== state.roundId) {
    loadCanvas().catch(() => {}); // 換局了，整張重新拿
    return;
  }
  addSplat(p.splatter);
  let bossTouched = false;
  for (const b of p.updatedBuildings) {
    const before = state.states.get(b.buildingId);
    state.states.set(b.buildingId, b);
    setPaintTarget(b.buildingId);
    const full = b.ownerTeamId && b.hp >= b.maxHp;
    const wasFull = before?.ownerTeamId === b.ownerTeamId && before.hp >= before.maxHp;
    if (bossOf(b.buildingId)) {
      bossTouched = true;
      if (full && !wasFull) {
        const who = p.playerId === state.me.id ? "你" : `${teamName(p.teamId)}的 ${p.nickname}`;
        toast(`👹 ${who}打倒了大魔王「${b.name}」！${teamName(p.teamId)} +${bossOf(b.buildingId).bonusScore} 分`, "boss", 5000);
      }
      continue;
    }
    if (full && !wasFull && b.ownerTeamId === state.me.teamId && p.playerId !== state.me.id) toast(`🏁 隊友 ${p.nickname} 塗滿了「${b.name}」`, "good");
  }
  renderScore(p.score);
  if (bossTouched) renderBosses();
}

// ---- 超大水彈 ----

function toggleBomb() {
  if (!state.rules) return;
  if (state.bombArmed) {
    disarmBomb();
    return;
  }
  if (state.bombReadyAt > Date.now()) {
    toast("超大水彈還在冷卻，等一下再丟", "warn", 1800);
    return;
  }
  state.bombArmed = true;
  map.getContainer().classList.add("aiming");
  hint(idleHint());
  tickBomb();
}

function disarmBomb() {
  state.bombArmed = false;
  map.getContainer().classList.remove("aiming");
  hint(idleHint());
  tickBomb();
}

function tickBomb() {
  const rule = state.rules?.modes?.BOMB;
  const btn = $("bomb");
  if (!rule) return;
  const left = Math.ceil((state.bombReadyAt - Date.now()) / 1000);
  btn.textContent = state.bombArmed ? "💣 點地圖丟出去" : left > 0 ? `💣 冷卻 ${left} 秒` : `💣 超大水彈 ${rule.ink}`;
  btn.classList.toggle("on", state.bombArmed);
  btn.classList.toggle("cooling", left > 0 && !state.bombArmed);
}

// ---- 墨水 ----

function setInk(ink) {
  if (!state.me) return;
  state.me.ink = ink;
  const max = state.me.maxInk ?? 100;
  $("ink-fill").style.width = `${Math.max(0, Math.min(100, (ink / max) * 100))}%`;
  $("ink-text").textContent = `墨水 ${ink} / ${max}`;
}

async function refreshInk() {
  if (!state.me) return;
  try {
    setInk((await api("GET", "/players/me")).ink);
  } catch {
    // 網路閃一下沒關係，下次再拿
  }
}

// ---- 一局一局 ----

const teamScoreText = (t, byPoints) => (byPoints ? `${t.points ?? 0} 分` : `${t.cells} 格`);
const winnerText = (result) => (result.winnerTeamId ? `${teamName(result.winnerTeamId)}贏了！` : "平手！");

async function loadRounds() {
  const r = await api("GET", "/rounds");
  state.clockOffset = new Date(r.now).getTime() - Date.now();
  const changed = state.round?.id !== r.current?.id;
  state.round = r.current;
  tickRound();
  if (changed) renderBosses();
}

function tickRound() {
  const chip = $("round-chip");
  const r = state.round;
  if (!r) {
    chip.textContent = "等下一局…";
    return;
  }
  if (!r.endsAt) {
    chip.textContent = `第 ${r.id} 局・不限時間`;
    chip.classList.remove("urgent");
    return;
  }
  const left = Math.max(0, new Date(r.endsAt).getTime() - (Date.now() + state.clockOffset));
  const s = Math.ceil(left / 1000);
  chip.textContent = `第 ${r.id} 局・剩 ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  chip.classList.toggle("urgent", s <= 60);
}

async function onRoundEnded(p) {
  const { round, next } = p;
  const result = round.result;
  state.round = next;
  tickRound();
  const byPoints = result.decidedBy === "points";
  $("round-end-title").textContent = `第 ${round.id} 局結束！`;
  $("round-end-winner").textContent = winnerText(result);
  $("round-end-teams").replaceChildren(
    ...result.teams.map((t) => {
      const li = el("li");
      li.style.setProperty("--team", t.color);
      li.append(el("span", t.name), el("span", teamScoreText(t, byPoints)));
      return li;
    }),
  );
  const mvp = byPoints ? (result.canvasMvp ?? []) : result.mvp;
  $("round-end-mvp").replaceChildren(
    ...(mvp.length ? mvp.map((m) => el("li", `${m.nickname}（${teamName(m.teamId)}）${teamScoreText(m, byPoints)}`)) : [el("li", "這局沒有人塗色")]),
  );
  const bosses = result.bosses ?? [];
  $("round-end-bosses").hidden = bosses.length === 0;
  $("round-end-bosses").textContent =
    "👹 大魔王：" + bosses.map((b) => (b.captured ? `「${b.name}」被${teamName(b.ownerTeamId)}打倒了` : `「${b.name}」沒人打倒`)).join("、");
  $("round-end").hidden = false;
  disarmBomb();
  clearPings();
  await Promise.all([loadCanvas().catch(() => {}), refreshInk(), loadProgress().catch(() => {})]);
  const names = (next.bosses ?? []).map((b) => `「${b.name}」`);
  if (names.length) toast(`👹 第 ${next.id} 局的大魔王：${names.join("、")}`, "boss", 5000);
}

// ---- 本局大魔王 ----

const currentBosses = () => state.round?.bosses ?? [];
const bossOf = (id) => currentBosses().find((b) => b.buildingId === id);

function bossState(boss) {
  return state.states.get(boss.buildingId) ?? { ownerTeamId: null, hp: 0, maxHp: boss.maxHp };
}

function renderBosses() {
  if (!map?.getSource("buildings")) return;
  const bosses = currentBosses();
  $("boss-section").hidden = bosses.length === 0; // 預設沒有大魔王（config.ts 的 bosses.perRound 是 0），選單就不放這塊
  const ids = new Set(bosses.map((b) => b.buildingId));
  // 白色那層：大魔王變淡紫色（改屬性再整包放回去，一局才換一次）
  let changed = false;
  for (const b of state.buildings.values()) {
    const isBoss = ids.has(b.props.id);
    if (b.feature.properties.boss !== isBoss) {
      b.feature.properties.boss = isBoss;
      changed = true;
    }
  }
  if (changed) map.getSource("buildings").setData({ type: "FeatureCollection", features: [...state.buildings.values()].map((b) => b.feature) });
  // 地圖上的牌子
  for (const m of state.bossMarkers) m.remove();
  state.bossMarkers = [];
  for (const boss of bosses) {
    if (boss.lat == null) continue;
    const s = bossState(boss);
    const tag = el("div", `👹 ${boss.name} ${s.hp}/${s.maxHp}`, "boss-tag");
    tag.style.setProperty("--team", s.ownerTeamId ? teamColor(s.ownerTeamId) : "#7c3aed");
    const b = state.buildings.get(boss.buildingId);
    // 牌子放在屋頂上面（跟著建築的高度）
    const marker = new maplibregl.Marker({ element: tag, anchor: "bottom", offset: [0, -4] }).setLngLat([boss.lng, boss.lat]).addTo(map);
    if (b) marker.setSubpixelPositioning?.(true);
    state.bossMarkers.push(marker);
  }
  // 選單裡的清單
  $("boss-list").replaceChildren(
    ...bosses.map((boss) => {
      const s = bossState(boss);
      const li = el("li");
      const btn = el("button");
      btn.type = "button";
      btn.style.setProperty("--team", s.ownerTeamId ? teamColor(s.ownerTeamId) : "#7c3aed");
      const status = s.ownerTeamId ? `${teamName(s.ownerTeamId)} ${s.hp}/${s.maxHp}${s.hp >= s.maxHp ? " 🏁" : ""}` : `還沒人打 0/${boss.maxHp}`;
      const bar = el("span", undefined, "bar");
      const fill = el("span");
      fill.style.width = `${Math.round((s.hp / s.maxHp) * 100)}%`;
      bar.append(fill);
      btn.append(el("strong", `👹 ${boss.name}`), el("span", status, "status"), bar);
      btn.addEventListener("click", () => {
        closeDrawer();
        if (boss.lat != null) map.flyTo({ center: [boss.lng, boss.lat], zoom: 17.4, ...VIEW });
      });
      li.append(btn);
      return li;
    }),
  );
  $("boss-note").textContent = bosses.length
    ? `大魔王要塗 ${bosses[0].maxHp} 層才算佔領，塗滿那隊加 ${bosses[0].bonusScore} 分。點名字地圖會飛過去`
    : "這局沒有大魔王";
}

// ---- 本局任務 ----

async function loadProgress() {
  const p = await api("GET", "/players/me/progress");
  state.missions = p.missions ?? [];
  $("mission-list").replaceChildren(
    ...(state.missions.length
      ? state.missions.map((m) => {
          const li = el("li", undefined, m.completedAt ? "done" : "");
          const n = Math.min(m.progress ?? 0, m.target);
          li.append(el("span", `${m.completedAt ? "✅ " : ""}${m.text}`), el("span", `${n} / ${m.target}・完成補 ${m.rewardInk} 墨水`, "status"));
          const bar = el("span", undefined, "bar");
          const fill = el("span");
          fill.style.width = `${Math.round((n / m.target) * 100)}%`;
          bar.append(fill);
          li.append(bar);
          li.style.setProperty("--team", myColor());
          return li;
        })
      : [el("li", "這局還沒有任務")]),
  );
}

function onMission(p) {
  if (p.playerId !== state.me?.id) return;
  toast(`✅ 完成任務「${p.mission.text}」，墨水 +${p.mission.rewardInk}`, "good", 4500);
  loadProgress().catch(() => {});
  refreshInk();
}

function onAchievement(p) {
  const a = p.achievement;
  if (p.playerId === state.me?.id) toast(`${a.emoji} 解鎖成就「${a.name}」：${a.description}`, "good", 5000);
  else if (p.teamId === state.me?.teamId) toast(`隊友 ${p.nickname} 解鎖了 ${a.emoji}「${a.name}」`, "info");
}

// ---- 自己、隊友、隊伍標記 ----

function avatarEl(avatarId, teamId, label, isMe = false) {
  const box = el("div", undefined, isMe ? "avatar me" : "avatar");
  box.style.setProperty("--team", teamColor(teamId));
  box.append(el("span", state.avatars.get(avatarId)?.emoji ?? "🙂", "avatar-face"));
  if (label) box.append(el("span", label, "avatar-name"));
  return box;
}

function setPosition(p) {
  state.position = p;
  const at = [p.lng, p.lat];
  if (!state.meMarker) {
    state.meMarker = new maplibregl.Marker({ element: avatarEl(state.me.avatar, state.me.teamId, "你", true) }).setLngLat(at).addTo(map);
  } else state.meMarker.setLngLat(at);
  updateRange();
}

function redrawMe() {
  if (!state.meMarker || !state.position) return;
  state.meMarker.remove();
  state.meMarker = null;
  setPosition(state.position);
}

// 戶外模式（allowDemoFreePaint 是 false）：腳下畫一圈射程
function updateRange() {
  const src = map?.getSource("range");
  if (!src) return;
  const show = state.rules && !state.rules.allowDemoFreePaint && state.position;
  src.setData({
    type: "FeatureCollection",
    features: show ? [{ type: "Feature", properties: { color: myColor() }, geometry: circlePolygon([state.position.lng, state.position.lat], state.rules.maxShootMeters) }] : [],
  });
}

function upsertTeammate(t) {
  if (!state.me || t.playerId === state.me.id) return;
  const at = new Date(t.at).getTime();
  const known = state.teammates.get(t.playerId);
  if (known) {
    known.marker.setLngLat([t.lng, t.lat]);
    known.at = at;
    return;
  }
  const marker = new maplibregl.Marker({ element: avatarEl(t.avatar, t.teamId, t.nickname) }).setLngLat([t.lng, t.lat]).addTo(map);
  state.teammates.set(t.playerId, { marker, at });
}

function removeTeammate(id) {
  state.teammates.get(id)?.marker.remove();
  state.teammates.delete(id);
}

async function loadTeammates() {
  const r = await api("GET", "/players/team");
  state.teammateFreshMs = r.freshSec * 1000;
  for (const id of [...state.teammates.keys()]) removeTeammate(id);
  for (const t of r.teammates) upsertTeammate(t);
}

function pruneTeammates() {
  const now = Date.now() + state.clockOffset;
  for (const [id, t] of state.teammates) if (now - t.at > state.teammateFreshMs) removeTeammate(id);
}

function showPing(p, announce = true) {
  if (!state.me) return;
  const known = state.pings.get(p.playerId);
  if (known?.id === p.id || (known && known.id > p.id)) return;
  removePing(p.playerId);
  const left = new Date(p.expiresAt).getTime() - (Date.now() + state.clockOffset);
  if (left <= 0) return;
  const tag = el("div", `${p.emoji} ${p.label}・${p.nickname}`, "ping-tag");
  const marker = new maplibregl.Marker({ element: tag, anchor: "bottom" }).setLngLat([p.lng, p.lat]).addTo(map);
  const timer = setTimeout(() => removePing(p.playerId, p.id), left);
  state.pings.set(p.playerId, { id: p.id, marker, timer });
  if (announce && p.playerId !== state.me.id) toast(`${p.emoji} ${p.nickname}：${p.label}${p.building ? `（${p.building.name}）` : ""}`, "info");
}

function removePing(playerId, id) {
  const known = state.pings.get(playerId);
  if (!known || (id !== undefined && known.id !== id)) return;
  clearTimeout(known.timer);
  known.marker.remove();
  state.pings.delete(playerId);
}

function clearPings() {
  for (const id of [...state.pings.keys()]) removePing(id);
}

async function loadPings() {
  const r = await api("GET", "/players/team/pings");
  clearPings();
  for (const p of r.pings) showPing(p, false);
}

// ---- GPS ----

async function sendLocation(p, accuracy) {
  setPosition(p);
  const res = await emit("location:update", { lat: p.lat, lng: p.lng, accuracy, claimGrid: false });
  if (!res.ok) {
    toast(res.error.message, "error");
    return;
  }
  const d = res.data;
  if (!d.accepted) {
    if (d.reason === "TOO_FAST") toast("GPS 一下子跳太遠，這次不算，下一次定位就會恢復", "warn");
    if (d.reason === "INACCURATE") hint(`GPS 誤差太大（${Math.round(accuracy)} 公尺），到空曠一點的地方試試`);
    return;
  }
  setInk(d.ink);
  maybeTrail(p);
}

// 開著 GPS 走路：每隔一下在腳下留一個走路軌跡（不花墨水，一個算 1 分），被擋下來就算了
// 要離上一個腳印超過 TRAIL_MIN_METERS 公尺才留，站著不動就不會一直疊；校外不留
async function maybeTrail(p) {
  const rule = state.rules?.modes?.TRAIL;
  const here = [p.lng, p.lat];
  if (!rule || Date.now() < state.trailReadyAt || !inCampus(here)) return;
  if (state.lastTrail && metersBetween(state.lastTrail, here) < TRAIL_MIN_METERS) return;
  state.trailReadyAt = Date.now() + rule.cooldownSec * 1000;
  const r = await emit("paint:shoot", { lat: p.lat, lng: p.lng, mode: "TRAIL" });
  if (!r.ok) return;
  state.lastTrail = here;
  setInk(r.data.ink);
}

function followMe(p) {
  const at = [p.lng, p.lat];
  if (!state.gpsFirstFix) {
    state.gpsFirstFix = true;
    map.easeTo({ center: at, zoom: Math.max(map.getZoom(), 17.2), ...VIEW, duration: 800 });
    return;
  }
  const pt = map.project(at);
  const c = map.getCanvas();
  const w = c.clientWidth;
  const h = c.clientHeight;
  if (pt.x < w * 0.2 || pt.x > w * 0.8 || pt.y < h * 0.3 || pt.y > h * 0.8) map.easeTo({ center: at, duration: 600 });
}

async function keepScreenOn() {
  if (state.gpsWatch === null || state.wakeLock || !navigator.wakeLock) return;
  try {
    state.wakeLock = await navigator.wakeLock.request("screen");
    state.wakeLock.addEventListener("release", () => (state.wakeLock = null));
  } catch {
    // 省電模式會拒絕，沒關係
  }
}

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
  $("gps").textContent = "📍 GPS";
}

function toggleGps() {
  if (state.gpsWatch !== null) {
    stopGps();
    toast("關掉 GPS 了");
    return;
  }
  if (!window.isSecureContext || !navigator.geolocation) {
    toast("瀏覽器只有在 https 的網址才給 GPS", "error");
    return;
  }
  state.gpsFirstFix = false;
  state.gpsLastFixAt = 0;
  state.gpsErrorToastAt = 0; // 重新按 GPS 的時候，拿不到要馬上講
  state.lastTrail = null;
  state.gpsWatch = navigator.geolocation.watchPosition(
    (pos) => {
      state.gpsLastFixAt = Date.now();
      const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      followMe(p);
      sendLocation(p, pos.coords.accuracy);
    },
    (err) => {
      const why = {
        [err.PERMISSION_DENIED]: "你沒有允許這個網頁用定位，要到瀏覽器或手機的設定把定位打開，再按一次 GPS",
        [err.POSITION_UNAVAILABLE]: "暫時拿不到位置，到空曠一點的地方，或確認手機的定位有打開",
        [err.TIMEOUT]: "等了 15 秒還拿不到位置，GPS 會繼續試",
      }[err.code];
      if (err.code === err.PERMISSION_DENIED) {
        toast(`拿不到 GPS：${why}`, "error", 5000);
        stopGps();
        return;
      }
      // 在室內 GPS 常常一下有一下沒有：10 秒內才定位到過、或 20 秒內已經講過，就先不吵
      const now = Date.now();
      if (now - state.gpsLastFixAt < 10_000 || now - state.gpsErrorToastAt < 20_000) return;
      state.gpsErrorToastAt = now;
      toast(`拿不到 GPS：${why ?? err.message}`, "error", 5000);
    },
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 },
  );
  $("gps").classList.add("on");
  $("gps").textContent = "📍 定位中";
  // 教室模式（allowDemoFreePaint）走路不回墨水，只留腳印
  const walkText = state.rules?.allowDemoFreePaint ? "走路的時候腳下會留下一路漆" : "走路會回墨水，腳下也會留下一路漆";
  toast(`開始用 GPS 定位，地圖會跟著你走；${walkText}`, "good");
  keepScreenOn();
}

// ---- 即時連線 ----

function connectSocket() {
  state.socket?.close();
  const socket = io({ auth: { token: state.token } });
  state.socket = socket;
  let connectedBefore = false;
  socket.on("connect", () => {
    if (connectedBefore) {
      // 斷線重連：中間可能漏掉別人噴的，整張重新拿
      loadCanvas().catch(() => {});
      loadRounds().catch(() => {});
    }
    connectedBefore = true;
    loadTeammates().catch(() => {});
    loadPings().catch(() => {});
  });
  socket.on("disconnect", () => toast("即時連線斷了，重新連線中…", "warn"));
  socket.on("connect_error", (err) => {
    // 通行證不能用了（資料庫清過）才重新進場；其他的（網路不穩）socket.io 會自己一直重連
    if (err.message === "UNAUTHORIZED") logout(true);
  });
  socket.on("canvas:painted", onPainted);
  socket.on("round:ended", (p) => onRoundEnded(p).catch(() => {}));
  socket.on("teammate:moved", upsertTeammate);
  socket.on("teammate:hidden", (p) => removeTeammate(p.playerId));
  socket.on("achievement:unlocked", onAchievement);
  socket.on("mission:completed", onMission);
  socket.on("ping:placed", (p) => showPing(p));
  socket.on("ping:removed", (p) => removePing(p.playerId, p.id));
}

// ---- 選單 ----

function openDrawer(scrollToHost = false) {
  $("drawer").hidden = false;
  $("drawer-backdrop").hidden = false;
  loadProgress().catch(() => {});
  renderBosses();
  if (scrollToHost) $("host-section").scrollIntoView({ block: "start" });
}

function closeDrawer() {
  $("drawer").hidden = true;
  $("drawer-backdrop").hidden = true;
}

async function saveMySettings(change) {
  try {
    const me = await api("PATCH", "/players/me", change);
    Object.assign(state.me, me);
    renderMe();
    redrawMe();
  } catch (err) {
    toast(err.message, "error");
  }
}

function renderMe() {
  const me = state.me;
  document.documentElement.style.setProperty("--team", myColor());
  $("me-face").textContent = state.avatars.get(me.avatar)?.emoji ?? "🙂";
  $("me-name").textContent = me.nickname;
  $("me-chip").title = `${me.nickname}（${teamName(me.teamId)}）`;
  $("avatar-select").value = me.avatar;
  $("share-toggle").checked = me.sharePosition;
  $("bind-open").textContent = me.hasPassword ? "🔒 改密碼" : "🔒 設密碼";
}

function logout(silent = false) {
  if (!silent && state.me && !state.me.hasPassword) {
    if (!confirm("你還沒設密碼，登出之後就回不到這個角色了。\n\n確定要登出嗎？想留著的話，先按「設密碼」。")) return;
  }
  saveToken(null);
  location.reload();
}

function setupInstall() {
  const pwa = window.pwa;
  const btn = $("install");
  if (!pwa || pwa.standalone) return;
  const refresh = () => (btn.hidden = !(pwa.canPrompt() || pwa.isIOS));
  btn.addEventListener("click", async () => {
    if (pwa.canPrompt()) {
      if ((await pwa.install()) === "accepted") toast("加到主畫面了！之後從桌面那個圖示打開就好", "good");
      refresh();
    } else if (pwa.isIOS) {
      const note = state.me?.hasPassword
        ? "從主畫面打開的時候要再登入一次：打一樣的名字跟密碼就是同一個角色。"
        : "注意：從主畫面打開的時候，iPhone 記不得現在這個角色。想留著的話，先在選單按「🔒 設密碼」。";
      alert(["iPhone、iPad 要這樣加：", "1. 按瀏覽器的「分享」按鈕（方框上面有箭頭）", "2. 往下滑，按「加入主畫面」", "", note].join("\n"));
    }
  });
  addEventListener("pwa:ready", refresh);
  addEventListener("pwa:installed", () => (btn.hidden = true));
  refresh();
}

// ---- 設密碼 ----

function openBind() {
  const has = state.me.hasPassword;
  $("bind-title").textContent = has ? "改密碼" : "設定密碼";
  $("bind-text").textContent = has ? "輸入舊的密碼跟新的密碼。" : "設了密碼，換手機也能用「名字＋密碼」登回這個角色。";
  $("bind-old").hidden = !has;
  $("bind-old").querySelector("input").required = has;
  $("bind-error").textContent = "";
  $("bind-form").reset();
  closeDrawer();
  $("bind-dialog").hidden = false;
}

$("bind-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = new FormData(e.currentTarget);
  const body = { password: form.get("password") };
  if (state.me.hasPassword) body.oldPassword = form.get("oldPassword");
  try {
    await api("POST", "/players/me/password", body);
    const first = !state.me.hasPassword;
    state.me.hasPassword = true;
    renderMe();
    $("bind-dialog").hidden = true;
    toast(first ? `密碼設好了！換手機的時候打「${state.me.nickname}」跟密碼就能登回來` : "密碼改好了", "good", 4500);
  } catch (err) {
    $("bind-error").textContent = err.message;
  }
});
$("bind-close").addEventListener("click", () => ($("bind-dialog").hidden = true));

// ---- 主持人：挑下一局的大魔王、結束這一局 ----

const bossChoices = new Map();

async function loadBossChoices() {
  const { perRound, candidates } = await api("GET", "/map/boss-candidates");
  bossChoices.clear();
  for (const c of candidates) bossChoices.set(c.buildingId, c.name);
  // 後端設定一局 0 隻的時候，「隨機挑」也是挑 0 隻，跟「不要」一樣，就先藏起來
  $("next-boss-random").hidden = perRound === 0;
  const box = $("next-boss-picks");
  box.replaceChildren();
  for (let i = 0; i < (perRound || 2); i++) {
    const select = el("select");
    select.setAttribute("aria-label", `下一局的第 ${i + 1} 隻大魔王`);
    select.append(new Option("（不選）", ""));
    for (const c of candidates) select.append(new Option(c.name, c.buildingId));
    box.append(select);
  }
}

const nextBossMode = () => document.querySelector('input[name="next-boss"]:checked')?.value ?? "none";

function chosenNextBosses() {
  const mode = nextBossMode();
  if (mode === "none") return { ids: [], text: "下一局不要大魔王" };
  if (mode === "random") return { ids: undefined, text: "下一局的大魔王隨機挑" };
  const ids = [...new Set([...$("next-boss-picks").querySelectorAll("select")].map((s) => s.value).filter(Boolean))];
  if (ids.length === 0) return null;
  return { ids, text: `下一局的大魔王：${ids.map((id) => bossChoices.get(id) ?? id).join("、")}` };
}

async function endRoundNow() {
  if (!state.round) return;
  const next = chosenNextBosses();
  if (!next) {
    toast("選了「我來選」但還沒挑大魔王，至少挑一棟；不想要大魔王的話選「不要」", "error", 5000);
    return;
  }
  if (!confirm(`確定要現在結束第 ${state.round.id} 局、馬上開新的一局嗎？會先結算，然後地圖清空、重新開始倒數\n\n${next.text}`)) return;
  try {
    const body = { roundId: state.round.id };
    if (next.ids) body.nextBosses = next.ids;
    await api("POST", "/admin/round/end", body, { "X-Admin-Key": adminKey });
    closeDrawer();
  } catch (err) {
    toast(err.message, "error");
  }
}

for (const r of document.querySelectorAll('input[name="next-boss"]')) {
  r.addEventListener("change", () => ($("next-boss-picks").hidden = nextBossMode() !== "pick"));
}
$("end-round").addEventListener("click", endRoundNow);

// ---- 進場 ----

async function suggestName() {
  try {
    $("guest-name").value = (await api("GET", "/auth/name")).nickname;
  } catch {
    // 拿不到就讓他自己打
  }
}

$("reroll").addEventListener("click", suggestName);

$("guest-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const formEl = e.currentTarget;
  const form = new FormData(formEl);
  const password = String(form.get("password") ?? "");
  const button = formEl.querySelector("button[type=submit]");
  $("guest-error").textContent = "";
  button.disabled = true; // 免得手快按兩下開兩個角色
  try {
    const body = { nickname: form.get("nickname"), teamId: form.get("teamId") };
    if (password) body.password = password;
    const r = await api("POST", "/auth/guest", body);
    state.token = r.token;
    saveToken(r.token);
    $("guest-password").value = "";
    await enterGame();
    if (!r.created) toast(`歡迎回來，${r.player.nickname}！`, "good");
    else toast(`歡迎加入${teamName(r.player.teamId)}，${r.player.nickname}！`, "good");
  } catch (err) {
    $("guest-error").textContent =
      err.code === "NICKNAME_TAKEN" && !password ? "這個名字已經有人用了。如果是你自己設過密碼的名字，把密碼填上就能登回去；不然按「🎲 換一個」" : err.message;
  } finally {
    button.disabled = false;
  }
});

function showLogin() {
  $("login").hidden = false;
  suggestName();
}

async function enterGame() {
  state.me = await api("GET", "/players/me");
  $("login").hidden = true;
  $("hud").hidden = false;
  $("actions").hidden = false;
  $("host-open").hidden = !adminKey;
  $("host-section").hidden = !adminKey;
  if (adminKey) loadBossChoices().catch((err) => toast(`大魔王的選單拿不到：${err.message}`, "error"));
  renderMe();
  setInk(state.me.ink);
  connectSocket();
  await Promise.all([loadRounds(), loadCanvas()]);
  loadProgress().catch(() => {});
  if (state.me.lastLat != null && state.me.lastLng != null) setPosition({ lat: state.me.lastLat, lng: state.me.lastLng });
  try {
    if (!localStorage.getItem(HELP_SEEN_KEY)) $("help").hidden = false;
  } catch {
    // 沒辦法記就不跳
  }
}

// ---- 按鈕 ----

$("bomb").addEventListener("click", toggleBomb);
$("gps").addEventListener("click", toggleGps);
$("recenter").addEventListener("click", () => fitCampus());
$("menu-open").addEventListener("click", () => openDrawer());
$("host-open").addEventListener("click", () => openDrawer(true));
$("me-chip").addEventListener("click", () => openDrawer());
$("menu-close").addEventListener("click", closeDrawer);
$("drawer-backdrop").addEventListener("click", closeDrawer);
$("bind-open").addEventListener("click", openBind);
$("logout").addEventListener("click", () => logout());
$("avatar-select").addEventListener("change", (e) => saveMySettings({ avatar: e.target.value }));
$("share-toggle").addEventListener("change", (e) => saveMySettings({ sharePosition: e.target.checked }));
$("names-toggle").checked = namesOn();
$("names-toggle").addEventListener("change", (e) => setNames(e.target.checked));
$("help-open").addEventListener("click", () => {
  closeDrawer();
  $("help").hidden = false;
});
$("help-close").addEventListener("click", () => {
  $("help").hidden = true;
  try {
    localStorage.setItem(HELP_SEEN_KEY, "1");
  } catch {
    // 記不住就下次再跳一次
  }
});
$("round-end-close").addEventListener("click", () => ($("round-end").hidden = true));

// 電腦版：B 丟水彈、Esc 取消
addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || !state.me) return;
  if (e.key === "b" || e.key === "B") toggleBomb();
  if (e.key === "Escape") {
    if (state.bombArmed) disarmBomb();
    closeDrawer();
  }
});

// ---- 開始 ----

async function boot() {
  if (!createMap()) {
    $("no-3d").hidden = false;
    return;
  }
  const [{ teams }, { avatars }] = await Promise.all([api("GET", "/map/grid"), api("GET", "/avatars"), mapLoaded()]);
  for (const t of teams) state.teams.set(t.id, t);
  for (const a of avatars) state.avatars.set(a.id, a);
  $("team-select").replaceChildren(
    new Option("隨機分派（人少的隊優先）", "random"),
    ...teams.filter((t) => t.joinable).map((t) => new Option(t.name, t.id)),
  );
  $("avatar-select").replaceChildren(...avatars.map((a) => new Option(`${a.emoji} ${a.name}`, a.id)));
  await loadCampus();
  await loadBuildings();
  setupInstall();
  setInterval(tickRound, 500);
  setInterval(tickBomb, 500);
  setInterval(refreshInk, 10_000);
  setInterval(pruneTeammates, 15_000);
  setInterval(() => loadRounds().catch(() => {}), 60_000);

  if (!state.token) {
    showLogin();
    return;
  }
  try {
    await enterGame();
  } catch (err) {
    // 通行證過期、或資料庫清過了：重新進場。其他錯誤（網路斷掉）不要丟掉通行證，不然沒設密碼的人就回不來了
    if (err.status === 401) {
      saveToken(null);
      state.token = null;
      showLogin();
    } else {
      toast(`連不上伺服器：${err.message}，重新整理再試一次`, "error", 8000);
    }
  }
}

boot().catch((err) => toast(`載入失敗：${err.message}，重新整理再試一次`, "error", 10_000));

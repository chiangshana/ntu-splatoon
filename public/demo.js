// NTU Splatoon 的 demo 頁面：用一張 2D 地圖，把後端的功能都玩一遍
// 正式的前端（Three.js 那個）還在做，這頁是拿來 demo 跟測後端的
//
// 大概的流程：
// 1. 打開頁面 → boot()：拿地圖大小、畫校園外框、開始倒數這一局
// 2. 登入 → enterGame()：拿格子、地標、技能、道具、交易，接上即時連線（Socket.IO）
// 3. 之後點地圖就走路、按 1～6 放技能、右鍵（手機長按）標給隊友看；別人做的事情會從即時連線推過來，畫面跟著更新
// 4. 「點地圖的時候」可以切到「🎨 噴漆」：玩 3D 畫布（規格書 v1.1）的 2D 版，點建築噴漆彈、B 鍵丟超大水彈
//    第一次玩的人地圖左下角會有新手教學，一步一步帶他做一次
//
// 進場是「取個名字就玩」（POST /auth/guest），不用密碼；通行證會存在這台裝置，下次打開直接進遊戲
// 想自己跟自己對打的話，另外開一個無痕視窗（一般分頁會記得同一個人）
// 網址後面有 ?admin=主持人密碼 的話，會多一顆「結束這一局」的按鈕（npm run demo 會印出這個網址）
"use strict";

const M_PER_DEG_LAT = 111320; // 緯度 1 度大約幾公尺
const STEP_METERS = 40; // 走路時每一步走多遠；後端不會把 50 公尺內的移動當成 GPS 亂跳
const STEP_MS = 250; // 每一步隔多久（毫秒）
const ICONS = { TOWER: "🗼", BUILDING: "🏛️", SHRINE: "⛩️", CONVENIENCE_STORE: "🏪", RESTAURANT: "🍱", WATER_FOUNTAIN: "🚰" };
const SUPPLY_NAMES = { CONVENIENCE_STORE: "便利商店", RESTAURANT: "餐廳", WATER_FOUNTAIN: "飲水機" };
const HINT_SPAWN = "先在虛線的校園範圍裡點一下，選你的出生點";
const HINT_WALK = "點地圖就會走過去，一路塗色。按 1～6 或點下面的技能來瞄準。右鍵（手機長按）地圖可以標給隊友看";
const HINT_GPS = "GPS 定位中，人走到哪就塗到哪。點下面的技能可以瞄準，長按地圖可以標給隊友看";
const HINT_PAINT = "點建築噴一發漆彈，一棟塗 5 層才算佔領，同一棟不能連打。B 鍵（或「💣 超大水彈」按鈕）丟超大水彈，右鍵（手機長按）標給隊友看";
const SPLAT_RADIUS = { SINGLE: 4, BOMB: 10, TRAIL: 3 }; // 噴漆模式的水花畫多大（像素）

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
  avatars: new Map(), // 角色 id → { name, emoji }
  teammates: new Map(), // 隊友 id → { marker, avatar, at }（地圖上的那隻動物、最後一次位置的時間）
  teammateFreshMs: 120_000, // 隊友多久沒動就拿掉（後端會告訴我們）
  pings: new Map(), // 隊伍標記：標的人的 id → { id, marker, timer }（一個人同時只有一個）
  pingKinds: [], // 可以標的種類（來這裡、一起打這裡…），後端給的
  // 噴漆模式（3D 畫布的 2D 版）
  paint: {
    on: false, // 現在點地圖是噴漆（true）還是走路（false）
    ready: false, // 建築跟畫布拿到了沒
    roundId: null, // 畫布是第幾局的
    rules: null, // 後端給的規則（墨水、冷卻、水彈範圍）
    buildings: new Map(), // 建築 id → 這局的狀態 { ownerTeamId, hp, maxHp, name }
    shapes: new Map(), // 建築 id → 地圖上那塊多邊形
    splats: [], // 地上的水花（舊的在前面）
    bombArmed: false, // 按了超大水彈，下一下點地圖就丟出去
    bombReadyAt: 0, // 水彈冷卻到什麼時候（這台電腦的時間）
    trailReadyAt: 0, // 走路軌跡下一次可以噴的時間
  },
  tutorial: null, // 新手教學做到哪（GET /players/me/progress 的 tutorial）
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
// 地圖的框框大小變了（登入之後上面多一排字、手機轉橫的）要跟 Leaflet 講，不然點的位置會偏掉
new ResizeObserver(() => map.invalidateSize()).observe(map.getContainer());
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
}).addTo(map);
// 地圖上分好幾層，像疊透明片一樣，每一層可以分開清掉重畫
const cellLayer = L.layerGroup().addTo(map); // 格子
const landmarkLayer = L.layerGroup().addTo(map); // 地標的圖示
const fxLayer = L.layerGroup().addTo(map); // 技能特效
const aimLayer = L.layerGroup().addTo(map); // 瞄準的預覽
const teammateLayer = L.layerGroup().addTo(map); // 隊友
const pingLayer = L.layerGroup().addTo(map); // 隊伍標記
// 噴漆模式才放上地圖：建築、水花、大魔王的牌子（切回走路就拿下來，換成格子）
const buildingLayer = L.layerGroup();
const splatLayer = L.layerGroup();
const bossLayer = L.layerGroup();
let playerMarker = null; // 自己的角色

// ---- 小工具 ----

// 登入的通行證存兩份：
// - localStorage：這台裝置記住你，關掉瀏覽器再打開也直接進遊戲（免密碼的玩家就是靠這個認人的）
// - sessionStorage：這個分頁自己的，同一台電腦換過人的話，舊分頁重新整理還是原本那個人
function saveToken(token) {
  try {
    for (const store of [sessionStorage, localStorage]) {
      if (token) store.setItem("token", token);
      else store.removeItem("token");
    }
  } catch {
    // 瀏覽器不給存的話，就每次重新進場
  }
}

function loadToken() {
  try {
    return sessionStorage.getItem("token") ?? localStorage.getItem("token");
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
// 回傳那一行，想讓它可以點的話自己加
function log(text, kind = "info") {
  const time = new Date().toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const line = el("li", `${time}　${text}`, kind);
  $("log").prepend(line);
  while ($("log").children.length > 60) $("log").lastChild.remove();
  return line;
}

const hint = (text) => {
  $("hint").textContent = text;
};
const teamName = (id) => state.teams.get(id)?.name ?? id;
const teamColor = (id) => state.teams.get(id)?.color ?? "#94a3b8";
const myColor = () => state.me?.team.color ?? "#6b7280";

// ---- 座標，跟後端 src/domain/geo.ts 一樣的算法：x 往東、z 往南，單位公尺 ----

const mPerLng = () => M_PER_DEG_LAT * Math.cos((state.grid.originLat * Math.PI) / 180);
const toLocal = (p) => ({ x: (p.lng - state.grid.originLng) * mPerLng(), z: (state.grid.originLat - p.lat) * M_PER_DEG_LAT });
const fromLocal = (p) => ({ lat: state.grid.originLat - p.z / M_PER_DEG_LAT, lng: state.grid.originLng + p.x / mPerLng() });
const toLatLng = (p) => [p.lat, p.lng];
const metersBetween = (a, b) => {
  const p = toLocal(a);
  const q = toLocal(b);
  return Math.hypot(p.x - q.x, p.z - q.z);
};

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
    playerMarker = L.marker(toLatLng(p), {
      icon: avatarIcon(state.me.avatar, state.me.teamId, "你", true),
      interactive: false,
      keyboard: false,
      zIndexOffset: 1000, // 自己永遠在隊友上面
    }).addTo(map);
  }
}

// 地圖上的角色：一個圓圈裡面是動物（現在先用 emoji，3D 版會換成模型），外框是隊伍的顏色，下面掛名字
// 名字是玩家自己取的，所以用 textContent 放，不能直接塞進 HTML
function avatarIcon(avatarId, teamId, label, isMe = false) {
  const box = el("div", undefined, isMe ? "avatar me" : "avatar");
  box.style.setProperty("--team", state.teams.get(teamId)?.color ?? "#6b7280");
  box.append(el("span", state.avatars.get(avatarId)?.emoji ?? "🙂", "avatar-face"));
  if (label) box.append(el("span", label, "avatar-name"));
  return L.divIcon({ html: box, className: "avatar-icon", iconSize: [36, 36], iconAnchor: [18, 18] });
}

// ---- 隊友（只有同隊看得到，後端只會給在校園裡、有開分享的人）----

function upsertTeammate(t) {
  if (!state.me || t.playerId === state.me.id) return;
  const at = new Date(t.at).getTime();
  const known = state.teammates.get(t.playerId);
  if (known) {
    known.marker.setLatLng([t.lat, t.lng]);
    if (known.avatar !== t.avatar) known.marker.setIcon(avatarIcon(t.avatar, t.teamId, t.nickname));
    known.avatar = t.avatar;
    known.at = at;
    return;
  }
  const marker = L.marker([t.lat, t.lng], {
    icon: avatarIcon(t.avatar, t.teamId, t.nickname),
    interactive: false,
    keyboard: false,
  }).addTo(teammateLayer);
  state.teammates.set(t.playerId, { marker, avatar: t.avatar, at });
}

function removeTeammate(playerId) {
  const known = state.teammates.get(playerId);
  if (!known) return;
  teammateLayer.removeLayer(known.marker);
  state.teammates.delete(playerId);
}

// 太久沒動的隊友（可能關掉 App 了）拿掉
function pruneTeammates() {
  const now = Date.now() + state.clockOffset;
  for (const [id, t] of state.teammates) if (now - t.at > state.teammateFreshMs) removeTeammate(id);
}

async function loadTeammates() {
  const r = await api("GET", "/players/team");
  state.teammateFreshMs = r.freshSec * 1000;
  teammateLayer.clearLayers();
  state.teammates.clear();
  for (const t of r.teammates) upsertTeammate(t);
}

// ---- 隊伍標記（右鍵，手機是長按地圖）：跟隊友說「來這裡」「一起打這裡」 ----
// 只有同隊看得到，30 秒後自己不見；每個人同時只有一個，再標一次就換到新的地方

async function loadPings() {
  const r = await api("GET", "/players/team/pings");
  state.pingKinds = r.kinds;
  clearPings();
  for (const p of r.pings) showPing(p, false);
}

function clearPings() {
  for (const p of state.pings.values()) clearTimeout(p.timer);
  state.pings.clear();
  pingLayer.clearLayers();
}

// 地圖上的標記：隊伍顏色的圓、裡面是 emoji、外面一圈一直擴散的波紋，下面掛「誰：標什麼」
function pingIcon(p) {
  const mine = p.playerId === state.me?.id;
  const box = el("div", undefined, mine ? "ping mine" : "ping");
  box.style.setProperty("--team", state.teams.get(p.teamId)?.color ?? "#6b7280");
  box.append(el("span", undefined, "ping-ring"), el("span", p.emoji, "ping-emoji"), el("span", `${mine ? "你" : p.nickname}：${p.label}`, "ping-label"));
  return L.divIcon({ html: box, className: "ping-icon", iconSize: [40, 40], iconAnchor: [20, 20] });
}

// 收到一個標記（ping:placed，自己標的也會收到）。announce：要不要在動態講一聲
function showPing(p, announce = true) {
  if (!state.me) return;
  const known = state.pings.get(p.playerId);
  if (known?.id === p.id) return; // 這個已經畫過了
  if (known && known.id > p.id) return; // 手上的比較新，這個是晚到的舊標記
  removePing(p.playerId);
  const left = new Date(p.expiresAt).getTime() - (Date.now() + state.clockOffset);
  if (left <= 0) return;
  // 標記點不到：點下去就跟點地圖一樣，會走過去
  const marker = L.marker([p.lat, p.lng], { icon: pingIcon(p), interactive: false, keyboard: false, zIndexOffset: 2000 }).addTo(pingLayer);
  const timer = setTimeout(() => removePing(p.playerId, p.id), left);
  state.pings.set(p.playerId, { id: p.id, marker, timer });
  if (announce) announcePing(p);
}

// 拿掉某個人的標記。有給 id 的話，要是同一個標記才拿掉（他可能已經換到新的地方了）
function removePing(playerId, id) {
  const known = state.pings.get(playerId);
  if (!known || (id !== undefined && known.id !== id)) return;
  clearTimeout(known.timer);
  pingLayer.removeLayer(known.marker);
  state.pings.delete(playerId);
}

function announcePing(p) {
  const where = p.building ? `（${p.building.name}）` : "";
  if (p.playerId === state.me.id) {
    log(`${p.emoji} 你標了「${p.label}」${where}，隊友都看得到`);
    return;
  }
  const far = state.position ? `，離你 ${Math.round(metersBetween(state.position, p))} 公尺` : "";
  const line = log(`${p.emoji} ${p.nickname}：${p.label}${where}${far}（點這行看在哪）`, "good");
  line.classList.add("clickable");
  line.addEventListener("click", () => map.setView([p.lat, p.lng], Math.max(map.getZoom(), 17)));
  navigator.vibrate?.(80); // 手機震一下
}

// 右鍵（長按）地圖跳出來的選單
function openPingMenu(latlng) {
  if (state.pingKinds.length === 0) return;
  const box = el("div", undefined, "popup ping-menu");
  box.append(el("strong", "標給隊友看"));
  for (const k of state.pingKinds) box.append(button(`${k.emoji} ${k.label}`, () => sendPing(k.id, latlng)));
  if (state.pings.has(state.me.id)) box.append(button("收回我的標記", clearMyPing, "ghost"));
  L.popup({ closeButton: false, offset: [0, -2] }).setLatLng(latlng).setContent(box).openOn(map);
}

async function sendPing(kind, latlng) {
  map.closePopup();
  const r = await emit("ping:send", { lat: latlng.lat, lng: latlng.lng, kind });
  if (!r.ok) log(r.error.message, "error");
  else showPing(r.data); // 通常 ping:placed 已經先到了，這裡就會直接跳過
}

async function clearMyPing() {
  map.closePopup();
  const r = await emit("ping:clear", {});
  if (!r.ok) log(r.error.message, "error");
  else removePing(state.me.id);
}

// ---- 噴漆模式：3D 畫布（規格書 v1.1）的 2D 版 ----
// 建築照這局的狀態塗顏色（跟大螢幕一樣），點建築就是噴一發（paint:shoot），B 鍵丟超大水彈
// 開著 GPS 走路的話，每隔一下會自動留一個走路軌跡（TRAIL）
// 3D 版在 /play/（打開網址就是），這裡是 2D 的平面地圖，一樣能噴、能測任務、成就、新手教學

// 建築的樣子：白的是還沒人塗；有人塗就是那隊的顏色，塗越多層越濃；塗滿的外框加粗
// 這局的大魔王外框是虛線（還沒人塗是紫色的）。dashArray 一定要給，不然換局之後虛線會留著（setStyle 只會蓋掉有給的）
function buildingStyle(b, id) {
  const color = b?.ownerTeamId ? (state.teams.get(b.ownerTeamId)?.color ?? "#94a3b8") : null;
  const style = color
    ? { color, weight: b.hp >= b.maxHp ? 3 : 1.5, fillColor: color, fillOpacity: 0.25 + 0.65 * (b.hp / b.maxHp), dashArray: null }
    : { color: "#64748b", weight: 1, fillColor: "#e2e8f0", fillOpacity: 0.45, dashArray: null };
  if (isBoss(id)) return { ...style, color: color ?? "#7c3aed", weight: 4, dashArray: "8 5" };
  return style;
}

function restyleBuilding(id) {
  state.paint.shapes.get(id)?.setStyle(buildingStyle(state.paint.buildings.get(id), id));
}

function addSplat(sp) {
  const pt = state.paint;
  const marker = L.circleMarker([sp.lat, sp.lng], {
    radius: SPLAT_RADIUS[sp.mode] ?? 4,
    stroke: false,
    fillColor: state.teams.get(sp.teamId)?.color ?? "#94a3b8",
    fillOpacity: 0.85,
    interactive: false,
  }).addTo(splatLayer);
  pt.splats.push(marker);
  while (pt.splats.length > (pt.rules?.maxActiveSplatters ?? 600)) splatLayer.removeLayer(pt.splats.shift());
}

// 建築的形狀（只要拿一次）跟這局的畫布（換局、斷線重連的時候再拿）
async function loadCanvas() {
  const pt = state.paint;
  if (pt.shapes.size === 0) {
    const data = await api("GET", "/map/buildings");
    L.geoJSON(data, {
      style: (f) => buildingStyle(null, f.properties.id),
      onEachFeature: (f, layer) => {
        pt.shapes.set(f.properties.id, layer);
        // 滑鼠移過去顯示館名；大魔王會多寫它要幾層、加幾分（每次打開的時候才算，換局之後就會變）
        layer.bindTooltip(() => buildingTip(f.properties), { sticky: true, direction: "top" });
        layer.on("click", (e) => onBuildingClick(e, f.properties.id));
      },
    }).addTo(buildingLayer);
  }
  const canvas = await api("GET", "/map/canvas");
  pt.rules = canvas.rules;
  pt.roundId = canvas.roundId;
  const old = [...pt.buildings.keys()];
  pt.buildings.clear();
  for (const id of old) restyleBuilding(id);
  for (const b of canvas.buildings) {
    pt.buildings.set(b.buildingId, b);
    restyleBuilding(b.buildingId);
  }
  splatLayer.clearLayers();
  pt.splats = [];
  for (const sp of canvas.splatters) addSplat(sp);
  pt.ready = true;
  tickBomb();
  renderBosses();
}

// 切換「點地圖走路」跟「點地圖噴漆」
function setPaintMode(on) {
  const pt = state.paint;
  if (pt.on === on) return;
  pt.on = on;
  cancelModes();
  stopWalking();
  $("mode-walk").classList.toggle("on", !on);
  $("mode-paint").classList.toggle("on", on);
  $("mode-walk").setAttribute("aria-pressed", String(!on));
  $("mode-paint").setAttribute("aria-pressed", String(on));
  $("bomb").hidden = !on;
  // 噴漆的時候地標、隊友的圖示讓點擊穿過去，點在總圖的圖示上也是噴總圖（見 demo.css 的 .painting）
  map.getContainer().classList.toggle("painting", on);
  if (on) {
    map.removeLayer(cellLayer);
    buildingLayer.addTo(map);
    splatLayer.addTo(map);
    bossLayer.addTo(map);
    if (!pt.ready) loadCanvas().catch((err) => log(`拿不到畫布：${err.message}`, "error"));
  } else {
    map.removeLayer(buildingLayer);
    map.removeLayer(splatLayer);
    map.removeLayer(bossLayer);
    cellLayer.addTo(map);
  }
  hint(idleHint());
  renderTutorial();
}

function onBuildingClick(e, id) {
  // 走路、瞄準技能、選護盾的時候，點到建築就跟點地圖一樣
  if (!state.paint.on || state.aiming || state.pickingShield) return;
  L.DomEvent.stopPropagation(e); // 不要再傳給地圖，不然會噴兩次
  shootAt(e.latlng, id);
}

// 噴一發：點到建築就帶那棟的 id；水彈有按的話這一發就是水彈
async function shootAt(latlng, buildingId) {
  const pt = state.paint;
  const mode = pt.bombArmed ? "BOMB" : "SINGLE";
  if (pt.bombArmed) cancelModes();
  const body = { lat: latlng.lat, lng: latlng.lng, mode };
  if (buildingId) body.buildingId = buildingId;
  const r = await emit("paint:shoot", body);
  if (!r.ok) {
    log(r.error.message, "error");
    return;
  }
  const d = r.data;
  setInk(d.ink);
  if (mode === "BOMB") pt.bombReadyAt = new Date(d.cooldownUntil).getTime() - state.clockOffset;
  for (const b of d.blockedBuildings) log(b.message, "warn");
  if (mode === "SINGLE" && !buildingId) log("噴在地上了，沒打到建築。點在建築上面才會塗上去");
  // 畫面上的水花、建築等 canvas:painted 來再畫（自己噴的也會收到），這裡不重複畫
}

// 收到 canvas:painted（自己噴的也會收到）：畫水花、更新建築，自己隊塗滿的時候講一聲
function onPainted(p) {
  const pt = state.paint;
  if (!pt.ready || !state.me) return;
  if (p.roundId !== pt.roundId) {
    loadCanvas().catch(() => {}); // 換局了，整張重新拿
    return;
  }
  addSplat(p.splatter);
  let bossTouched = false;
  for (const b of p.updatedBuildings) {
    const before = pt.buildings.get(b.buildingId);
    pt.buildings.set(b.buildingId, b);
    restyleBuilding(b.buildingId);
    const full = b.ownerTeamId && b.hp >= b.maxHp;
    const wasFull = before?.ownerTeamId === b.ownerTeamId && before.hp >= before.maxHp;
    if (isBoss(b.buildingId)) {
      bossTouched = true;
      announceBoss(p, b, before, full, wasFull);
      continue;
    }
    if (!full || wasFull || b.ownerTeamId !== state.me.teamId) continue;
    log(p.playerId === state.me.id ? `🏁 你補上最後一層，塗滿了「${b.name}」！` : `🏁 隊友 ${p.nickname} 塗滿了「${b.name}」`, "good");
  }
  if (bossTouched) renderBosses();
}

// ---- 本局大魔王 ----
// 每局有幾棟大建築是大魔王（後端開局的時候挑好，在 state.round.bosses）：要塗比較多層才塗滿，塗滿那隊加很多分
// 噴漆的時候地圖上會有「👹 館名 幾層/幾層」的牌子、外框是虛線；「點地圖的時候」下面有清單，點了地圖會移過去
// 打到幾層要切到噴漆、拿到畫布之後才知道，走路的時候清單只有名字

const currentBosses = () => state.round?.bosses ?? [];
const isBoss = (id) => currentBosses().some((b) => b.buildingId === id);
const bossOf = (id) => currentBosses().find((b) => b.buildingId === id);

function buildingTip(props) {
  const boss = bossOf(props.id);
  return boss ? `👹 本局大魔王「${props.name}」：要塗 ${boss.maxHp} 層，塗滿加 ${boss.bonusScore} 分` : props.name;
}

// 大魔王現在是誰的、塗到幾層（還沒拿到畫布是 null）
function bossState(boss) {
  if (!state.paint.ready) return null;
  return state.paint.buildings.get(boss.buildingId) ?? { ownerTeamId: null, hp: 0, maxHp: boss.maxHp };
}

function renderBosses() {
  const bosses = currentBosses();
  $("boss-box").hidden = bosses.length === 0;
  if (bosses.length > 0) {
    const [first] = bosses;
    $("boss-note").textContent = `大魔王要塗 ${first.maxHp} 層才算佔領，塗滿那隊加 ${first.bonusScore} 分，找隊友一起打（標記「一起打這裡」）。點名字地圖會移過去`;
  }
  $("boss-list").replaceChildren(
    ...bosses.map((b) => {
      const s = bossState(b);
      const li = el("li");
      const go = button("", () => goToBoss(b), "boss-item");
      const color = s?.ownerTeamId ? teamColor(s.ownerTeamId) : "#7c3aed";
      go.style.setProperty("--team", color);
      const status = !s ? "切到噴漆看打到幾層" : s.ownerTeamId ? `${teamName(s.ownerTeamId)} ${s.hp}/${s.maxHp}${s.hp >= s.maxHp ? " 🏁" : ""}` : `還沒人打 0/${b.maxHp}`;
      const bar = el("span", undefined, "boss-bar");
      const fill = el("span", undefined, "fill");
      fill.style.width = s ? `${Math.round((s.hp / s.maxHp) * 100)}%` : "0%";
      bar.append(fill);
      go.append(el("strong", `👹 ${b.name}`), el("span", status, "boss-status"), bar);
      li.append(go);
      return li;
    }),
  );
  // 地圖上的牌子（點擊會穿過去，點牌子就是噴底下那棟）
  bossLayer.clearLayers();
  for (const b of bosses) {
    if (b.lat === null) continue;
    const s = bossState(b);
    const tag = el("span", `👹 ${b.name}${s ? ` ${s.hp}/${s.maxHp}` : ""}`, "boss-tag");
    tag.style.setProperty("--team", s?.ownerTeamId ? teamColor(s.ownerTeamId) : "#7c3aed");
    const icon = L.divIcon({ className: "boss-marker", html: tag.outerHTML, iconSize: null });
    L.marker([b.lat, b.lng], { icon, interactive: false, keyboard: false, zIndexOffset: 1500 }).addTo(bossLayer);
  }
}

function goToBoss(b) {
  setPaintMode(true);
  if (b.lat !== null) map.setView([b.lat, b.lng], 18);
}

// 大魔王被塗滿、或是被洗掉的時候在動態講一聲
function announceBoss(p, b, before, full, wasFull) {
  const boss = bossOf(b.buildingId);
  const mine = p.teamId === state.me.teamId;
  if (full && !wasFull) {
    const who = p.playerId === state.me.id ? "你" : `${teamName(p.teamId)}的 ${p.nickname}`;
    log(`👹 ${who}補上最後一層，打倒了大魔王「${b.name}」！${teamName(p.teamId)} +${boss?.bonusScore ?? ""} 分`, mine ? "good" : "warn");
  } else if (before && before.hp >= before.maxHp && b.hp < b.maxHp) {
    log(`👹 大魔王「${b.name}」被${teamName(p.teamId)}洗掉一層，${teamName(before.ownerTeamId)}的佔領沒了`, mine ? "good" : "warn");
  }
}

// 換局的時候：舊的大魔王外框變回來、新的變虛線，動態講這局是哪幾隻
function onBossesChanged(oldIds) {
  for (const id of oldIds) restyleBuilding(id);
  for (const b of currentBosses()) restyleBuilding(b.buildingId);
  renderBosses();
  const names = currentBosses().map((b) => `「${b.name}」`);
  if (names.length > 0) log(`👹 這局的大魔王：${names.join("、")}，切到「🎨 噴漆」一起去打`, "info");
}

// 超大水彈：按一下準備，下一下點地圖丟出去；再按一次、Esc、右鍵取消
function toggleBomb() {
  const pt = state.paint;
  if (!pt.on || !pt.rules) return;
  if (pt.bombArmed) {
    cancelModes();
    return;
  }
  if (pt.bombReadyAt > Date.now()) {
    log("超大水彈還在冷卻，等一下再丟");
    return;
  }
  cancelModes();
  pt.bombArmed = true;
  map.getContainer().classList.add("aiming");
  hint(`超大水彈：點地圖丟出去，落點周圍 ${pt.rules.bombRadiusMeters} 公尺內的建築都會塗一層。Esc 或右鍵取消`);
  tickBomb();
  renderTutorial();
}

// 水彈瞄準的時候，滑鼠在哪就畫一圈它會塗到的範圍
function drawBombAim(latlng) {
  aimLayer.clearLayers();
  L.circle(latlng, {
    radius: state.paint.rules.bombRadiusMeters,
    color: myColor(),
    weight: 2,
    dashArray: "6 4",
    fillColor: myColor(),
    fillOpacity: 0.15,
    interactive: false,
  }).addTo(aimLayer);
}

// 水彈按鈕上的字：多少墨水、還要冷卻幾秒
function tickBomb() {
  const pt = state.paint;
  const rule = pt.rules?.modes?.BOMB;
  const btn = $("bomb");
  if (!rule) return;
  const left = Math.ceil((pt.bombReadyAt - Date.now()) / 1000);
  btn.textContent = pt.bombArmed
    ? "💣 點地圖丟出去（再按一次取消）"
    : left > 0
      ? `💣 超大水彈（冷卻 ${left} 秒）`
      : `💣 超大水彈（${rule.ink} 墨水・B 鍵）`;
  btn.classList.toggle("on", pt.bombArmed);
  btn.classList.toggle("cooling", left > 0 && !pt.bombArmed);
}

// 開著 GPS 走路：每隔一下在腳下留一個走路軌跡（不花墨水）。被擋下來（例如冷卻）就算了，不吵
async function maybeTrail(p) {
  const pt = state.paint;
  const rule = pt.rules?.modes?.TRAIL;
  if (!rule || Date.now() < pt.trailReadyAt) return;
  pt.trailReadyAt = Date.now() + rule.cooldownSec * 1000;
  const r = await emit("paint:shoot", { lat: p.lat, lng: p.lng, mode: "TRAIL" });
  if (r.ok) setInk(r.data.ink);
}

$("mode-walk").addEventListener("click", () => setPaintMode(false));
$("mode-paint").addEventListener("click", () => setPaintMode(true));
$("bomb").addEventListener("click", toggleBomb);

// ---- 新手教學（第一次玩的人，地圖左下角一步一步帶）----
// 做到哪是後端記的（GET /players/me/progress 的 tutorial），做到一步後端會推 tutorial:updated
// 全部做完解鎖成就「🎓 新手畢業」；按「先不用」會收起來（PATCH /players/me 送 tutorialHidden），「我的角色」可以再打開
// 卡片上會放一顆捷徑按鈕（切到噴漆、拿出水彈、開 GPS），手機上那些按鈕在地圖下面，要往下捲才看得到

const tutorialBox = (() => {
  const box = el("div", undefined, "tutorial");
  box.hidden = true;
  const control = L.control({ position: "bottomleft" });
  control.onAdd = () => {
    L.DomEvent.disableClickPropagation(box);
    L.DomEvent.disableScrollPropagation(box);
    // 卡片上的按鈕一按，卡片就整個重畫，那顆按鈕會被拿掉。Leaflet 是往上找「是不是在卡片裡」，
    // 找不到就當成點地圖（會直接把水彈丟在卡片底下），所以在卡片這層就把點擊擋下來
    L.DomEvent.on(box, "click", L.DomEvent.stopPropagation);
    return box;
  };
  control.addTo(map);
  return box;
})();

// 每一步在這頁「要怎麼做」（要做什麼是後端給的，見 src/domain/tutorial.ts），會看現在是不是在噴漆
function tutorialHow(id) {
  const pt = state.paint;
  const first = "先按下面的「🎨 切到噴漆」，";
  if (id === "shoot") return pt.on ? "點一棟建築（地圖上灰色框框那些）" : `${first}再點一棟建築`;
  if (id === "switch") return pt.on ? "再點另一棟建築（同一棟不能連打）" : `${first}再點另一棟建築`;
  if (id === "bomb") {
    if (!pt.on) return `${first}再丟超大水彈`;
    if (pt.bombArmed) return "點地圖丟出去，挑建築多的地方";
    return "按下面的「💣 拿出超大水彈」（電腦也可以按 B），再點建築多的地方";
  }
  if (id === "trail") return "開著噴漆，按「📍 開 GPS」到校園裡走一走";
  if (id === "ping") return "在地圖上按右鍵（手機是長按），選一種標記";
  return "照上面說的做一次";
}

// 卡片上的捷徑按鈕，這一步用不到就是 null
function tutorialShortcut(id) {
  const pt = state.paint;
  if (id === "ping") return null;
  if (!pt.on) return button("🎨 切到噴漆", () => setPaintMode(true), "tutorial-go");
  if (id === "bomb" && !pt.bombArmed) return button("💣 拿出超大水彈", toggleBomb, "tutorial-go");
  if (id === "trail" && state.gpsWatch === null) return button("📍 開 GPS", toggleGps, "tutorial-go");
  return null;
}

// 切模式、拿出水彈、開關 GPS 的時候都會叫這個，讓卡片上的字跟按鈕跟著變
function renderTutorial(justDone = false) {
  const t = state.tutorial;
  tutorialBox.hidden = !t || t.hidden;
  if (tutorialBox.hidden) return;
  const next = t.steps.find((st) => !st.doneAt);
  const dots = el("div", undefined, "tutorial-dots");
  for (const st of t.steps) dots.append(el("span", undefined, st.doneAt ? "dot done" : st === next ? "dot now" : "dot"));
  if (!next || t.finishedAt) {
    tutorialBox.replaceChildren(
      el("strong", "🎓 新手畢業！", "tutorial-title"),
      el("p", "基本的玩法都會了。接下來看看「本局任務」，完成一個可以補墨水"),
      dots,
      button("收起來", hideTutorial, "ghost"),
    );
  } else {
    const head = el("div", undefined, "tutorial-head");
    head.append(el("span", `新手教學 ${t.done + 1}/${t.total}`), button("先不用", hideTutorial, "link"));
    tutorialBox.replaceChildren(
      head,
      el("strong", `${next.emoji} ${next.title}`, "tutorial-title"),
      el("p", next.text),
      el("p", `👉 ${tutorialHow(next.id)}`, "tutorial-how"),
      ...[tutorialShortcut(next.id)].filter(Boolean),
      dots,
    );
  }
  // 剛做到一步的時候閃一下（只是換個字的話不要打斷正在閃的）
  if (justDone) {
    tutorialBox.classList.remove("just-done");
    void tutorialBox.offsetWidth; // 讓動畫可以重播
    tutorialBox.classList.add("just-done");
  }
}

// 收到 tutorial:updated：剛做到的那幾步打勾，換下一步
// 教學收起來的人進度照記，只是不在動態講（他都說先不用了）
function onTutorial(p) {
  const t = state.tutorial;
  if (!t) return;
  const now = new Date().toISOString();
  for (const st of p.steps) {
    const mine = t.steps.find((x) => x.id === st.id);
    if (mine && !mine.doneAt) mine.doneAt = now;
    if (!t.hidden) log(`✅ 新手教學：${st.emoji}「${st.title}」做到了！`, "good");
  }
  t.done = p.done;
  if (p.finished) t.finishedAt = t.finishedAt ?? now;
  renderTutorial(true);
}

async function hideTutorial() {
  if (state.tutorial) state.tutorial.hidden = true;
  renderTutorial();
  await saveMySettings({ tutorialHidden: true });
  log("新手教學收起來了。想再看的話，按「我的角色」裡的「📖 新手教學」");
}

async function openTutorial() {
  await saveMySettings({ tutorialHidden: false });
  await loadProgress().catch(() => {});
}

// ---- 我的角色（換角色、要不要分享位置）----

function fillMySettings() {
  $("avatar-select").value = state.me.avatar;
  $("share-toggle").checked = state.me.sharePosition;
  $("me-section").hidden = false;
}

async function saveMySettings(change) {
  try {
    const me = await api("PATCH", "/players/me", change);
    state.me = me;
    if (playerMarker) playerMarker.setIcon(avatarIcon(me.avatar, me.teamId, "你", true));
    if ("sharePosition" in change) log(me.sharePosition ? "隊友看得到你的位置了" : "已經不分享位置給隊友了", "info");
  } catch (err) {
    log(err.message, "error");
  }
  fillMySettings();
}

$("avatar-select").addEventListener("change", (e) => saveMySettings({ avatar: e.target.value }));
$("tutorial-open").addEventListener("click", openTutorial);

// ---- 成就跟本局任務 ----
// 大部分是 3D 畫布（噴漆）的，這頁切到「🎨 噴漆」也拿得到。/play/play.js 也是照這裡接的：
// 進遊戲、換局、收到自己的 achievement:unlocked 或 mission:completed，就重新拿一次 GET /players/me/progress

async function loadProgress() {
  const p = await api("GET", "/players/me/progress");
  $("missions").replaceChildren(
    ...(p.missions.length
      ? p.missions.map((m) => {
          const li = el("li", undefined, m.completedAt ? "done" : "");
          li.append(el("span", `${m.completedAt ? "✅" : "⬜"} ${m.text}`), el("span", `${m.progress}/${m.target}`, "count"));
          li.title = `完成可以補 ${m.rewardInk} 墨水`;
          return li;
        })
      : [el("li", "這局沒有任務")]),
  );
  state.tutorial = p.tutorial ?? null;
  renderTutorial();
  const unlocked = p.achievements.filter((a) => a.unlockedAt);
  $("badge-count").textContent = `${unlocked.length}/${p.achievements.length}`;
  $("badges").replaceChildren(
    ...p.achievements.map((a) => {
      const badge = el("span", a.emoji, a.unlockedAt ? "badge" : "badge locked");
      badge.title = `${a.name}：${a.description}${a.unlockedAt ? "（已解鎖）" : ""}`;
      return badge;
    }),
  );
  $("progress-section").hidden = false;
}

// 有人解鎖成就（後端送給所有人，大螢幕的動態用）：自己的跳通知、隊友的也講一聲
function onAchievement(p) {
  const a = p.achievement;
  if (p.playerId === state.me?.id) {
    log(`${a.emoji} 解鎖成就「${a.name}」：${a.description}`, "good");
    loadProgress().catch(() => {});
  } else if (p.teamId === state.me?.teamId) {
    log(`隊友 ${p.nickname} 解鎖了成就 ${a.emoji}「${a.name}」`);
  }
}

// 有人完成任務：只管自己的（完成會補墨水）
function onMission(p) {
  if (p.playerId !== state.me?.id) return;
  log(`✅ 完成任務「${p.mission.text}」，墨水 +${p.mission.rewardInk}`, "good");
  loadProgress().catch(() => {});
  refreshInk();
}
$("share-toggle").addEventListener("change", (e) => saveMySettings({ sharePosition: e.target.checked }));

function stopWalking() {
  clearInterval(state.walkTimer);
  state.walkTimer = null;
}

// 一步一步走過去，每一步都回報一次位置，所以會一路塗色
function walkTo(target) {
  stopWalking();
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
async function sendLocation(p, accuracy = 5) {
  setPosition(p);
  // 噴漆模式不塗格子（claimGrid: false），墨水才不會被格子吃掉
  const res = await emit("location:update", { lat: p.lat, lng: p.lng, accuracy, claimGrid: !state.paint.on });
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
  if (state.paint.on) {
    if (state.gpsWatch !== null) maybeTrail(p); // 開著 GPS 又在噴漆模式：走路順便留下軌跡
    return;
  }
  hint(d.cellId === null ? "這裡不在遊戲範圍裡，走回虛線裡面才能塗色" : state.gpsWatch !== null ? HINT_GPS : HINT_WALK);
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
  renderTutorial();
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
      sendLocation(p, pos.coords.accuracy);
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
  renderTutorial();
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
  state.paint.bombArmed = false;
  aimLayer.clearLayers();
  map.getContainer().classList.remove("aiming");
  hint(idleHint());
  tickCooldowns();
  tickBomb();
  renderTutorial();
}

// 沒在瞄準的時候要顯示哪一句提示
function idleHint() {
  if (state.paint.on) return HINT_PAINT;
  if (state.gpsWatch !== null) return HINT_GPS;
  return state.position ? HINT_WALK : HINT_SPAWN;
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

// 「紅隊 30 格、藍隊 25 格」這種字；那局是比 3D 畫布分數的就寫幾分
const teamScoreText = (t, byPoints) => (byPoints ? `${t.points ?? 0} 分` : `${t.cells} 格`);
const resultText = (result) => result.teams.map((t) => `${t.name} ${teamScoreText(t, result.decidedBy === "points")}`).join("、");
const winnerText = (result) => (result.winnerTeamId ? `${teamName(result.winnerTeamId)}贏了！` : "平手！");

// 跟後端拿現在第幾局、幾點結束，順便把上一局的結果寫在排行榜下面
async function loadRounds() {
  try {
    const r = await api("GET", "/rounds");
    const oldBosses = currentBosses().map((b) => b.buildingId);
    const changed = state.round?.id !== r.current?.id;
    state.round = r.current;
    state.clockOffset = new Date(r.now).getTime() - Date.now();
    const last = r.history[0];
    $("last-round").textContent = last?.result ? `上一局（第 ${last.id} 局）：${resultText(last.result)}，${winnerText(last.result)}` : "";
    tickRound();
    if (changed) {
      for (const id of oldBosses) restyleBuilding(id);
      for (const b of currentBosses()) restyleBuilding(b.buildingId);
      renderBosses();
    }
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
  const oldBosses = currentBosses().map((b) => b.buildingId);
  state.round = next;
  tickRound();

  // 這局有人玩 3D 畫布的話是比分數（decidedBy: points），MVP 也是看噴漆的分數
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
  $("round-end-mvp-title").textContent = byPoints ? "這局 MVP（噴漆噴最多分的人）" : "這局 MVP（結束的時候手上格子最多的人）";
  $("round-end-mvp").replaceChildren(
    ...(mvp.length ? mvp.map((m) => el("li", `${m.nickname}（${teamName(m.teamId)}）${teamScoreText(m, byPoints)}`)) : [el("li", "這局沒有人塗色")]),
  );
  const bosses = result.bosses ?? [];
  $("round-end-bosses").hidden = bosses.length === 0;
  $("round-end-bosses").textContent =
    "👹 大魔王：" + bosses.map((b) => (b.captured ? `「${b.name}」被${teamName(b.ownerTeamId)}打倒了` : `「${b.name}」沒人打倒`)).join("、");
  $("round-end").hidden = false;
  log(`🏁 第 ${round.id} 局結束：${resultText(result)}，${winnerText(result)}第 ${next.id} 局開始了`, "warn");
  onBossesChanged(oldBosses);

  cancelModes();
  stopWalking();
  clearPings(); // 後端也清掉了
  if (state.paint.ready) loadCanvas().catch(() => {}); // 新的一局，畫布是白的
  await Promise.all([loadCells(), loadLandmarks(), loadItems(), loadTrades(), loadAbilities(), refreshInk(), loadRounds(), loadProgress().catch(() => {})]);
  refreshScore();
}

// ---- 主持人：挑下一局的大魔王、結束這一局（網址有帶 ?admin=主持人密碼才看得到） ----

const bossChoices = new Map(); // 能當大魔王的建築：id → 名字

// 選單的內容跟後端拿（GET /map/boss-candidates），一局幾隻就放幾個下拉選單
async function loadBossChoices() {
  const { perRound, candidates } = await api("GET", "/map/boss-candidates");
  bossChoices.clear();
  for (const c of candidates) bossChoices.set(c.buildingId, c.name);
  // 後端設定一局 0 隻的時候，「隨機挑」也是挑 0 隻，跟「不要」一樣，就先藏起來；「我來選」給兩個下拉選單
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

// 「隨機挑／我來選／不要」選「我來選」才出現下拉選單
function onNextBossMode() {
  $("next-boss-picks").hidden = nextBossMode() !== "pick";
}

const nextBossMode = () => document.querySelector('input[name="next-boss"]:checked')?.value ?? "none";

// 主持人選的下一局大魔王：ids 是要帶給後端的（undefined 就是讓後端隨機挑），text 是確認視窗要講的
// 選「我來選」但一個都沒選的話回 null
function chosenNextBosses() {
  const mode = nextBossMode();
  if (mode === "none") return { ids: [], text: "下一局不要大魔王" };
  if (mode === "random") return { ids: undefined, text: "下一局的大魔王隨機挑" };
  const ids = [...new Set([...$("next-boss-picks").querySelectorAll("select")].map((s) => s.value).filter(Boolean))];
  if (ids.length === 0) return null;
  return { ids, text: `下一局的大魔王：${ids.map((id) => bossChoices.get(id) ?? id).join("、")}` };
}

// 主持人按「結束這一局」
async function endRoundNow() {
  if (!state.round) return;
  const next = chosenNextBosses();
  if (!next) {
    log("選了「我來選」但還沒挑大魔王，至少挑一棟；不想要大魔王的話選「不要」", "error");
    return;
  }
  if (!confirm(`確定要現在結束第 ${state.round.id} 局、馬上開新的一局嗎？會先結算，然後地圖清空、重新開始倒數\n\n${next.text}`)) return;
  try {
    // 帶上要結束第幾局，不小心按兩次也只會結束這一局
    const body = { roundId: state.round.id };
    if (next.ids) body.nextBosses = next.ids;
    await api("POST", "/admin/round/end", body, { "X-Admin-Key": adminKey });
  } catch (err) {
    log(err.message, "error");
  }
}

// ---- 即時連線（Socket.IO）：後端有事情會主動推過來，下面每個 socket.on 就是「收到這種事情要做什麼」 ----

function connectSocket() {
  const socket = io({ auth: { token: state.token } });
  socket.on("connect", () => {
    log("即時連線連上了");
    loadTeammates().catch(() => {}); // 剛連上（或斷線重連）的時候，重新拿一次隊友在哪
    loadPings().catch(() => {}); // 隊伍標記也是
    if (state.paint.ready) loadCanvas().catch(() => {}); // 斷線的時候可能漏掉別人噴的
  });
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
  socket.on("teammate:moved", upsertTeammate);
  socket.on("teammate:hidden", (p) => removeTeammate(p.playerId));
  socket.on("achievement:unlocked", onAchievement);
  socket.on("mission:completed", onMission);
  socket.on("ping:placed", (p) => showPing(p));
  socket.on("ping:removed", (p) => removePing(p.playerId, p.id));
  socket.on("canvas:painted", onPainted);
  socket.on("tutorial:updated", onTutorial);
  state.socket = socket;
}

// ---- 滑鼠、鍵盤、按鈕 ----

map.on("mousemove", (e) => {
  if (state.aiming) drawAim(e.latlng);
  else if (state.paint.bombArmed) drawBombAim(e.latlng);
});

// 點地圖：瞄準中就放技能、選護盾中就加護盾、噴漆模式就噴一發、開著 GPS 就不給點，不然就是走過去
map.on("click", (e) => {
  if (!state.me) return;
  if (state.aiming) castAt(state.aiming, e.latlng);
  else if (state.pickingShield) shieldAt(e.latlng);
  else if (state.paint.on) shootAt(e.latlng); // 噴漆模式點到空地（點到建築的在 onBuildingClick）
  else if (state.gpsWatch !== null) log("GPS 開著的時候位置跟著 GPS 走，要點地圖走路的話先關掉 GPS");
  else walkTo({ lat: e.latlng.lat, lng: e.latlng.lng });
});

$("gps").addEventListener("click", toggleGps);
$("end-round").addEventListener("click", endRoundNow);
for (const radio of document.querySelectorAll('input[name="next-boss"]')) radio.addEventListener("change", onNextBossMode);
$("round-end-close").addEventListener("click", () => {
  $("round-end").hidden = true;
});

// 右鍵（手機長按）：瞄準中就取消，不然就跳出隊伍標記的選單
map.on("contextmenu", (e) => {
  if (state.aiming || state.pickingShield || state.paint.bombArmed) cancelModes();
  else if (state.me) openPingMenu(e.latlng);
});

// 鍵盤：Esc 取消瞄準，1～6 選技能（在輸入框打字的時候不算）
document.addEventListener("keydown", (e) => {
  if (!state.me || e.target instanceof HTMLInputElement) return;
  if (e.key === "Escape") cancelModes();
  if (e.key === "b" || e.key === "B") toggleBomb();
  const n = Number(e.key);
  if (n >= 1 && n <= state.abilities.length) toggleAim(state.abilities[n - 1]);
});

// 登出。還沒設密碼的人登出之後就登不回這個角色了，先問一下
$("logout").addEventListener("click", () => {
  if (state.me && !state.me.hasPassword) {
    const sure = confirm("你還沒設密碼，登出之後就回不到這個角色了（名字也會一直被占著）。\n\n確定要登出嗎？想留著的話，先按「設密碼」。");
    if (!sure) return;
  }
  saveToken(null);
  location.reload();
});

// ---- 加到主畫面（PWA，見 public/pwa.js）----
// Android、電腦版 Chrome：按按鈕就跳出安裝的視窗
// iPhone、iPad：沒辦法用程式叫出來，按按鈕教他怎麼加
// 已經是從主畫面打開的，或是現在不能裝（例如用 http 的區網網址開），按鈕就不出來

function iosInstallSteps() {
  const steps = ["iPhone、iPad 要這樣加：", "1. 按瀏覽器的「分享」按鈕（一個方框、上面有箭頭）", "2. 往下滑，按「加入主畫面」"];
  if (!state.me) return steps.join("\n");
  // iPhone 從主畫面打開的時候，跟瀏覽器是分開記東西的，記不得現在這個角色
  const note = state.me.hasPassword
    ? "從主畫面打開的時候要再登入一次：按「我設過密碼，用密碼登入」，打一樣的名字跟密碼，就是同一個角色。"
    : "注意：從主畫面打開的時候，iPhone 記不得你現在這個角色，會變成一個新的人。想留著這個角色的話，先按上面的「🔒 設密碼」，到時候用名字跟密碼登回來就好。";
  return [...steps, "", note].join("\n");
}

function setupInstall() {
  const pwa = window.pwa;
  const btn = $("install");
  if (!pwa || pwa.standalone) return;
  const refresh = () => {
    btn.hidden = !(pwa.canPrompt() || pwa.isIOS);
  };
  btn.addEventListener("click", async () => {
    if (pwa.canPrompt()) {
      const outcome = await pwa.install();
      if (outcome === "accepted") log("加到主畫面了！之後從桌面那個圖示打開就好", "good");
      refresh();
    } else if (pwa.isIOS) {
      alert(iosInstallSteps());
    }
  });
  addEventListener("pwa:ready", refresh);
  addEventListener("pwa:installed", () => {
    btn.hidden = true;
  });
  refresh();
}

// ---- 進場畫面 ----

// 跟後端要一個預設名字（像「匿名的浣熊」）填進名字欄
async function suggestName() {
  try {
    const { nickname } = await api("GET", "/auth/name");
    $("guest-name").value = nickname;
  } catch {
    // 拿不到就留空，讓他自己打
  }
}

$("reroll").addEventListener("click", suggestName);

// 送出表單的時候先把按鈕鎖起來，免得手快按兩下開了兩個角色
async function submitOnce(form, work) {
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    await work();
  } finally {
    button.disabled = false;
  }
}

// 「開始玩」：名字（先幫你取好了）＋密碼（可填可不填）就進場
// 有填密碼的話：新名字就是註冊順便設好密碼，設過密碼的名字就是登回去（後端 POST /auth/guest 會分辨）
$("guest-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const form = new FormData(e.currentTarget);
  const password = String(form.get("password") ?? "");
  $("guest-error").textContent = "";
  submitOnce(e.currentTarget, async () => {
    try {
      const body = { nickname: form.get("nickname"), teamId: form.get("teamId") };
      if (password) body.password = password;
      const r = await api("POST", "/auth/guest", body);
      state.token = r.token;
      saveToken(r.token);
      $("guest-password").value = ""; // 密碼不要留在畫面上
      await enterGame();
      if (!r.created) log(`歡迎回來，${r.player.nickname}！`, "good");
      else if (r.player.hasPassword) log(`歡迎加入${teamName(r.player.teamId)}，${r.player.nickname}！密碼設好了，換手機也能用名字跟密碼登回來`, "good");
      else log(`歡迎加入${teamName(r.player.teamId)}，${r.player.nickname}！想換裝置也能玩的話，記得按上面的「設密碼」`, "good");
    } catch (err) {
      $("guest-error").textContent =
        err.code === "NICKNAME_TAKEN" && !password
          ? "這個名字已經有人用了。如果是你自己設過密碼的名字，把密碼填上就能登回去；不然按「🎲 換一個」"
          : err.message;
    }
  });
});

// 「用密碼登入」：設過密碼的人換裝置的時候用
$("login-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const form = new FormData(e.currentTarget);
  $("login-error").textContent = "";
  submitOnce(e.currentTarget, async () => {
    try {
      // 不給隊伍，這樣名字打錯的時候不會不小心開一個新角色
      const r = await api("POST", "/auth/login", { nickname: form.get("nickname"), password: form.get("password") });
      state.token = r.token;
      saveToken(r.token);
      await enterGame();
      log("登入成功", "good");
    } catch (err) {
      $("login-error").textContent =
        err.code === "TEAM_REQUIRED" ? "沒有這個名字。還沒玩過的話，回上一頁取個名字直接開始" : err.message;
    }
  });
});

// 兩種進場方式切換
function showLoginCard(which) {
  $("guest-form").hidden = which !== "guest";
  $("login-form").hidden = which !== "password";
}
$("to-password").addEventListener("click", () => showLoginCard("password"));
$("to-guest").addEventListener("click", () => showLoginCard("guest"));

// ---- 設定密碼（綁定帳號）----

// 上面那顆按鈕：還沒設過寫「設密碼」，設過了寫「改密碼」
function updateBindButton() {
  $("bind-open").hidden = false;
  $("bind-open").textContent = state.me.hasPassword ? "🔒 改密碼" : "🔒 設密碼";
}

$("bind-open").addEventListener("click", () => {
  const has = state.me.hasPassword;
  $("bind-title").textContent = has ? "改密碼" : "設定密碼";
  $("bind-text").textContent = has
    ? "輸入舊的密碼跟新的密碼。"
    : `設了密碼之後，換手機或清掉瀏覽器資料，也能用「${state.me.nickname}」加上這個密碼登回來。不設也可以繼續玩。`;
  $("bind-old").hidden = !has;
  $("bind-old").querySelector("input").required = has;
  $("bind-error").textContent = "";
  $("bind-form").reset();
  $("bind-dialog").hidden = false;
});

$("bind-close").addEventListener("click", () => {
  $("bind-dialog").hidden = true;
});

$("bind-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const form = new FormData(e.currentTarget);
  $("bind-error").textContent = "";
  submitOnce(e.currentTarget, async () => {
    try {
      const body = { password: form.get("password") };
      if (state.me.hasPassword) body.oldPassword = form.get("oldPassword");
      await api("POST", "/players/me/password", body);
      const first = !state.me.hasPassword;
      state.me.hasPassword = true;
      updateBindButton();
      $("bind-dialog").hidden = true;
      log(first ? `密碼設好了，之後換裝置用「${state.me.nickname}」跟這個密碼就能登入` : "密碼改好了", "good");
    } catch (err) {
      $("bind-error").textContent = err.message;
    }
  });
});

// ---- 開始 ----

// 登入成功之後：拿自己的資料、把畫面上要登入才有的東西打開、拿地圖上的一切，最後接上即時連線
async function enterGame() {
  state.me = await api("GET", "/players/me");
  $("login").hidden = true;
  $("logout").hidden = false;
  updateBindButton();
  $("ink").hidden = false;
  const { amount, everySec } = state.me.inkRegen;
  $("ink").title = amount > 0 ? `墨水每 ${everySec} 秒自己回 ${amount}，滿了就不回` : "墨水不會自己回，要去補給點補";
  $("me").textContent = `${state.me.nickname}（${state.me.team.name}）`;
  $("me").style.setProperty("--team", state.me.team.color);
  fillMySettings();
  setInk(state.me.ink);
  $("gps").hidden = false;
  $("host-section").hidden = !adminKey; // 網址有帶主持人密碼才顯示
  if (adminKey && bossChoices.size === 0) loadBossChoices().catch((err) => log(`大魔王的選單拿不到：${err.message}`, "error"));
  $("trade-section").hidden = false;
  const { items: catalog } = await api("GET", "/items");
  for (const it of catalog) state.catalog.set(it.code, it);
  await Promise.all([loadCells(), loadLandmarks(), loadAbilities(), loadItems(), loadTrades(), loadProgress().catch(() => {})]);
  if (state.me.lastLat != null) setPosition({ lat: state.me.lastLat, lng: state.me.lastLng });
  hint(idleHint());
  $("paint-section").hidden = false;
  connectSocket();
}

// 一打開頁面就跑：拿地圖大小跟隊伍、畫校園外框、開始定時更新；之前登入過的話直接進遊戲
async function boot() {
  setupInstall();
  const { campus, teams } = await api("GET", "/map/grid");
  state.grid = campus;
  for (const t of teams) state.teams.set(t.id, t);
  // 角色清單：換角色的選單、地圖上的動物
  const { avatars } = await api("GET", "/avatars");
  for (const a of avatars) state.avatars.set(a.id, a);
  $("avatar-select").replaceChildren(
    ...avatars.map((a) => {
      const option = el("option", `${a.emoji} ${a.name}`);
      option.value = a.id;
      return option;
    }),
  );
  // 隊伍選單：第一個是隨機分派，後面只列新玩家能選的隊伍
  // （以前留下來的舊隊伍還是要記著顏色，舊帳號的格子才畫得出來）
  const randomOption = el("option", "隨機分派（人少的隊優先）");
  randomOption.value = "random";
  $("team-select").replaceChildren(
    randomOption,
    ...teams.filter((t) => t.joinable !== false).map((t) => {
      const option = el("option", t.name);
      option.value = t.id;
      return option;
    }),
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
    pruneTeammates();
    // 倒數到 0 了還沒收到結算（例如還沒登入、沒有即時連線），就自己去問一下現在第幾局
    if (state.round?.endsAt && new Date(state.round.endsAt).getTime() <= Date.now() + state.clockOffset) loadRounds();
  }, 5000);
  // 技能冷卻跟這一局的倒數，每 0.25 秒跳一次
  setInterval(() => {
    tickCooldowns();
    tickRound();
    tickBomb();
  }, 250);

  state.token = loadToken();
  if (state.token) {
    try {
      await enterGame();
      return;
    } catch (err) {
      // 只有後端說「這張通行證不能用了」才丟掉。網路剛好斷掉之類的就留著，
      // 不然沒設密碼的人網路閃一下就再也回不到自己的角色了
      if (err.code !== "UNAUTHORIZED") {
        hint("連不上伺服器，等一下重新整理再試");
        log(`進不了遊戲：${err.message}`, "error");
        return;
      }
      saveToken(null);
      state.token = null;
    }
  }
  hint("取個名字就可以開始玩");
  suggestName();
  $("login").hidden = false;
}

boot().catch((err) => log(`載入失敗：${err.message}`, "error"));

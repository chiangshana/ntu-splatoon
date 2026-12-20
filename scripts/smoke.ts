// 端到端測試：真的去叫後端的 API，用三個玩家（alice、dave 同一隊，bob 另一隊）把主要的玩法全部走一輪，包含 3D 畫布
// 最後再測免密碼進場、角色跟隊友位置、大螢幕、成就跟本局任務、縮時回放、隊伍標記、加到手機主畫面、新手教學、本局大魔王（含主持人的選單）
// 每一個 check 就是一個檢查，最後全部都 PASS 才算過
//
// 要一個全新的資料庫才會過，兩種準備方法：
//   npm run demo -- --reset --no-open（會清掉 demo 的資料）
//   或 npm run db:reset（會清空你自己的資料庫！）再 npm run dev
// 然後另開一個終端機跑 npm run test:e2e。後端不是開在 3000 的話：BASE=http://localhost:xxxx npm run test:e2e
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { io } from "socket.io-client";
import { LANDMARKS } from "../prisma/landmarks";
import { nearestBuilding } from "../src/buildings";
import { campusMap } from "../src/campus";
import { insideRings } from "../src/domain/campus";
import { cellCenter, cellId, distanceMeters, type CampusGrid } from "../src/domain/geo";

const BASE = process.env.BASE ?? "http://localhost:3000";
let failures = 0;

// 印出 PASS 或 FAIL，失敗的話順便印出實際拿到什麼，比較好查
function check(name: string, ok: unknown, extra?: unknown): void {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && extra !== undefined ? "  →  " + JSON.stringify(extra) : ""}`);
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 叫 API 的小工具。回傳的 JSON 不寫型別，測試裡直接拿欄位來比
async function api(
  method: string,
  path: string,
  token?: string | null,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; json: any }> {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

// 主持人密碼：不知道後端是用哪一種方式開的，所以幾個可能的都試試看
// 環境變數或 .env 裡的 ADMIN_KEY → npm run demo 存在 .data/admin-key 的 → 開發時的預設值 dev-admin
try {
  process.loadEnvFile();
} catch {
  // 沒有 .env 也沒關係
}
const ADMIN_KEY_GUESSES = [
  process.env.ADMIN_KEY,
  existsSync(join(__dirname, "../.data/admin-key")) ? readFileSync(join(__dirname, "../.data/admin-key"), "utf8").trim() : undefined,
  "dev-admin",
].filter((k): k is string => Boolean(k));

// 用主持人密碼結束第 roundId 局；密碼不對（401）就換下一個試
// nextBosses 是下一局的大魔王：預設不要（大魔王要塗 15 層，前面的測試是照一般的 5 層寫的），給 null 就讓後端隨機挑
async function endRoundAsAdmin(roundId: number, nextBosses: string[] | null = []) {
  let last = { status: 0, json: null as any };
  const body = nextBosses === null ? { roundId } : { roundId, nextBosses };
  for (const key of ADMIN_KEY_GUESSES) {
    last = await api("POST", "/admin/round/end", null, body, { "X-Admin-Key": key });
    if (last.status !== 401) return last;
  }
  return last;
}

// 連上 Socket.IO，收到的事件都先存起來，之後用 take 拿出來看
function connect(token: string) {
  const socket = io(BASE, { auth: { token }, transports: ["websocket"], reconnection: false });
  const events: { event: string; payload: any }[] = [];
  socket.onAny((event: string, payload: unknown) => events.push({ event, payload }));
  const ready = new Promise<void>((resolve, reject) => {
    socket.on("connect", () => resolve());
    socket.on("connect_error", (e) => reject(e));
  });
  const emit = (event: string, body: unknown) => new Promise<any>((resolve) => socket.emit(event, body, resolve));
  const take = (name: string) => {
    const got = events.filter((e) => e.event === name);
    events.splice(0, events.length, ...events.filter((e) => e.event !== name));
    return got.map((e) => e.payload);
  };
  return { socket, ready, emit, take };
}

// 校園裡找一塊空地（附近 40 公尺都沒有建築），測「標在空地上」用
function findOpenSpot(g: CampusGrid) {
  for (let row = 0; row < g.rows; row++) {
    for (let col = 0; col < g.cols; col++) {
      const p = cellCenter(row, col, g);
      if (insideRings(p, campusMap.rings) && !nearestBuilding(p, 40)) return p;
    }
  }
  throw new Error("校園裡找不到空地");
}

function parseCell(id: string) {
  const m = /^r(\d+)c(\d+)$/.exec(id);
  if (!m) throw new Error(`格子 id 格式不對：${id}`);
  return { row: Number(m[1]), col: Number(m[2]) };
}

async function main() {
  // ---- 基本 ----
  check("GET /health", (await api("GET", "/health")).json?.ok === true);
  const grid = await api("GET", "/map/grid");
  // 全新的資料庫只會有 config.ts 裡的 4 隊，都可以加入
  const joinable = (grid.json?.teams ?? []).filter((x: any) => x.joinable);
  check(
    "GET /map/grid 有地圖、4 隊都可以加入、OSM 的出處",
    grid.json?.campus?.rows > 0 && grid.json?.teams?.length === 4 && joinable.length === 4 && grid.json?.attribution?.includes("OpenStreetMap"),
    grid.json,
  );
  // 下面用前兩隊：RED 是 alice、dave 那隊，BLUE 是 bob 那隊（名字沿用以前紅隊、藍隊的習慣）
  const RED: string = joinable[0].id;
  const BLUE: string = joinable[1].id;
  const g: CampusGrid = grid.json.campus;
  const at = (row: number, col: number, accuracy = 10) => ({ ...cellCenter(row, col, g), accuracy });
  const atPlace = (p: { lat: number; lng: number }, accuracy = 10) => ({ lat: p.lat, lng: p.lng, accuracy });
  const boundary = await api("GET", "/map/boundary");
  check(
    "GET /map/boundary 是台大校總區的 MultiPolygon",
    boundary.json?.geometry?.type === "MultiPolygon" && boundary.json?.properties?.osmRelation === 4007738,
    boundary.json?.properties,
  );

  // ---- demo 頁面 ----
  for (const path of ["/", "/demo.js", "/demo.css", "/vendor/leaflet/leaflet.js", "/vendor/leaflet/leaflet.css", "/socket.io/socket.io.js"]) {
    const res = await fetch(BASE + path);
    check(`demo 頁面要用的 ${path} 拿得到`, res.ok, res.status);
  }
  // 3D 版（public/play/）有放的話：打開網址（/）要直接轉去 /play/，網址後面的 ?admin=… 要跟著帶過去
  if ((await fetch(BASE + "/play/index.html", { method: "HEAD" })).ok) {
    for (const path of ["/play/", "/play/play.js", "/play/play.css", "/vendor/maplibre/maplibre-gl.js", "/vendor/maplibre/maplibre-gl.css", "/index.html"]) {
      const res = await fetch(BASE + path);
      check(`3D 頁面要用的 ${path} 拿得到`, res.ok, res.status);
    }
    const home = await fetch(BASE + "/?admin=abc123", { redirect: "manual" });
    check("打開網址（/）會轉去 3D 版，?admin= 有跟著帶過去", home.status === 302 && home.headers.get("location") === "/play/?admin=abc123", {
      status: home.status,
      location: home.headers.get("location"),
    });
  }

  // ---- 登入 ----
  const a1 = await api("POST", "/auth/login", null, { nickname: "alice", password: "pass1234", teamId: RED });
  check("alice 第一次登入 = 註冊 (201)", a1.status === 201 && a1.json?.created === true, a1);
  const a2 = await api("POST", "/auth/login", null, { nickname: "alice", password: "pass1234" });
  check("alice 再登入 (200)", a2.status === 200 && a2.json?.created === false, a2);
  const a3 = await api("POST", "/auth/login", null, { nickname: "alice", password: "wrong-pw" });
  check("密碼錯 → WRONG_PASSWORD", a3.status === 401 && a3.json?.error?.code === "WRONG_PASSWORD", a3);
  const a4 = await api("POST", "/auth/login", null, { nickname: "carol", password: "pass1234" });
  check("新暱稱沒帶 teamId → TEAM_REQUIRED", a4.status === 400 && a4.json?.error?.code === "TEAM_REQUIRED", a4);
  const a5 = await api("POST", "/auth/login", null, { nickname: "x" });
  check("缺密碼 → BAD_REQUEST", a5.status === 400 && a5.json?.error?.code === "BAD_REQUEST", a5);
  // 擋亂試密碼：用另一個帳號試，不要把 alice 鎖住
  const d1 = await api("POST", "/auth/login", null, { nickname: "dave", password: "pass1234", teamId: RED });
  check("dave 註冊紅隊", d1.status === 201, d1);
  const wrongTries = [];
  for (let i = 0; i < 6; i++) {
    wrongTries.push(await api("POST", "/auth/login", null, { nickname: "dave", password: `guess-${i}` }));
  }
  check("前 5 次密碼錯都是 WRONG_PASSWORD", wrongTries.slice(0, 5).every((r) => r.json?.error?.code === "WRONG_PASSWORD"), wrongTries.slice(0, 5));
  const blocked = wrongTries[5];
  check("錯太多次 → 429 TOO_MANY_ATTEMPTS，有說幾點可以再試", blocked.status === 429 && blocked.json?.error?.code === "TOO_MANY_ATTEMPTS" && !!blocked.json?.error?.details?.retryAt, blocked);
  const d2 = await api("POST", "/auth/login", null, { nickname: "dave", password: "pass1234" });
  check("被擋的時候密碼對也要等", d2.status === 429, d2);
  const a6 = await api("POST", "/auth/login", null, { nickname: "alice", password: "pass1234" });
  check("別的帳號不受影響", a6.status === 200, a6);
  const b1 = await api("POST", "/auth/login", null, { nickname: "bob", password: "pass1234", teamId: BLUE });
  check("bob 註冊藍隊", b1.status === 201, b1);
  const A: string = a1.json.token;
  const B: string = b1.json.token;
  // 墨水會自己回復，測試跑久一點數字可能多幾點，所以比「至少多少、最多多少」
  const regen: { amount: number; everySec: number } = a1.json.player.inkRegen;
  check("玩家資料有墨水回復的規則", regen?.everySec > 0, a1.json.player);
  const startedAt = Date.now();
  const inkNear = (actual: number, expected: number) =>
    actual >= expected && actual <= expected + regen.amount * Math.ceil((Date.now() - startedAt) / 1000 / regen.everySec);
  check("沒帶 token → 401", (await api("GET", "/players/me")).status === 401);
  check("沒有的 API → 404", (await api("GET", "/nope", A)).status === 404);

  // ---- 地圖 ----
  const mapA = (await api("GET", "/map/cells", A)).json.cells;
  const campusIds = new Set<string>(mapA.map((c: any) => c.id));
  const score0 = (await api("GET", "/map/score")).json;
  check(
    "/map/cells 只有校園裡的格子，數量跟記分板的 totalCells 一樣",
    mapA.length > 500 && mapA.length === score0.totalCells,
    { cells: mapA.length, totalCells: score0.totalCells },
  );
  check("一開始每隊都是 0 格", score0.teams.every((t: any) => t.cells === 0), score0);
  const lm0 = (await api("GET", "/map/landmarks", A)).json.landmarks;
  const tower = lm0.find((l: any) => l.name === "圖書館高塔");
  check("地標列表有圖書館高塔，看不到神廟", tower && !lm0.some((l: any) => l.type === "SHRINE"), lm0.map((l: any) => l.name));
  const towerCell: string = tower.cellId;
  const t = parseCell(towerCell);
  const midCell = cellId(t.row, t.col + 2);
  const bobCell = cellId(t.row, t.col + 3);
  check("（測試前提）圖書館東邊的 3 格都在校園裡", [1, 2, 3].every((d) => campusIds.has(cellId(t.row, t.col + d))));

  // ---- Socket 連線 ----
  let rejected = false;
  try {
    await connect("bad-token").ready;
  } catch (e) {
    rejected = (e as Error).message === "UNAUTHORIZED";
  }
  check("Socket 用錯的 token 連不上", rejected);
  const sa = connect(A);
  const sb = connect(B);
  await Promise.all([sa.ready, sb.ready]);
  check("Socket alice、bob 都連上了", sa.socket.connected && sb.socket.connected);

  // ---- 走路佔領 + 高塔視野 ----
  const l1 = await sa.emit("location:update", at(t.row, t.col));
  check(
    "alice 走到圖書館高塔那格，塗到了",
    l1.ok && l1.data.accepted && l1.data.claimed && l1.data.cellId === towerCell && l1.data.ink === 95,
    l1,
  );
  await wait(200);
  const revealed = sa.take("cells:revealed").flatMap((p) => p.cells);
  check("佔到高塔 → alice 隊開了一大片視野", revealed.length > 100, revealed.length);
  check("cells:revealed 裡有高塔那格而且是紅隊的", revealed.some((c: any) => c.id === towerCell && c.ownerTeamId === RED));
  check("開視野不會開到校園外面的格子", revealed.every((c: any) => campusIds.has(c.id)));

  const l2 = await api("POST", "/players/me/location", B, at(t.row, t.col + 3));
  const bobSpentAt = Date.now();
  check("bob（REST 備援）在圖書館東邊第 3 格塗了藍色", l2.json?.claimed === true && l2.json?.cellId === bobCell, l2);
  await wait(200);
  const aSawBob = sa.take("cells:updated").flatMap((p) => p.cells);
  check("alice 隊看得到那格，所以收到 bob 塗色的 cells:updated", aSawBob.some((c: any) => c.id === bobCell && c.ownerTeamId === BLUE), aSawBob);
  sb.take("cells:revealed");

  // ---- 技能 ----
  const iceCells = [0, 1, 2, 3].map((d) => cellId(t.row, t.col + d));
  const c1 = await sa.emit("ability:cast", { ability: "ice", direction: { x: 1, y: 0, z: 0 }, distance: 120, origin: { x: 0, z: 0 } });
  check("冰霜長槍往東 120 公尺：打到同一列的 4 格", c1.ok && iceCells.every((id) => c1.data.cellIds.includes(id)), c1);
  check(
    "自己的跟剛被搶的（冷卻中）不算，真的塗到中間 2 格",
    c1.ok && JSON.stringify([...c1.data.affected].sort()) === JSON.stringify([cellId(t.row, t.col + 1), midCell].sort()),
    c1.data?.affected,
  );
  check("扣了 15 墨水 → 80", c1.ok && inkNear(c1.data.ink, 80), c1.data?.ink);
  await wait(200);
  const bCast = sb.take("ability:cast");
  check("bob 看得到打到的格子，所以收到 ability:cast 可以播特效", bCast.length === 1 && bCast[0].ability === "ice", bCast);
  check(
    "ability:cast 的 origin 是後端算的，不是前端亂傳的 (0,0)",
    bCast[0] && Math.abs(bCast[0].origin.x - (t.col + 0.5) * g.cellSizeMeters) < 0.01,
    bCast[0]?.origin,
  );
  check("alice 自己也會收到 ability:cast", sa.take("ability:cast").length === 1);
  const bUpd = sb.take("cells:updated").flatMap((p) => p.cells);
  check("bob 收到中間那格變紅色", bUpd.some((c: any) => c.id === midCell && c.ownerTeamId === RED), bUpd);

  const c2 = await sa.emit("ability:cast", { ability: "ice", direction: { x: 1, z: 0 }, distance: 120 });
  check("馬上再放 → COOLDOWN", !c2.ok && c2.error?.code === "COOLDOWN" && c2.error?.details?.readyAt, c2);
  const c3 = await sa.emit("ability:cast", { ability: "thunder", direction: { x: 1, z: 0 }, distance: 5 });
  check("比 minRange 近 → TOO_CLOSE", !c3.ok && c3.error?.code === "TOO_CLOSE", c3);
  const c4 = await sa.emit("ability:cast", { ability: "fireball", direction: { x: 1, z: 0 }, distance: 50 });
  check("沒有的技能 → BAD_REQUEST", !c4.ok && c4.error?.code === "BAD_REQUEST", c4);
  const c5 = await sa.emit("ability:cast", { ability: "beam", direction: { x: 0, z: 0 }, distance: 50 });
  check("方向是 0 → BAD_DIRECTION", !c5.ok && c5.error?.code === "BAD_DIRECTION", c5);

  // ---- 戰爭迷霧、記分板 ----
  const bView = Object.fromEntries((await api("GET", "/map/cells", B)).json.cells.map((c: any) => [c.id, c]));
  check(
    "bob 看不到高塔那格（在迷霧裡），只拿到位置",
    bView[towerCell].visible === false && bView[towerCell].ownerTeamId === null && typeof bView[towerCell].centerLat === "number",
    bView[towerCell],
  );
  check("bob 看得到中間那格是紅隊的", bView[midCell].visible === true && bView[midCell].ownerTeamId === RED, bView[midCell]);
  const score1 = (await api("GET", "/map/score")).json.teams;
  const cellsOf = (id: string) => score1.find((x: any) => x.id === id)?.cells;
  check("記分板：紅隊 3 格、藍隊 1 格", cellsOf(RED) === 3 && cellsOf(BLUE) === 1, score1);
  const board = (await api("GET", "/map/leaderboard")).json.players;
  check(
    "排行榜：alice 第一（3 格）、bob 第二（1 格），不用登入",
    board[0]?.nickname === "alice" && board[0]?.cells === 3 && board[1]?.nickname === "bob" && board[1]?.cells === 1,
    board,
  );
  const catalog = (await api("GET", "/items")).json.items;
  check("GET /items 有三種道具的名字，不用登入", catalog.length === 3 && catalog.every((it: any) => it.name), catalog);

  const abil = (await api("GET", "/abilities", A)).json.abilities;
  check("GET /abilities：六招、順序跟前端一樣", abil.map((x: any) => x.id).join() === "ice,thunder,meteor,beam,snare,glacier", abil.map((x: any) => x.id));
  check("GET /abilities：ice 在冷卻，其他沒有", abil[0].readyAt !== null && abil.slice(1).every((x: any) => x.readyAt === null), abil.map((x: any) => x.readyAt));

  // ---- 神廟 + 道具（神廟是隱藏的，位置直接看 prisma/landmarks.ts） ----
  const shrine = LANDMARKS.find((l) => l.type === "SHRINE")!;
  const s1 = await sa.emit("location:update", atPlace(shrine));
  check("alice 瞬間跑到神廟 → TOO_FAST（不觸發任何事）", s1.ok && s1.data.accepted === false && s1.data.reason === "TOO_FAST", s1);
  const s2 = await sa.emit("location:update", atPlace(shrine));
  check("下一次就正常：找到神廟、拿到 SHIELD", s2.ok && s2.data.accepted && s2.data.shrines?.[0]?.itemCode === "SHIELD", s2);
  const shrineCell: string = s2.data.cellId;
  await wait(200);
  check("alice 收到 shrine:found", sa.take("shrine:found").length === 1);
  const s3 = await sa.emit("location:update", atPlace(shrine));
  check("神廟每人只能領一次", s3.ok && s3.data.shrines.length === 0, s3);
  const invA = (await api("GET", "/inventory", A)).json.items;
  check("alice 背包有 1 個護盾", invA.length === 1 && invA[0].code === "SHIELD" && invA[0].quantity === 1, invA);
  const lmA = (await api("GET", "/map/landmarks", A)).json.landmarks;
  const lmB = (await api("GET", "/map/landmarks", B)).json.landmarks;
  check(
    "alice 找到神廟後地標列表看得到它，bob 看不到",
    lmA.some((l: any) => l.type === "SHRINE") && !lmB.some((l: any) => l.type === "SHRINE"),
    { a: lmA.length, b: lmB.length },
  );

  const u1 = await api("POST", "/inventory/SHIELD/use", A, { cellId: shrineCell });
  check("alice 在神廟那格用護盾", u1.status === 200 && u1.json?.action?.kind === "SHIELD_CELL", u1);
  const u2 = await api("POST", "/inventory/SHIELD/use", A, { cellId: shrineCell });
  check("護盾用完了再用 → NOT_ENOUGH_ITEMS", u2.status === 409 && u2.json?.error?.code === "NOT_ENOUGH_ITEMS", u2);
  const shieldAfter = (await api("GET", "/map/cells", A)).json.cells.find((c: any) => c.id === shrineCell);
  check("失敗的那次整筆取消，護盾時間沒被延長", shieldAfter.shieldUntil === u1.json.action.until, {
    now: shieldAfter.shieldUntil,
    first: u1.json.action.until,
  });
  const u3 = await api("POST", "/inventory/SHIELD/use", B, {});
  check("沒有道具也沒指定格子 → NEED_TARGET 先擋", u3.status === 409 && u3.json?.error?.code === "NEED_TARGET", u3);

  await sb.emit("location:update", atPlace(shrine));
  const bs = await sb.emit("location:update", atPlace(shrine));
  check("bob 也找到神廟，但那格有護盾塗不掉", bs.ok && bs.data.shrines.length === 1 && bs.data.claimed === false, bs);

  // ---- 交易 ----
  const t1 = await api("POST", "/trades", B, { toNickname: "alice", give: [{ code: "SHIELD", quantity: 1 }] });
  check("bob 把護盾送給 alice（發起交易）", t1.status === 201 && t1.json?.status === "PENDING", t1);
  await wait(200);
  check("alice 收到 trade:incoming", sa.take("trade:incoming").length === 1);
  const t2 = await api("POST", "/trades", B, { toNickname: "alice", give: [{ code: "SHIELD", quantity: 5 }] });
  check("給超過自己有的 → NOT_ENOUGH_ITEMS", t2.status === 409, t2);
  const t3 = await api("POST", "/trades", B, { toNickname: "bob", give: [{ code: "SHIELD", quantity: 1 }] });
  check("跟自己交易 → SELF_TRADE", t3.json?.error?.code === "SELF_TRADE", t3);
  const ta = await api("POST", `/trades/${t1.json.id}/accept`, B);
  check("發起的人不能自己按接受 → TRADE_CLOSED", ta.status === 409, ta);
  const [acc1, acc2] = await Promise.all([
    api("POST", `/trades/${t1.json.id}/accept`, A),
    api("POST", `/trades/${t1.json.id}/accept`, A),
  ]);
  check("同時按兩次接受，只有一次成功", [acc1.status, acc2.status].sort().join() === "200,409", [acc1, acc2]);
  const invA2 = (await api("GET", "/inventory", A)).json.items;
  const invB2 = (await api("GET", "/inventory", B)).json.items;
  check("交易後 alice 有護盾、bob 沒了", invA2[0]?.quantity === 1 && invB2.length === 0, { invA2, invB2 });
  await wait(200);
  check("兩邊都收到 trade:updated", sa.take("trade:updated").length >= 1 && sb.take("trade:updated").length >= 1);
  check("GET /trades 看得到這筆", (await api("GET", "/trades", A)).json.trades.length === 1);

  // ---- 補給點 ----
  const restaurant = lmA.find((l: any) => l.supplyKind === "RESTAURANT");
  await sa.emit("location:update", atPlace(restaurant));
  const r2 = await sa.emit("location:update", atPlace(restaurant));
  check(`alice 走到${restaurant.name}，順便塗了那格`, r2.ok && r2.data.claimed && inkNear(r2.data.ink, 70), r2);
  const sup1 = await api("POST", `/landmarks/${restaurant.id}/supply`, A);
  check(
    "在餐廳補墨水，補滿到 100",
    sup1.status === 200 && sup1.json.ink === 100 && inkNear(100 - sup1.json.added, 70),
    sup1,
  );
  const sup2 = await api("POST", `/landmarks/${restaurant.id}/supply`, A);
  check("剛補過馬上再補 → COOLDOWN（會帶 readyAt）", sup2.status === 409 && sup2.json?.error?.code === "COOLDOWN" && sup2.json?.error?.details?.readyAt, sup2);
  const fountain = lmA.find((l: any) => l.supplyKind === "WATER_FOUNTAIN");
  const sup3 = await api("POST", `/landmarks/${fountain.id}/supply`, A);
  check("飲水機太遠 → TOO_FAR", sup3.status === 409 && sup3.json?.error?.code === "TOO_FAR", sup3);

  // ---- 圈圈技能 ----
  const gl = await sa.emit("ability:cast", { ability: "glacier", direction: { x: 0, z: -1 }, distance: 0 });
  check("冰川王冠放在腳下：幫自己的餐廳那格加護盾", gl.ok && gl.data.affected.includes(r2.data.cellId), gl);
  const [sn1, sn2] = await Promise.all([
    sa.emit("ability:cast", { ability: "snare", direction: { x: 1, z: 0 }, distance: 60 }),
    sa.emit("ability:cast", { ability: "snare", direction: { x: 1, z: 0 }, distance: 60 }),
  ]);
  check(
    "同時放兩次電能陷阱，只有一次成功、另一次 COOLDOWN",
    [sn1.ok, sn2.ok].filter(Boolean).length === 1 && [sn1, sn2].some((r) => r.error?.code === "COOLDOWN"),
    [sn1, sn2],
  );
  const mt = await api("POST", "/abilities/meteor/cast", A, { direction: { x: 0, z: 1 }, distance: 100 });
  check("REST 備援放燼火隕落", mt.status === 200 && inkNear(mt.json.ink, 15), mt);
  const bm = await sa.emit("ability:cast", { ability: "beam", direction: { x: 1, z: 0 }, distance: 100 });
  check("墨水 15 放不了光束（40）→ NOT_ENOUGH_INK", !bm.ok && bm.error?.code === "NOT_ENOUGH_INK", bm);

  // ---- GPS 雜訊、校園外 ----
  const bad = await sa.emit("location:update", { ...atPlace(restaurant), accuracy: 500 });
  check("GPS 誤差 500 公尺 → INACCURATE", bad.ok && bad.data.reason === "INACCURATE", bad);
  check("（測試前提）r0c0 在網格裡但不在校園裡", !campusIds.has("r0c0"));
  await sa.emit("location:update", at(0, 0));
  const edge = await sa.emit("location:update", at(0, 0));
  check("走到網格裡、但在校園邊界外 → cellId 是 null，不會塗", edge.ok && edge.data.accepted && edge.data.cellId === null, edge);
  const oc = await sa.emit("ability:cast", { ability: "thunder", direction: { x: 1, z: 0 }, distance: 50 });
  check("在校園外放技能 → OUTSIDE_CAMPUS", !oc.ok && oc.error?.code === "OUTSIDE_CAMPUS", oc);
  const far = { lat: g.originLat + 0.005, lng: g.originLng + 0.005, accuracy: 10 };
  await sa.emit("location:update", far);
  const out = await sa.emit("location:update", far);
  check("走出整個網格 → cellId 也是 null", out.ok && out.data.accepted && out.data.cellId === null, out);

  // ---- 墨水自己回復（bob 一開始塗了一格剩 95，之後都沒花墨水） ----
  await wait(Math.max(0, bobSpentAt + regen.everySec * 1000 + 500 - Date.now()));
  const bobInk = (await api("GET", "/players/me", B)).json.ink;
  check(`過了 ${regen.everySec} 秒，bob 的墨水自己回了（95 → ${bobInk}）`, bobInk > 95 && bobInk <= 100, bobInk);

  // ---- 一局結束：結算、地圖清空、開下一局 ----
  const rounds0 = (await api("GET", "/rounds")).json;
  check(
    "GET /rounds：現在是第 1 局、有結束時間，還沒有打完的局，不用登入",
    rounds0?.current?.id === 1 && new Date(rounds0.current.endsAt) > new Date() && rounds0.history.length === 0,
    rounds0,
  );
  const boss0 = rounds0?.current?.bosses ?? [];
  // 一局幾隻大魔王照後端的設定（config.ts 的 bosses.perRound，12/20 起預設 0 隻）
  const bossPerRound: number = (await api("GET", "/map/boss-candidates")).json?.perRound ?? -1;
  check(
    `第 1 局開機的時候照設定挑大魔王（一局 ${bossPerRound} 隻）：有名字、要塗 15 層、塗滿加 50 分、兩隻隔 250 公尺以上`,
    boss0.length === bossPerRound && new Set(boss0.map((b: any) => b.buildingId)).size === boss0.length &&
      boss0.every((b: any) => b.name && !b.name.includes("#") && b.maxHp === 15 && b.bonusScore === 50 && typeof b.lat === "number") &&
      (boss0.length < 2 || distanceMeters(boss0[0], boss0[1]) >= 250),
    { bossPerRound, boss0 },
  );
  const canvasBoss0 = (await api("GET", "/map/canvas")).json?.bosses ?? [];
  check("GET /map/canvas 也有這局的大魔王", canvasBoss0.map((b: any) => b.buildingId).join() === boss0.map((b: any) => b.buildingId).join(), canvasBoss0);
  const noKey = await api("POST", "/admin/round/end", A, { roundId: 1 }, { "X-Admin-Key": "wrong" });
  check("主持人密碼不對不能結束這一局 → NOT_ADMIN", noKey.status === 401 && noKey.json?.error?.code === "NOT_ADMIN", noKey);

  // 先留一筆還沒回覆的交易，結算之後應該要被取消
  const pending = await api("POST", "/trades", A, { toNickname: "bob", give: [{ code: "SHIELD", quantity: 1 }] });
  const scoreBefore = (await api("GET", "/map/score")).json.teams;
  const end = await endRoundAsAdmin(1);
  check("主持人結束第 1 局，馬上開第 2 局", end.status === 200 && end.json?.round?.id === 1 && end.json?.next?.id === 2, end);
  const result = end.json?.round?.result;
  check(
    "結算的格子數跟結束前的記分板一樣",
    scoreBefore.every((t: any) => result?.teams?.find((x: any) => x.id === t.id)?.cells === t.cells),
    { scoreBefore, result },
  );
  const [first, second] = [...scoreBefore].sort((a: any, b: any) => b.cells - a.cells);
  check("格子比較多的那隊贏", result?.winnerTeamId === (first.cells > second.cells ? first.id : null), result);
  check("MVP 第一名是 alice", result?.mvp?.[0]?.nickname === "alice", result?.mvp);
  check("這局沒人玩 3D 畫布，所以照格子數決定（decidedBy: cells）", result?.decidedBy === "cells", result?.decidedBy);
  await wait(200);
  check("alice、bob 都收到 round:ended", sa.take("round:ended").length === 1 && sb.take("round:ended").length === 1);

  const scoreAfter = (await api("GET", "/map/score")).json.teams;
  check("新的一局每隊都是 0 格", scoreAfter.every((t: any) => t.cells === 0), scoreAfter);
  const mapAfter = (await api("GET", "/map/cells", A)).json.cells;
  check("迷霧回來了，alice 一格都看不到", mapAfter.every((c: any) => c.visible === false));
  const meAfter = (await api("GET", "/players/me", A)).json;
  check("墨水補滿", meAfter.ink === 100, meAfter.ink);
  check("背包清空", (await api("GET", "/inventory", A)).json.items.length === 0);
  check("神廟又藏起來了", !(await api("GET", "/map/landmarks", A)).json.landmarks.some((l: any) => l.type === "SHRINE"));
  const tradesAfter = (await api("GET", "/trades", A)).json.trades;
  check("還沒回覆的交易被取消了", tradesAfter.find((t: any) => t.id === pending.json?.id)?.status === "CANCELLED", tradesAfter);
  check("排行榜清空了", (await api("GET", "/map/leaderboard")).json.players.length === 0);
  const rounds1 = (await api("GET", "/rounds")).json;
  check("GET /rounds：現在第 2 局，第 1 局的結果查得到", rounds1.current?.id === 2 && rounds1.history[0]?.id === 1, rounds1);

  await sa.emit("location:update", atPlace(shrine));
  const again = await sa.emit("location:update", atPlace(shrine));
  check("新的一局可以再找一次神廟，也可以馬上塗色", again.ok && again.data.shrines.length === 1 && again.data.claimed, again);

  // ---- 3D 畫布（組內規格書 v1.1，第 9 節的聯合驗收也在這裡） ----
  const bres = await fetch(BASE + "/map/buildings");
  const bdata: any = await bres.json();
  check(
    "GET /map/buildings：全校建築的 GeoJSON，不用登入，叫瀏覽器記起來",
    bres.ok && bdata.type === "FeatureCollection" && bdata.features.length > 50 && /max-age/.test(bres.headers.get("cache-control") ?? ""),
    { status: bres.status, count: bdata.features?.length },
  );
  const lib = bdata.features.find((f: any) => f.properties.name === "總圖書館");
  const hall = bdata.features.find((f: any) => f.properties.name === "普通教學館");
  check("清冊裡有總圖書館跟普通教學館", lib && hall);
  const libShot = { lat: lib.properties.centroidLat, lng: lib.properties.centroidLng, mode: "SINGLE", buildingId: lib.properties.id };
  const ground = { ...cellCenter(t.row, t.col + 2, g), mode: "SINGLE" }; // 地上隨便一個校園裡的點

  const cv0 = (await api("GET", "/map/canvas")).json;
  check(
    "GET /map/canvas：第 2 局還沒有漆，4 隊都是 0 分，有規則可以給前端用，不用登入（主持人說這局不要大魔王）",
    cv0?.roundId === 2 && cv0.buildings.length === 0 && cv0.splatters.length === 0 && cv0.bosses?.length === 0 &&
      cv0.score.teams.length === 4 && cv0.score.teams.every((x: any) => x.points === 0) && cv0.rules?.modes?.SINGLE?.ink === 5,
    cv0,
  );
  const sd = connect(d1.json.token);
  await sd.ready;
  sb.take("canvas:painted");
  const inkA0: number = (await api("GET", "/players/me", A)).json.ink;

  const p1 = await sa.emit("paint:shoot", libShot);
  const lib1 = p1.data?.updatedBuildings?.[0];
  check("alice 單發打總圖：從白的變成自己隊的 1 樓", p1.ok && lib1?.buildingId === lib.properties.id && lib1.hp === 1 && lib1.ownerTeamId === RED, p1);
  check("地上留了一個水花（有 seed），扣了 5 墨水", p1.ok && p1.data.splatter.seed >= 0 && p1.data.splatter.mode === "SINGLE" && p1.data.ink >= inkA0 - 5 && p1.data.ink <= inkA0 - 4, p1.data);
  check("alice 的第一發：回傳裡就有解鎖的成就「第一發」", p1.data?.achievements?.map((a: any) => a.id).join() === "first_shot", p1.data?.achievements);
  await wait(350);
  const p2 = await sa.emit("paint:shoot", libShot);
  check(
    "alice 連打第 2 發：地上照樣留水花，但總圖不動（CONSECUTIVE_HIT），有中文提示",
    p2.ok && p2.data.splatter && p2.data.updatedBuildings.length === 0 && p2.data.blockedBuildings[0]?.reason === "CONSECUTIVE_HIT" && p2.data.blockedBuildings[0]?.message.includes("總圖書館"),
    p2,
  );
  check("第 2 發不會再解鎖一次「第一發」", p2.data?.achievements?.length === 0, p2.data?.achievements);
  const relay = [];
  for (const s of [sd, sa, sd, sa]) {
    await wait(350);
    relay.push(await s.emit("paint:shoot", libShot));
  }
  check("dave 跟 alice 接力，總圖一層一層爬到 2、3、4、5 樓", relay.map((r) => r.data?.updatedBuildings?.[0]?.hp).join() === "2,3,4,5", relay);
  check("第 5 發塗滿，開始算保護期（capturedAt 有值）", !!relay[3].data?.updatedBuildings?.[0]?.capturedAt, relay[3]);
  check("補上最後一發的 alice 解鎖「最後一塊拼圖」", relay[3].data?.achievements?.some((a: any) => a.id === "first_capture"), relay[3].data?.achievements);
  await wait(350);
  const p3 = await sb.emit("paint:shoot", libShot);
  check("bob 馬上來洗：10 秒保護期內洗不動（BUILDING_COOLDOWN），地上還是有水花", p3.ok && p3.data.splatter && p3.data.blockedBuildings[0]?.reason === "BUILDING_COOLDOWN", p3);
  await wait(200);
  const painted = sb.take("canvas:painted");
  check(
    "bob 收到每一發的 canvas:painted（7 發），裡面有水花、暱稱跟最新的分數",
    painted.length === 7 && painted.every((x: any) => x.splatter?.seed >= 0 && x.nickname && x.score?.teams),
    painted.length,
  );

  const cv1 = (await api("GET", "/map/canvas")).json;
  const libState = cv1.buildings.find((x: any) => x.buildingId === lib.properties.id);
  check("重新拿一次畫布（像按 F5）：總圖是 5/5、alice 那隊的，7 個水花都在", libState?.hp === 5 && libState.ownerTeamId === RED && cv1.splatters.length === 7, { libState, splatters: cv1.splatters.length });
  const teamScore = (cv: any, id: string) => cv.score.teams.find((x: any) => x.id === id);
  check(
    "分數：alice 那隊 6 個水花 + 塗滿總圖 5 分 = 11 分、佔領 1 棟；bob 那隊 1 分",
    teamScore(cv1, RED)?.points === 11 && teamScore(cv1, RED)?.capturedBuildings === 1 && teamScore(cv1, RED)?.splatters === 6 && teamScore(cv1, BLUE)?.points === 1,
    cv1.score,
  );

  // 整發都不算的情況（不扣墨水、不留水花）
  await wait(350);
  const gr1 = await sb.emit("paint:shoot", ground);
  const gr2 = await sb.emit("paint:shoot", ground);
  check("單發冷卻 0.3 秒：馬上再噴 → COOLDOWN（有 readyAt）", gr1.ok && !gr2.ok && gr2.error?.code === "COOLDOWN" && gr2.error?.details?.readyAt, [gr1, gr2]);
  const outside = await sb.emit("paint:shoot", { lat: g.originLat + 0.005, lng: g.originLng + 0.005, mode: "SINGLE" });
  check("落點在校外 → OUTSIDE_CAMPUS", !outside.ok && outside.error?.code === "OUTSIDE_CAMPUS", outside);
  const unknown = await sb.emit("paint:shoot", { ...ground, buildingId: "way_0" });
  check("沒有這棟建築 → UNKNOWN_BUILDING", !unknown.ok && unknown.error?.code === "UNKNOWN_BUILDING", unknown);
  const notOn = await sb.emit("paint:shoot", { ...atPlace(shrine), mode: "SINGLE", buildingId: lib.properties.id });
  check("說打總圖、落點卻在幾百公尺外 → NOT_ON_BUILDING", !notOn.ok && notOn.error?.code === "NOT_ON_BUILDING", notOn);
  const badMode = await sb.emit("paint:shoot", { ...ground, mode: "LASER" });
  check("沒有這種噴法 → BAD_REQUEST", !badMode.ok && badMode.error?.code === "BAD_REQUEST", badMode);
  check("沒登入不能用 POST /paint/shoot", (await api("POST", "/paint/shoot", null, ground)).status === 401);

  // 超大水彈、走路軌跡
  const inkA1: number = (await api("GET", "/players/me", A)).json.ink;
  const bomb = await sa.emit("paint:shoot", { lat: hall.properties.centroidLat, lng: hall.properties.centroidLng, mode: "BOMB" });
  check(
    "alice 在普通教學館丟超大水彈：周圍的建築都塗一層（包含普通教學館），扣 25 墨水",
    // 這一發剛好完成這局任務的話會補墨水（bonusInk），先扣掉再比
    bomb.ok && bomb.data.splatter.mode === "BOMB" && bomb.data.updatedBuildings.some((x: any) => x.buildingId === hall.properties.id && x.hp === 1) &&
      bomb.data.ink - bomb.data.bonusInk >= inkA1 - 25 && bomb.data.ink - bomb.data.bonusInk <= inkA1 - 24,
    bomb,
  );
  const bombHits: number = bomb.data?.updatedBuildings?.length ?? 0;
  check(
    `水彈這發塗到 ${bombHits} 棟，${bombHits >= 3 ? "解鎖" : "不夠解鎖"}「一石三鳥」（要 3 棟）`,
    bomb.ok && (bombHits >= 3) === bomb.data.achievements.some((a: any) => a.id === "bomber"),
    bomb.data?.achievements,
  );
  const bomb2 = await sa.emit("paint:shoot", { lat: hall.properties.centroidLat, lng: hall.properties.centroidLng, mode: "BOMB" });
  check("水彈冷卻 8 秒 → COOLDOWN", !bomb2.ok && bomb2.error?.code === "COOLDOWN", bomb2);
  const inkB1: number = (await api("GET", "/players/me", B)).json.ink;
  const trail = await api("POST", "/paint/shoot", B, { ...ground, mode: "TRAIL", buildingId: lib.properties.id });
  check(
    "bob 用 REST 噴走路軌跡：不扣墨水、就算帶了建築也不會塗建築",
    trail.status === 200 && trail.json.splatter.mode === "TRAIL" && trail.json.updatedBuildings.length === 0 && trail.json.ink >= inkB1,
    trail,
  );

  // 3D 畫布走路的時候不要塗 2D 的格子（不然墨水會被格子吃掉）
  const sc = parseCell(again.data.cellId);
  const nextCell = cellId(sc.row, sc.col + 1);
  check("（測試前提）神廟東邊那格在校園裡", campusIds.has(nextCell));
  const inkA2: number = (await api("GET", "/players/me", A)).json.ink;
  const w1 = await sa.emit("location:update", { ...at(sc.row, sc.col + 1), claimGrid: false });
  check("帶 claimGrid: false 走到新的一格：位置有收、不塗格子、不扣墨水", w1.ok && w1.data.accepted && w1.data.cellId === nextCell && w1.data.claimed === false && w1.data.ink >= inkA2, w1);
  const w2 = await sa.emit("location:update", at(sc.row, sc.col + 1));
  check("同一格不帶 claimGrid（2D 頁面）就照以前塗色", w2.ok && w2.data.claimed === true, w2);
  sd.socket.close();

  const cvEnd = (await api("GET", "/map/canvas")).json;
  const scoreEnd = cvEnd.score.teams;
  const [e1, e2] = await Promise.all([endRoundAsAdmin(2), endRoundAsAdmin(2)]);
  check("同時按兩次結束第 2 局，只會結束一次（另一個 ROUND_CLOSED）", [e1.status, e2.status].sort().join() === "200,409", [e1, e2]);
  const r2Result = [e1, e2].find((e) => e.status === 200)?.json?.round?.result;
  check(
    "第 2 局有人在 3D 畫布得分，照分數決定輸贏（decidedBy: points），分數跟結束前一樣",
    r2Result?.decidedBy === "points" && r2Result.winnerTeamId === RED &&
      scoreEnd.every((x: any) => r2Result.teams.find((y: any) => y.id === x.id)?.points === x.points),
    { r2Result, scoreEnd },
  );
  check("3D 的 MVP 第一名是 alice（噴最多分），有 playerId", r2Result?.canvasMvp?.[0]?.nickname === "alice" && r2Result.canvasMvp[0].playerId === a1.json.player.id, r2Result?.canvasMvp);

  // 結算順便發成就：MVP 第一名、贏的那隊這局有噴過漆的人
  await wait(300);
  const endAch = sa.take("achievement:unlocked").filter((x) => x.playerId === a1.json.player.id).map((x) => x.achievement.id);
  check("結算之後 alice 收到 achievement:unlocked：本局 MVP、勝利的滋味", endAch.includes("mvp") && endAch.includes("winner"), endAch);
  const unlockedIds = async (token: string) =>
    new Set(((await api("GET", "/players/me/progress", token)).json?.achievements ?? []).filter((x: any) => x.unlockedAt).map((x: any) => x.id));
  const achA = await unlockedIds(A);
  const achD = await unlockedIds(d1.json.token);
  const achB = await unlockedIds(B);
  check("alice 的成就：第一發、最後一塊拼圖、本局 MVP、勝利的滋味", ["first_shot", "first_capture", "mvp", "winner"].every((id) => achA.has(id)), [...achA]);
  check("同隊的 dave 也有「勝利的滋味」，但不是 MVP", achD.has("winner") && !achD.has("mvp"), [...achD]);
  check("輸的 bob 只有「第一發」", achB.has("first_shot") && !achB.has("winner") && !achB.has("mvp"), [...achB]);

  // ---- 縮時回放 ----
  const rpRes = await fetch(`${BASE}/rounds/2/replay`);
  const rp: any = await rpRes.json();
  const splattersEnd = scoreEnd.reduce((n: number, x: any) => n + x.splatters, 0);
  check(
    "GET /rounds/2/replay：每個水花都在、時間都在這局裡、有結算結果，結束的局叫瀏覽器記起來",
    rpRes.ok && rp.roundId === 2 && rp.endedAt && rp.result?.winnerTeamId === RED && rp.splatters.length === splattersEnd &&
      rp.splatters.every((x: number[]) => x[0] >= 0 && x[0] <= rp.durationMs) && /max-age/.test(rpRes.headers.get("cache-control") ?? ""),
    { status: rpRes.status, splatters: rp.splatters?.length, splattersEnd, durationMs: rp.durationMs },
  );
  check("回放裡建築紀錄的時間不會往回跳", rp.hits.length > 0 && rp.hits.every((h: number[], i: number) => i === 0 || h[0] >= rp.hits[i - 1][0]), rp.hits);
  // 照順序播完，每棟建築最後的樣子要跟結束前的畫布一模一樣
  const finalOf = new Map<string, number[]>();
  for (const h of rp.hits) finalOf.set(rp.buildings[h[1]], h);
  const mismatch = cvEnd.buildings.filter((b: any) => {
    const h = finalOf.get(b.buildingId);
    if (!h) return b.hp !== 0; // 沒有紀錄的（只被擋下來過）一定是白的
    return (h[2] === -1 ? null : rp.teams[h[2]].id) !== b.ownerTeamId || h[3] !== b.hp || h[4] !== b.maxHp;
  });
  check(`回放播完，${cvEnd.buildings.length} 棟建築的顏色、層數都跟結算前一樣（總圖是 alice 那隊的 5/5）`, mismatch.length === 0 && finalOf.get(lib.properties.id)?.[3] === 5, mismatch);
  check("回放的隊伍有名字跟顏色", rp.teams.length >= 4 && rp.teams.every((x: any) => x.id && x.name && x.color), rp.teams);
  check("沒有這一局 → 404；局數亂打 → 400", (await api("GET", "/rounds/9999/replay")).status === 404 && (await api("GET", "/rounds/abc/replay")).status === 400);
  const cv3 = (await api("GET", "/map/canvas")).json;
  check("新的一局是一張白的畫布（第 3 局，沒有漆、沒有水花）", cv3.roundId === 3 && cv3.buildings.length === 0 && cv3.splatters.length === 0, cv3);
  const e3 = await endRoundAsAdmin(2);
  check("之後再按結束第 2 局也一樣是 ROUND_CLOSED，不會把第 3 局也結束掉", e3.status === 409 && e3.json?.error?.code === "ROUND_CLOSED", e3);

  // ---- 免密碼進場（取個名字就玩）----
  // 到這裡為止：前兩隊（RED、BLUE）有人，後兩隊還是 0 個人
  const EMPTY_TEAMS: string[] = joinable.slice(2).map((t: any) => t.id);
  const nm = await api("GET", "/auth/name");
  check("GET /auth/name 給一個預設名字（形容詞 + 動物）", nm.status === 200 && typeof nm.json?.nickname === "string" && nm.json.nickname.length > 0 && nm.json.nickname.length <= 20, nm);
  const g1 = await api("POST", "/auth/guest", null, {});
  check(
    "什麼都不給也能進場：後端取名字、分到沒人的隊、沒有密碼",
    g1.status === 201 && g1.json?.player?.nickname?.length > 0 && EMPTY_TEAMS.includes(g1.json.player.teamId) && g1.json.player.hasPassword === false && !!g1.json.token,
    g1,
  );
  const g2 = await api("POST", "/auth/guest", null, { nickname: "   " });
  check(
    "名字給空白也是用後端取的；隨機分到另一個沒人的隊",
    g2.status === 201 && g2.json?.player?.nickname?.trim().length > 0 && EMPTY_TEAMS.includes(g2.json.player.teamId) && g2.json.player.teamId !== g1.json?.player?.teamId,
    g2,
  );
  const g3 = await api("POST", "/auth/guest", null, { nickname: "  路過的測試員  ", teamId: "random" });
  check("自己取名字（前後空白會去掉）、隊伍 random 不會分到人最多的 RED", g3.status === 201 && g3.json?.player?.nickname === "路過的測試員" && g3.json.player.teamId !== RED, g3);
  const G3: string = g3.json.token;
  const g4 = await api("POST", "/auth/guest", null, { nickname: "路過的測試員" });
  check("名字被用過了 → 409 NICKNAME_TAKEN", g4.status === 409 && g4.json?.error?.code === "NICKNAME_TAKEN", g4);
  const g5 = await api("POST", "/auth/guest", null, { nickname: "alice" });
  check("跟有密碼的帳號撞名也不行", g5.status === 409 && g5.json?.error?.code === "NICKNAME_TAKEN", g5);
  const g6 = await api("POST", "/auth/guest", null, { teamId: "red" });
  check("指定不能加入的隊伍 → TEAM_NOT_FOUND", g6.status === 400 && g6.json?.error?.code === "TEAM_NOT_FOUND", g6);
  const g7 = await api("POST", "/auth/guest", null, { nickname: "名".repeat(21) });
  check("名字超過 20 個字 → BAD_REQUEST", g7.status === 400 && g7.json?.error?.code === "BAD_REQUEST", g7);
  const gs = connect(g1.json.token);
  await gs.ready;
  check("沒密碼的玩家也能接上即時連線", gs.socket.connected);
  gs.socket.close();

  // 訪客不能被別人用密碼登入（不然隨便打個密碼就變成他了）
  const gl1 = await api("POST", "/auth/login", null, { nickname: "路過的測試員", password: "anything" });
  check("沒設密碼的名字用 /auth/login → 409 NICKNAME_TAKEN", gl1.status === 409 && gl1.json?.error?.code === "NICKNAME_TAKEN", gl1);
  check("/players/me 有 hasPassword", (await api("GET", "/players/me", G3)).json?.hasPassword === false && (await api("GET", "/players/me", A)).json?.hasPassword === true);
  check("設密碼要先登入", (await api("POST", "/players/me/password", null, { password: "guest123" })).status === 401);
  const sp1 = await api("POST", "/players/me/password", G3, { password: "guest123" });
  check("訪客設密碼（綁定帳號）", sp1.status === 200 && sp1.json?.hasPassword === true, sp1);
  const gl2 = await api("POST", "/auth/login", null, { nickname: "路過的測試員", password: "guest123" });
  check("設好之後就能用名字 + 密碼登回同一個角色", gl2.status === 200 && gl2.json?.created === false && gl2.json?.player?.id === g3.json.player.id, gl2);
  const sp2 = await api("POST", "/players/me/password", G3, { password: "newpass1" });
  check("已經有密碼了，改密碼沒給舊的 → OLD_PASSWORD_REQUIRED", sp2.status === 400 && sp2.json?.error?.code === "OLD_PASSWORD_REQUIRED", sp2);
  const sp3 = await api("POST", "/players/me/password", G3, { password: "newpass1", oldPassword: "wrong-pw" });
  check("舊密碼錯 → WRONG_PASSWORD", sp3.status === 401 && sp3.json?.error?.code === "WRONG_PASSWORD", sp3);
  const sp4 = await api("POST", "/players/me/password", G3, { password: "newpass1", oldPassword: "guest123" });
  const gl3 = await api("POST", "/auth/login", null, { nickname: "路過的測試員", password: "newpass1" });
  check("舊密碼對就改好了，新密碼能登入", sp4.status === 200 && gl3.status === 200, { sp4, gl3 });
  const r1 = await api("POST", "/auth/login", null, { nickname: "erin", password: "pass1234", teamId: "random" });
  check("/auth/login 註冊的時候隊伍也可以選 random", r1.status === 201 && joinable.some((t: any) => t.id === r1.json?.player?.teamId), r1);

  // 進場畫面的密碼可填可不填（POST /auth/guest 帶 password）
  const PW_TEAM: string = joinable[1].id;
  const gp1 = await api("POST", "/auth/guest", null, { nickname: "有密碼的新玩家", teamId: PW_TEAM, password: "pw1234" });
  check("進場的時候填密碼：新名字 → 201，帳號直接有密碼", gp1.status === 201 && gp1.json?.created === true && gp1.json?.player?.hasPassword === true && gp1.json.player.teamId === PW_TEAM, gp1);
  const gp2 = await api("POST", "/auth/login", null, { nickname: "有密碼的新玩家", password: "pw1234" });
  check("進場時設的密碼，/auth/login 登得進去，是同一個角色", gp2.status === 200 && gp2.json?.player?.id === gp1.json?.player?.id, gp2);
  const gp3 = await api("POST", "/auth/guest", null, { nickname: "有密碼的新玩家", teamId: joinable[0].id, password: "pw1234" });
  check("同一個名字＋對的密碼再進場一次 → 200 登回同一個角色，隊伍不會被改掉", gp3.status === 200 && gp3.json?.created === false && gp3.json?.player?.id === gp1.json?.player?.id && gp3.json.player.teamId === PW_TEAM, gp3);
  const gp4 = await api("POST", "/auth/guest", null, { nickname: "有密碼的新玩家", password: "wrong-pw" });
  check("名字對、密碼錯 → 401 WRONG_PASSWORD，不會開新帳號", gp4.status === 401 && gp4.json?.error?.code === "WRONG_PASSWORD", gp4);
  const gp5 = await api("POST", "/auth/guest", null, { nickname: "有密碼的新玩家" });
  check("設過密碼的名字不填密碼進場 → 409 NICKNAME_TAKEN", gp5.status === 409 && gp5.json?.error?.code === "NICKNAME_TAKEN", gp5);
  const gp6 = await api("POST", "/auth/guest", null, { nickname: "測試隊友的浣熊二號", teamId: PW_TEAM });
  const gp7 = await api("POST", "/auth/guest", null, { nickname: "測試隊友的浣熊二號", password: "pw1234" });
  check("跟沒設密碼的訪客撞名，填密碼也登不進去 → 409 NICKNAME_TAKEN", gp6.status === 201 && gp7.status === 409 && gp7.json?.error?.code === "NICKNAME_TAKEN", { gp6, gp7 });
  const gp8 = await api("POST", "/auth/guest", null, { teamId: PW_TEAM, password: "pw5678" });
  check("不給名字、只填密碼：後端取名字，帳號有密碼", gp8.status === 201 && gp8.json?.player?.nickname?.length > 0 && gp8.json.player.hasPassword === true, gp8);
  const gp9 = await api("POST", "/auth/guest", null, { nickname: "密碼空白的玩家", teamId: PW_TEAM, password: "" });
  check("密碼欄空著送出來（空字串）當作沒填", gp9.status === 201 && gp9.json?.player?.hasPassword === false, gp9);
  const gp10 = await api("POST", "/auth/guest", null, { nickname: "密碼太短的玩家", password: "abc" });
  check("密碼不到 4 個字 → BAD_REQUEST", gp10.status === 400 && gp10.json?.error?.code === "BAD_REQUEST", gp10);

  // ---- 角色跟隊友位置 ----
  const av = await api("GET", "/avatars");
  check("GET /avatars 有 24 種角色，每個都有 id、中文名字、emoji", av.json?.avatars?.length === 24 && av.json.avatars.every((a: any) => a.id && a.name && a.emoji), av.json);
  const MATE_TEAM: string = joinable[2].id;
  const OTHER_TEAM: string = joinable[3].id;
  const mateA = await api("POST", "/auth/guest", null, { nickname: "測試隊友的浣熊", teamId: MATE_TEAM });
  const mateB = await api("POST", "/auth/guest", null, { nickname: "測試隊友二號", teamId: MATE_TEAM });
  const mateC = await api("POST", "/auth/guest", null, { nickname: "別隊的測試員", teamId: OTHER_TEAM });
  const mateD = await api("POST", "/auth/guest", null, { nickname: "在校外的隊友", teamId: MATE_TEAM });
  const TA: string = mateA.json.token;
  const TA_ID: string = mateA.json.player.id;
  check("名字裡有動物，角色就是那隻；預設有分享位置", mateA.json?.player?.avatar === "raccoon" && mateA.json.player.sharePosition === true, mateA.json?.player);
  const pa1 = await api("PATCH", "/players/me", TA, { avatar: "octopus" });
  check("PATCH /players/me 換角色", pa1.status === 200 && pa1.json?.avatar === "octopus" && (await api("GET", "/players/me", TA)).json?.avatar === "octopus", pa1);
  const pa2 = await api("PATCH", "/players/me", TA, { avatar: "dragon" });
  check("沒有的角色 → BAD_REQUEST", pa2.status === 400 && pa2.json?.error?.code === "BAD_REQUEST", pa2);

  const [ma, mb, mc, md] = [connect(TA), connect(mateB.json.token), connect(mateC.json.token), connect(mateD.json.token)];
  const watcher = io(BASE, { auth: { spectator: true }, transports: ["websocket"], reconnection: false });
  const watched: { event: string; payload: any }[] = [];
  watcher.onAny((event: string, payload: unknown) => watched.push({ event, payload }));
  await Promise.all([ma.ready, mb.ready, mc.ready, md.ready, new Promise<void>((r, j) => (watcher.on("connect", () => r()), watcher.on("connect_error", j)))]);
  check("觀戰的連線不用登入也連得上", watcher.connected);
  const anon = io(BASE, { auth: {}, transports: ["websocket"], reconnection: false });
  const anonError = await new Promise<string>((r) => (anon.on("connect_error", (e) => r(e.message)), anon.on("connect", () => r("connected"))));
  anon.close();
  check("沒 token 也沒說要觀戰 → 還是 UNAUTHORIZED", anonError === "UNAUTHORIZED", anonError);

  const here = { lat: ground.lat, lng: ground.lng, accuracy: 10, claimGrid: false };
  const mv1 = await ma.emit("location:update", here);
  await md.emit("location:update", { lat: 25.0339, lng: 121.5645, accuracy: 10, claimGrid: false }); // 台北 101，在校外
  await wait(300);
  const seenByMate = mb.take("teammate:moved");
  check(
    "隊友收到 teammate:moved（名字、角色、位置都對）",
    mv1.ok && seenByMate.some((m) => m.playerId === TA_ID && m.avatar === "octopus" && m.lat === here.lat && m.nickname === "測試隊友的浣熊"),
    seenByMate,
  );
  check("人在校外的位置不會轉給隊友", !seenByMate.some((m) => m.playerId === mateD.json.player.id), seenByMate);
  check("別隊收不到", mc.take("teammate:moved").length === 0);
  check("觀戰的收不到隊友位置", !watched.some((w) => w.event === "teammate:moved"));
  const teamB = await api("GET", "/players/team", mateB.json.token);
  const ids = (teamB.json?.teammates ?? []).map((t: any) => t.playerId);
  check("GET /players/team 有在校園裡的隊友、沒有在校外的、也沒有自己", ids.includes(TA_ID) && !ids.includes(mateD.json.player.id) && !ids.includes(mateB.json.player.id) && teamB.json?.freshSec > 0, teamB.json);
  check("別隊用 GET /players/team 看不到", !((await api("GET", "/players/team", mateC.json.token)).json?.teammates ?? []).some((t: any) => t.playerId === TA_ID));

  // 一秒內動三次：隊友先收到第一次，一秒後再收到最後那次，中間的跳過
  await wait(1100);
  mb.take("teammate:moved");
  for (let i = 1; i <= 3; i++) await ma.emit("location:update", { ...here, lat: here.lat + i * 0.0001 });
  await wait(150);
  const burst1 = mb.take("teammate:moved").filter((m) => m.playerId === TA_ID);
  await wait(1100);
  const burst2 = mb.take("teammate:moved").filter((m) => m.playerId === TA_ID);
  check(
    "動很快的時候最多每秒轉一次，但最後停的位置一定會送到",
    burst1.length === 1 && burst2.length === 1 && Math.abs(burst2[0].lat - (here.lat + 0.0003)) < 1e-9,
    { burst1, burst2 },
  );

  const off = await api("PATCH", "/players/me", TA, { sharePosition: false });
  await wait(200);
  check("關掉分享 → 隊友收到 teammate:hidden", off.json?.sharePosition === false && mb.take("teammate:hidden").some((h) => h.playerId === TA_ID));
  await ma.emit("location:update", { ...here, lat: here.lat + 0.0004 });
  await wait(1200);
  check("關掉之後再動，隊友收不到", !mb.take("teammate:moved").some((m) => m.playerId === TA_ID));
  check("關掉之後 GET /players/team 也沒有他", !((await api("GET", "/players/team", mateB.json.token)).json?.teammates ?? []).some((t: any) => t.playerId === TA_ID));

  // 大螢幕：有人噴漆，觀戰的收得到，而且有噴的人的角色
  const shot = await mc.emit("paint:shoot", { lat: ground.lat, lng: ground.lng, mode: "TRAIL" });
  await wait(300);
  const seenPaint = watched.filter((w) => w.event === "canvas:painted").map((w) => w.payload);
  check("觀戰的收得到 canvas:painted，裡面有角色", shot.ok && seenPaint.some((p) => p.playerId === mateC.json.player.id && typeof p.avatar === "string"), { shot, seenPaint });
  for (const s of [ma, mb, mc, md]) s.socket.close();
  watcher.close();

  // 大螢幕頁跟 QR code
  for (const path of ["/screen.html", "/screen.js", "/screen.css"]) {
    const res = await fetch(BASE + path);
    check(`大螢幕要用的 ${path} 拿得到`, res.ok, res.status);
  }
  const qr = await fetch(`${BASE}/qr.svg?text=${encodeURIComponent("https://example.com/play/")}`);
  const qrBody = await qr.text();
  check("GET /qr.svg 給一張 SVG", qr.ok && qr.headers.get("content-type")?.startsWith("image/svg+xml") && qrBody.startsWith("<svg"), qr.status);
  check("QR code 只收英文網址，亂給 → 400", (await fetch(`${BASE}/qr.svg?text=${encodeURIComponent("中文")}`)).status === 400 && (await fetch(`${BASE}/qr.svg`)).status === 400);

  // ---- 成就跟本局任務（用新的玩家，從 0 開始）----
  const achList = await api("GET", "/achievements");
  check("GET /achievements 有 13 個成就，每個都有 emoji、名字、說明", achList.json?.achievements?.length === 13 && achList.json.achievements.every((x: any) => x.id && x.emoji && x.name && x.description), achList.json);
  check("沒登入不能看自己的進度", (await api("GET", "/players/me/progress")).status === 401);
  // 任務是照局數抽的：找一局有「塗到 5 棟不同的建築」的（沒有就結束這局換下一局）
  let ms = (await api("GET", "/missions")).json;
  for (let i = 0; i < 20 && !ms.missions.some((m: any) => m.id === "buildings5"); i++) {
    await endRoundAsAdmin(ms.roundId);
    ms = (await api("GET", "/missions")).json;
  }
  check(
    "GET /missions：這局有 3 個任務、有獎勵，在教室模式不會抽到要走路的，一開始沒人完成",
    ms.missions.length === 3 && ms.missions.some((m: any) => m.id === "buildings5") &&
      ms.missions.every((m: any) => m.completedBy === 0 && m.rewardInk > 0 && m.id !== "trail10"),
    ms,
  );
  const quester = await api("POST", "/auth/guest", null, { nickname: "任務測試員", teamId: RED });
  const Q: string = quester.json.token;
  const QID: string = quester.json.player.id;
  const maxInk: number = quester.json.player.maxInk;
  const sq = connect(Q);
  const watcher2 = io(BASE, { auth: { spectator: true }, transports: ["websocket"], reconnection: false });
  const watched2: { event: string; payload: any }[] = [];
  watcher2.onAny((event: string, payload: unknown) => watched2.push({ event, payload }));
  await Promise.all([sq.ready, new Promise<void>((r, j) => (watcher2.on("connect", () => r()), watcher2.on("connect_error", j)))]);
  const pq0 = (await api("GET", "/players/me/progress", Q)).json;
  check(
    "新玩家的進度：13 個成就都還沒解鎖，這局任務都是 0",
    pq0?.achievements?.length === 13 && pq0.achievements.every((x: any) => x.unlockedAt === null) && pq0.roundId === ms.roundId &&
      pq0.missions.length === 3 && pq0.missions.every((m: any) => m.progress === 0 && m.completedAt === null),
    pq0,
  );

  // 照順序塗 10 棟不同的建築（新的一局，每棟都是白的，一定塗得到）
  const ten = bdata.features.filter((f: any) => f.properties.hasRealName).slice(0, 10);
  const qShots: any[] = [];
  for (const f of ten) {
    await wait(350);
    qShots.push(await sq.emit("paint:shoot", { lat: f.properties.centroidLat, lng: f.properties.centroidLng, mode: "SINGLE", buildingId: f.properties.id }));
  }
  check("10 發都塗到建築", qShots.every((r) => r.ok && r.data.updatedBuildings.length === 1), qShots.filter((r) => !r.ok || r.data.updatedBuildings.length !== 1));
  check("第 1 發解鎖「第一發」，第 2 發沒有新的", qShots[0].data?.achievements?.map((a: any) => a.id).join() === "first_shot" && qShots[1].data?.achievements?.length === 0);
  const fifth = qShots[4].data;
  check(
    "第 5 棟完成任務「塗到 5 棟不同的建築」，補了墨水，不會超過上限",
    fifth?.missions?.map((m: any) => m.id).join() === "buildings5" && fifth.bonusInk > 0 && fifth.bonusInk <= fifth.missions[0].rewardInk &&
      fifth.ink <= maxInk && fifth.ink - fifth.bonusInk >= qShots[3].data.ink - 5 && fifth.ink - fifth.bonusInk <= qShots[3].data.ink - 4,
    { fifth, before: qShots[3].data?.ink },
  );
  check("第 10 棟解鎖「校園巡禮」", qShots[9].data?.achievements?.some((a: any) => a.id === "explorer"), qShots[9].data?.achievements);
  check("任務完成之後再塗別棟，不會再完成一次", qShots.slice(5).every((r) => r.data.missions.length === 0));
  await wait(300);
  const seenAch2 = watched2.filter((w) => w.event === "achievement:unlocked" && w.payload.playerId === QID).map((w) => w.payload);
  check(
    "大螢幕（觀戰）收得到 achievement:unlocked，有名字、角色、成就的樣子",
    seenAch2.map((x) => x.achievement.id).sort().join() === "explorer,first_shot" && seenAch2.every((x) => x.nickname === "任務測試員" && x.avatar && x.achievement.emoji),
    seenAch2,
  );
  const seenMission = watched2.filter((w) => w.event === "mission:completed" && w.payload.playerId === QID).map((w) => w.payload);
  check("大螢幕收得到 mission:completed（只有一次）", seenMission.length === 1 && seenMission[0].mission.id === "buildings5" && seenMission[0].roundId === ms.roundId, seenMission);
  check("別隊的人也收得到（送給所有人）", sb.take("mission:completed").some((x) => x.playerId === QID));
  const ms2 = (await api("GET", "/missions")).json;
  check("GET /missions：這個任務變成 1 人完成", ms2.missions.find((m: any) => m.id === "buildings5")?.completedBy === 1, ms2);
  const pq1 = (await api("GET", "/players/me/progress", Q)).json;
  const qMission = (id: string) => pq1.missions.find((m: any) => m.id === id);
  check("GET /players/me/progress：任務 5/5、有完成時間；成就有解鎖時間", qMission("buildings5")?.progress === 5 && qMission("buildings5").completedAt && pq1.achievements.filter((x: any) => x.unlockedAt).length === 2, pq1);
  const shots20 = qMission("shots20");
  check("其他任務的進度也有在算", shots20 ? shots20.progress === 10 && shots20.completedAt === null : true, pq1.missions);

  // 還在玩的這局也可以回放，不會被瀏覽器記住
  const liveRes = await fetch(`${BASE}/rounds/${ms.roundId}/replay`);
  const live: any = await liveRes.json();
  const liveSplatters = (await api("GET", "/map/canvas")).json.score.teams.reduce((n: number, x: any) => n + x.splatters, 0);
  check(
    "還在玩的局也能回放（endedAt 是 null、不給瀏覽器記），這局的水花都在，剛剛塗的 10 棟也都在",
    liveRes.ok && live.endedAt === null && /no-store/.test(liveRes.headers.get("cache-control") ?? "") && live.splatters.length === liveSplatters &&
      ten.every((f: any) => live.buildings.includes(f.properties.id)),
    { status: liveRes.status, endedAt: live.endedAt, splatters: live.splatters?.length, liveSplatters, buildings: live.buildings },
  );

  // 神廟獵人：一局之內三座神廟都找到（GPS 一下跳很遠那次不算，在原地再送一次才算，跟上面 alice 找神廟一樣）
  const shrines = LANDMARKS.filter((l) => l.type === "SHRINE");
  const hunter = await api("POST", "/auth/guest", null, { nickname: "神廟測試員", teamId: BLUE });
  const sh = connect(hunter.json.token);
  await sh.ready;
  const found: string[] = [];
  for (const s of shrines) {
    for (let i = 0; i < 2; i++) {
      const r = await sh.emit("location:update", atPlace(s));
      for (const x of r.data?.shrines ?? []) found.push(x.name);
    }
  }
  await wait(300);
  const hunterAch = sh.take("achievement:unlocked").filter((x) => x.playerId === hunter.json.player.id).map((x) => x.achievement.id);
  check(`三座神廟都找到（${found.length} 座）→ 解鎖「神廟獵人」`, found.length === shrines.length && hunterAch.includes("shrine_hunter"), { found, hunterAch });
  check("找到第一座的 alice 沒有「神廟獵人」", !(await unlockedIds(A)).has("shrine_hunter"));
  sh.socket.close();
  sq.socket.close();
  watcher2.close();

  // ---- 隊伍標記（長按地圖跟隊友說「來這裡」）----
  const tagA = await api("POST", "/auth/guest", null, { nickname: "標記測試員", teamId: BLUE });
  const tagB = await api("POST", "/auth/guest", null, { nickname: "標記隊友", teamId: BLUE });
  const tagC = await api("POST", "/auth/guest", null, { nickname: "標記別隊", teamId: RED });
  const TAG_A_ID: string = tagA.json.player.id;
  const [ka, kb, kc] = [connect(tagA.json.token), connect(tagB.json.token), connect(tagC.json.token)];
  const watcher3 = io(BASE, { auth: { spectator: true }, transports: ["websocket"], reconnection: false });
  const watched3: { event: string; payload: any }[] = [];
  watcher3.onAny((event: string, payload: unknown) => watched3.push({ event, payload }));
  await Promise.all([ka.ready, kb.ready, kc.ready, new Promise<void>((r, j) => (watcher3.on("connect", () => r()), watcher3.on("connect_error", j)))]);
  const libAt = { lat: lib.properties.centroidLat, lng: lib.properties.centroidLng };
  const hallAt = { lat: hall.properties.centroidLat, lng: hall.properties.centroidLng };
  const openAt = findOpenSpot(g);

  check("沒登入不能看隊伍標記", (await api("GET", "/players/team/pings")).status === 401);
  const pl0 = (await api("GET", "/players/team/pings", tagA.json.token)).json;
  check(
    "GET /players/team/pings：一開始沒有標記，有 4 種可以選、30 秒不見、冷卻 3 秒",
    pl0?.pings?.length === 0 && pl0.kinds?.length === 4 && pl0.kinds.every((k: any) => k.id && k.emoji && k.label) && pl0.lifeSec === 30 && pl0.cooldownSec === 3,
    pl0,
  );

  // 先試錯的（這些不會算進冷卻）
  const tagBad1 = await ka.emit("ping:send", { lat: 25.0339, lng: 121.5645, kind: "here" });
  check("標在校外 → OUTSIDE_CAMPUS", tagBad1.error?.code === "OUTSIDE_CAMPUS", tagBad1);
  const tagBad2 = await ka.emit("ping:send", { ...libAt, kind: "lol" });
  check("沒有的種類 → BAD_REQUEST", tagBad2.error?.code === "BAD_REQUEST", tagBad2);
  const tagBad3 = await ka.emit("ping:send", { ...libAt, kind: "attack", buildingId: "way_0" });
  check("沒有的建築 → UNKNOWN_BUILDING", tagBad3.error?.code === "UNKNOWN_BUILDING", tagBad3);
  const tagBad4 = await ka.emit("ping:send", { ...hallAt, kind: "attack", buildingId: lib.properties.id });
  check("說是總圖、點的地方卻在普通教學館 → NOT_ON_BUILDING", tagBad4.error?.code === "NOT_ON_BUILDING", tagBad4);

  const tag1 = await ka.emit("ping:send", { ...libAt, kind: "attack" });
  await wait(300);
  check(
    "標在總圖上（沒說哪棟）→ 自動帶上館名，有 emoji、中文、名字、角色，30 秒後過期",
    tag1.ok && tag1.data.building?.id === lib.properties.id && tag1.data.building.name === "總圖書館" && tag1.data.emoji && tag1.data.label &&
      tag1.data.nickname === "標記測試員" && tag1.data.avatar && Date.parse(tag1.data.expiresAt) - Date.parse(tag1.data.at) === 30_000,
    tag1,
  );
  const tagSeenB = kb.take("ping:placed");
  check("同隊的收到 ping:placed", tagSeenB.length === 1 && tagSeenB[0].id === tag1.data?.id && tagSeenB[0].kind === "attack", tagSeenB);
  check("自己也收到（前端看到 id 一樣就跳過）", ka.take("ping:placed").some((x) => x.id === tag1.data?.id));
  check("別隊收不到", kc.take("ping:placed").length === 0);

  const tag2 = await ka.emit("ping:send", { ...libAt, kind: "here" });
  check("馬上再標 → COOLDOWN，有 readyAt", tag2.error?.code === "COOLDOWN" && Date.parse(tag2.error.details?.readyAt) > Date.now() - 1000, tag2);
  const tag3 = await kb.emit("ping:send", { ...openAt, kind: "danger" });
  check("標在空地 → building 是 null；冷卻是每個人自己的", tag3.ok && tag3.data.building === null, tag3);

  await wait(3100);
  const tag4 = await ka.emit("ping:send", { ...hallAt, kind: "defend", buildingId: hall.properties.id });
  await wait(300);
  check("冷卻過了可以再標；有說哪棟就照它的", tag4.ok && tag4.data.building?.id === hall.properties.id && tag4.data.id > tag1.data?.id, tag4);
  const plB = (await api("GET", "/players/team/pings", tagB.json.token)).json;
  const fromA = (plB?.pings ?? []).filter((x: any) => x.playerId === TAG_A_ID);
  check(
    "一個人同時只有一個：隊友拿到的是新的那個，加上隊友自己的",
    fromA.length === 1 && fromA[0].id === tag4.data?.id && plB.pings.length === 2 && plB.pings.some((x: any) => x.playerId === tagB.json.player.id),
    plB,
  );
  check("別隊用 GET 也看不到", (await api("GET", "/players/team/pings", tagC.json.token)).json?.pings?.length === 0);

  const tag5 = await api("POST", "/players/team/pings", tagC.json.token, { ...openAt, kind: "here" });
  await wait(300);
  check(
    "POST /players/team/pings 也可以標，只有那一隊收到",
    tag5.status === 200 && kc.take("ping:placed").some((x) => x.id === tag5.json.id) && !kb.take("ping:placed").some((x) => x.id === tag5.json.id),
    tag5,
  );

  kb.take("ping:removed");
  const tagClear1 = await ka.emit("ping:clear", {});
  await wait(300);
  const removedSeen = kb.take("ping:removed");
  check(
    "ping:clear 收回自己的 → 隊友收到 ping:removed（有 id）",
    tagClear1.ok && tagClear1.data.removed === true && removedSeen.length === 1 && removedSeen[0].id === tag4.data?.id && removedSeen[0].playerId === TAG_A_ID,
    { tagClear1, removedSeen },
  );
  const tagClear2 = await ka.emit("ping:clear", {});
  await wait(200);
  check("沒有標記的時候收回 → removed 是 false，也不會通知隊友", tagClear2.ok && tagClear2.data.removed === false && kb.take("ping:removed").length === 0, tagClear2);
  const tagClear3 = await api("DELETE", "/players/team/pings/mine", tagC.json.token);
  check("DELETE /players/team/pings/mine 也可以收回", tagClear3.status === 200 && tagClear3.json?.removed === true, tagClear3);
  const preflight = await fetch(BASE + "/players/team/pings/mine", { method: "OPTIONS" });
  check("CORS 有允許 DELETE（前端在別的網址開發的時候要用）", preflight.status === 204 && /DELETE/.test(preflight.headers.get("access-control-allow-methods") ?? ""));

  // 一局結束：全部清掉，冷卻也歸零
  await wait(3100);
  const tagLast = await kb.emit("ping:send", { ...openAt, kind: "here" });
  const roundNow = (await api("GET", "/rounds")).json.current.id;
  await endRoundAsAdmin(roundNow);
  await wait(300);
  const plAfter = (await api("GET", "/players/team/pings", tagB.json.token)).json;
  check("一局結束，標記全部清掉", tagLast.ok && plAfter?.pings?.length === 0, { tagLast, plAfter });
  const tagNext = await kb.emit("ping:send", { ...openAt, kind: "here" });
  check("新的一局冷卻也歸零，馬上可以標", tagNext.ok, tagNext);
  await wait(300);
  check("大螢幕（觀戰）從頭到尾都收不到隊伍標記", !watched3.some((w) => w.event.startsWith("ping:")), watched3.map((w) => w.event));
  for (const k of [ka, kb, kc]) k.socket.close();
  watcher3.close();

  // ---- 加到手機主畫面（PWA）----
  const mf = await fetch(BASE + "/manifest.webmanifest");
  const mfJson: any = await mf.json().catch(() => null);
  const hasPlay = (await fetch(BASE + "/play/index.html", { method: "HEAD" })).ok;
  check(
    "GET /manifest.webmanifest：格式對、打開沒有網址列，從主畫面打開的頁面對（有 3D 版就是 /play/）",
    mf.ok && mf.headers.get("content-type")?.startsWith("application/manifest+json") && mfJson?.display === "standalone" && mfJson.start_url === (hasPlay ? "/play/" : "/"),
    mfJson,
  );
  const iconUrls = [...(mfJson?.icons ?? []).map((i: any) => [i.src, i.type]), ["/icons/apple-touch-icon.png", "image/png"]];
  const iconRes = await Promise.all(iconUrls.map(([src]) => fetch(BASE + src)));
  check(
    `說明書裡的圖示跟 iPhone 用的圖示都拿得到（${iconUrls.length} 張）`,
    iconUrls.length >= 4 && iconRes.every((r, i) => r.ok && r.headers.get("content-type")?.startsWith(iconUrls[i][1])),
    iconRes.map((r, i) => [iconUrls[i][0], r.status, r.headers.get("content-type")]),
  );
  const swRes = await fetch(BASE + "/sw.js");
  check("GET /sw.js（Service Worker）是 JavaScript", swRes.ok && /javascript/.test(swRes.headers.get("content-type") ?? ""));
  const offRes = await fetch(BASE + "/offline.html");
  check("GET /offline.html（沒網路的時候給的那頁）", offRes.ok && (await offRes.text()).includes("連不上"));
  check("GET /pwa.js 拿得到", (await fetch(BASE + "/pwa.js")).ok);

  // ---- 新手教學（新的玩家從頭走一次：噴第一發 → 換一棟 → 標記 → 丟水彈就畢業）----
  const rookie = await api("POST", "/auth/guest", null, { nickname: "教學測試員", teamId: RED });
  const RK: string = rookie.json.token;
  const RK_ID: string = rookie.json.player.id;
  const other = await api("POST", "/auth/guest", null, { nickname: "旁觀的同學", teamId: RED });
  const [sr, so] = [connect(RK), connect(other.json.token)];
  const watcher4 = io(BASE, { auth: { spectator: true }, transports: ["websocket"], reconnection: false });
  const watched4: { event: string; payload: any }[] = [];
  watcher4.onAny((event: string, payload: unknown) => watched4.push({ event, payload }));
  await Promise.all([sr.ready, so.ready, new Promise<void>((r, j) => (watcher4.on("connect", () => r()), watcher4.on("connect_error", j)))]);

  check("新玩家的新手教學是打開的（tutorialHidden 是 false）", rookie.json?.player?.tutorialHidden === false, rookie.json?.player);
  const tu0 = (await api("GET", "/players/me/progress", RK)).json?.tutorial;
  check(
    "GET /players/me/progress 有新手教學：教室模式 4 步（不教走路），都還沒做到，還沒畢業",
    tu0?.hidden === false && tu0.total === 4 && tu0.done === 0 && tu0.finishedAt === null &&
      tu0.steps.map((x: any) => x.id).join() === "shoot,switch,bomb,ping" && tu0.steps.every((x: any) => x.emoji && x.title && x.text && x.doneAt === null),
    tu0,
  );
  const [bA, bB] = bdata.features.filter((f: any) => f.properties.hasRealName).slice(20, 22);
  const shootAt = (f: any, mode = "SINGLE") =>
    sr.emit("paint:shoot", { lat: f.properties.centroidLat, lng: f.properties.centroidLng, mode, buildingId: f.properties.id });
  const tut1 = await shootAt(bA);
  await wait(300);
  const tuEv1 = sr.take("tutorial:updated");
  check(
    "噴第一發：回覆有做到的那一步，自己收到 tutorial:updated（1/4）",
    tut1.ok && tut1.data.tutorial?.map((x: any) => x.id).join() === "shoot" && tuEv1.length === 1 && tuEv1[0].done === 1 && tuEv1[0].total === 4 && tuEv1[0].finished === false,
    { tut1: tut1.data?.tutorial, tuEv1 },
  );
  check("別人跟大螢幕收不到別人的教學進度", so.take("tutorial:updated").length === 0 && !watched4.some((w) => w.event === "tutorial:updated"));
  await wait(350);
  const tut2 = await shootAt(bB);
  check("換一棟塗：做到「換一棟塗」", tut2.ok && tut2.data.tutorial?.map((x: any) => x.id).join() === "switch", tut2.data?.tutorial);
  const tut3 = await sr.emit("ping:send", { lat: bA.properties.centroidLat, lng: bA.properties.centroidLng, kind: "attack" });
  await wait(300);
  const tuEv3 = sr.take("tutorial:updated").filter((x) => x.steps.some((st: any) => st.id === "ping"));
  check("標記給隊友看：做到「叫隊友過來」（3/4）", tut3.ok && tuEv3.length === 1 && tuEv3[0].done === 3 && tuEv3[0].finished === false, { tut3, tuEv3 });
  const tut4 = await shootAt(bA, "BOMB");
  await wait(300);
  const tuEv4 = sr.take("tutorial:updated");
  check(
    "丟超大水彈：最後一步，畢業了，回覆裡有「新手畢業」",
    tut4.ok && tut4.data.tutorial?.map((x: any) => x.id).join() === "bomb" && tut4.data.achievements?.some((a: any) => a.id === "graduate") &&
      tuEv4.length === 1 && tuEv4[0].done === 4 && tuEv4[0].finished === true,
    { tut4: tut4.data, tuEv4 },
  );
  const grad = watched4.filter((w) => w.event === "achievement:unlocked" && w.payload.playerId === RK_ID && w.payload.achievement.id === "graduate");
  check("大螢幕收得到「新手畢業」（只有一次）", grad.length === 1 && grad[0].payload.nickname === "教學測試員", grad);
  const tu1 = (await api("GET", "/players/me/progress", RK)).json?.tutorial;
  check("GET 進度：4/4，每一步都有時間，有畢業時間", tu1?.done === 4 && tu1.steps.every((x: any) => x.doneAt) && tu1.finishedAt !== null, tu1);
  await wait(400);
  const tut5 = await shootAt(bB);
  await wait(300);
  check("畢業之後再噴，不會再通知、不會再畢業一次", tut5.ok && tut5.data.tutorial.length === 0 && sr.take("tutorial:updated").length === 0 && !tut5.data.achievements.some((a: any) => a.id === "graduate"), tut5.data);
  const hide = await api("PATCH", "/players/me", RK, { tutorialHidden: true });
  const tu2 = (await api("GET", "/players/me/progress", RK)).json?.tutorial;
  check("PATCH /players/me 可以把教學收起來，進度還在", hide.json?.tutorialHidden === true && tu2?.hidden === true && tu2.done === 4, { hide: hide.json, tu2 });
  const reopen = await api("PATCH", "/players/me", RK, { tutorialHidden: false });
  check("也可以再打開", reopen.json?.tutorialHidden === false);
  sr.socket.close();
  so.socket.close();
  watcher4.close();

  // ---- 本局大魔王 ----
  const bossFrom = (await api("GET", "/rounds")).json.current.id;
  const badBoss = await endRoundAsAdmin(bossFrom, ["way_0"]);
  check(
    "指定下一局的大魔王，沒有這棟 → 400 UNKNOWN_BUILDING，這局也沒有被結束",
    badBoss.status === 400 && badBoss.json?.error?.code === "UNKNOWN_BUILDING" && (await api("GET", "/rounds")).json.current.id === bossFrom,
    badBoss,
  );
  const toBoss = await endRoundAsAdmin(bossFrom, [lib.properties.id, hall.properties.id]);
  const bossRound: number = toBoss.json?.next?.id;
  check(
    "主持人結束這局、指定下一局的大魔王是總圖跟普通教學館（round:ended 的 next 就有）",
    toBoss.status === 200 && toBoss.json.next.bosses.map((b: any) => b.name).join() === "總圖書館,普通教學館" &&
      toBoss.json.next.bosses.every((b: any) => b.maxHp === 15 && b.bonusScore === 50),
    toBoss.json?.next,
  );
  const slayer1 = await api("POST", "/auth/guest", null, { nickname: "魔王殺手甲", teamId: RED });
  const slayer2 = await api("POST", "/auth/guest", null, { nickname: "魔王殺手乙", teamId: RED });
  const k1 = connect(slayer1.json.token);
  const k2 = connect(slayer2.json.token);
  const watcher5 = io(BASE, { auth: { spectator: true }, transports: ["websocket"], reconnection: false });
  const watched5: { event: string; payload: any }[] = [];
  watcher5.onAny((event: string, payload: unknown) => watched5.push({ event, payload }));
  await Promise.all([k1.ready, k2.ready, new Promise<void>((r, j) => (watcher5.on("connect", () => r()), watcher5.on("connect_error", j)))]);
  const libBoss = { lat: lib.properties.centroidLat, lng: lib.properties.centroidLng, mode: "SINGLE", buildingId: lib.properties.id };
  const bossShots: any[] = [];
  for (let i = 0; i < 15; i++) {
    await wait(350);
    bossShots.push(await (i % 2 === 0 ? k1 : k2).emit("paint:shoot", libBoss));
  }
  const bossHp = bossShots.map((r) => r.data?.updatedBuildings?.[0]?.hp);
  check(
    "兩個人輪流打大魔王總圖：要 15 層才塗滿（1、2…15），中間不會提早算佔領",
    bossHp.join() === Array.from({ length: 15 }, (_, i) => i + 1).join() &&
      bossShots.every((r) => r.data.updatedBuildings[0].maxHp === 15) && bossShots.slice(0, 14).every((r) => !r.data.updatedBuildings[0].capturedAt),
    bossHp,
  );
  const lastBoss = bossShots[14].data;
  check(
    "補上第 15 層的人解鎖「打倒大魔王」（也順便是「最後一塊拼圖」）",
    !!lastBoss?.updatedBuildings[0].capturedAt && lastBoss.achievements.some((a: any) => a.id === "boss_slayer") && lastBoss.achievements.some((a: any) => a.id === "first_capture"),
    lastBoss?.achievements,
  );
  check("幫忙打的另一個人沒有「打倒大魔王」", bossShots.filter((_, i) => i % 2 === 1).every((r) => !r.data.achievements.some((a: any) => a.id === "boss_slayer")));
  const cvBoss = (await api("GET", "/map/canvas")).json;
  check(
    "分數：15 個水花 + 大魔王 50 分 = 65 分、佔領 1 棟",
    cvBoss.roundId === bossRound && teamScore(cvBoss, RED)?.points === 65 && teamScore(cvBoss, RED)?.capturedBuildings === 1,
    cvBoss.score,
  );
  await wait(350);
  const normal = await k2.emit("paint:shoot", { lat: bA.properties.centroidLat, lng: bA.properties.centroidLng, mode: "SINGLE", buildingId: bA.properties.id });
  check("同一局不是大魔王的建築還是 5 層", normal.ok && normal.data.updatedBuildings[0]?.maxHp === 5, normal.data?.updatedBuildings);
  await wait(300);
  check(
    "大螢幕收到每一發的 canvas:painted，也收到「打倒大魔王」",
    watched5.filter((w) => w.event === "canvas:painted").length === 16 &&
      watched5.some((w) => w.event === "achievement:unlocked" && w.payload.achievement.id === "boss_slayer" && w.payload.nickname === "魔王殺手甲"),
    watched5.map((w) => w.event),
  );
  const bossEnd = await endRoundAsAdmin(bossRound, null);
  const bossResult = bossEnd.json?.round?.result;
  check(
    "結算記下大魔王最後是誰的：總圖是這隊塗滿的（15/15），普通教學館沒人打",
    bossResult?.bosses?.length === 2 &&
      bossResult.bosses[0].buildingId === lib.properties.id && bossResult.bosses[0].ownerTeamId === RED && bossResult.bosses[0].hp === 15 && bossResult.bosses[0].captured === true &&
      bossResult.bosses[1].buildingId === hall.properties.id && bossResult.bosses[1].ownerTeamId === null && bossResult.bosses[1].captured === false,
    bossResult?.bosses,
  );
  check("結算的分數也有算大魔王的 50 分", bossResult?.teams?.find((x: any) => x.id === RED)?.points === 66, bossResult?.teams);
  const randomBoss = bossEnd.json?.next?.bosses ?? [];
  check(
    `沒指定的話下一局照設定隨機挑 ${bossPerRound} 隻，上一局的總圖、普通教學館這局不會再出來`,
    randomBoss.length === bossPerRound && randomBoss.every((b: any) => b.buildingId !== lib.properties.id && b.buildingId !== hall.properties.id) &&
      (randomBoss.length < 2 || distanceMeters(randomBoss[0], randomBoss[1]) >= 250),
    randomBoss,
  );
  const bossReplay: any = await (await fetch(`${BASE}/rounds/${bossRound}/replay`)).json();
  const libIndex = bossReplay.buildings?.indexOf(lib.properties.id);
  check(
    "回放裡有那局的大魔王（算分用），總圖的紀錄是 15 層的",
    bossReplay.bosses?.map((b: any) => b.buildingId).join() === `${lib.properties.id},${hall.properties.id}` &&
      bossReplay.hits.filter((h: number[]) => h[1] === libIndex).every((h: number[]) => h[4] === 15),
    bossReplay.bosses,
  );
  const oldRounds = (await api("GET", "/rounds")).json.history;
  check("以前沒有大魔王的局（例如主持人說不要的那局）查起來是空的", oldRounds.some((r: any) => r.id === bossFrom && r.bosses.length === 0), oldRounds.map((r: any) => [r.id, r.bosses.length]));
  const choices = await api("GET", "/map/boss-candidates");
  const choiceIds = new Set((choices.json?.candidates ?? []).map((c: any) => c.buildingId));
  check(
    "GET /map/boss-candidates：主持人挑大魔王的選單，不用登入，有一局幾隻，總圖在裡面，剛剛隨機挑的也都在裡面",
    choices.status === 200 && Number.isInteger(choices.json.perRound) && choices.json.perRound >= 0 && choices.json.candidates.length >= 10 &&
      choiceIds.has(lib.properties.id) && randomBoss.every((b: any) => choiceIds.has(b.buildingId)) &&
      choices.json.candidates.every((c: any) => c.name && !c.name.includes("#") && typeof c.lat === "number"),
    { perRound: choices.json?.perRound, count: choices.json?.candidates?.length },
  );
  k1.socket.close();
  k2.socket.close();
  watcher5.close();

  sa.socket.close();
  sb.socket.close();
  console.log(failures === 0 ? "\nALL PASSED" : `\n${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

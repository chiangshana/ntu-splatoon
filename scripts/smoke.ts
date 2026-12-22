// 端到端測試：真的去叫後端的 API，用兩個玩家（alice 紅隊、bob 藍隊）把主要的玩法全部走一輪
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
import { cellCenter, cellId, type CampusGrid } from "../src/domain/geo";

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
async function endRoundAsAdmin(roundId: number) {
  let last = { status: 0, json: null as any };
  for (const key of ADMIN_KEY_GUESSES) {
    last = await api("POST", "/admin/round/end", null, { roundId }, { "X-Admin-Key": key });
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

function parseCell(id: string) {
  const m = /^r(\d+)c(\d+)$/.exec(id);
  if (!m) throw new Error(`格子 id 格式不對：${id}`);
  return { row: Number(m[1]), col: Number(m[2]) };
}

async function main() {
  // ---- 基本 ----
  check("GET /health", (await api("GET", "/health")).json?.ok === true);
  const grid = await api("GET", "/map/grid");
  check(
    "GET /map/grid 有地圖、兩隊、OSM 的出處",
    grid.json?.campus?.rows > 0 && grid.json?.teams?.length === 2 && grid.json?.attribution?.includes("OpenStreetMap"),
    grid.json,
  );
  const g: CampusGrid = grid.json.campus;
  // 送位置都當成手機 GPS 給的（source: "gps"），這樣後端不管是測試模式還是正式模式（PLAY_MODE=gps）都收
  const at = (row: number, col: number, accuracy = 10) => ({ ...cellCenter(row, col, g), accuracy, source: "gps" });
  const atPlace = (p: { lat: number; lng: number }, accuracy = 10) => ({ lat: p.lat, lng: p.lng, accuracy, source: "gps" });
  const playMode: string = grid.json?.playMode;
  check("GET /map/grid 有說現在是測試模式還是正式模式", playMode === "test" || playMode === "gps", grid.json?.playMode);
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

  // ---- 登入 ----
  const a1 = await api("POST", "/auth/login", null, { nickname: "alice", password: "pass1234", teamId: "red" });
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
  const d1 = await api("POST", "/auth/login", null, { nickname: "dave", password: "pass1234", teamId: "red" });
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
  const b1 = await api("POST", "/auth/login", null, { nickname: "bob", password: "pass1234", teamId: "blue" });
  // 隨機分派：現在紅隊 2 個人（alice、dave）、藍隊 1 個人（bob），應該分到人少的藍隊
  const rnd = await api("POST", "/auth/login", null, { nickname: "gina", password: "pass1234", teamId: "random" });
  check("隊伍選隨機 → 分到人比較少的藍隊", rnd.status === 201 && rnd.json?.player?.teamId === "blue", rnd.json?.player);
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
  check("cells:revealed 裡有高塔那格而且是紅隊的", revealed.some((c: any) => c.id === towerCell && c.ownerTeamId === "red"));
  check("開視野不會開到校園外面的格子", revealed.every((c: any) => campusIds.has(c.id)));

  const l2 = await api("POST", "/players/me/location", B, at(t.row, t.col + 3));
  const bobSpentAt = Date.now();
  check("bob（REST 備援）在圖書館東邊第 3 格塗了藍色", l2.json?.claimed === true && l2.json?.cellId === bobCell, l2);
  await wait(200);
  const aSawBob = sa.take("cells:updated").flatMap((p) => p.cells);
  check("alice 隊看得到那格，所以收到 bob 塗色的 cells:updated", aSawBob.some((c: any) => c.id === bobCell && c.ownerTeamId === "blue"), aSawBob);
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
  check("bob 收到中間那格變紅色", bUpd.some((c: any) => c.id === midCell && c.ownerTeamId === "red"), bUpd);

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
  check("bob 看得到中間那格是紅隊的", bView[midCell].visible === true && bView[midCell].ownerTeamId === "red", bView[midCell]);
  const score1 = (await api("GET", "/map/score")).json.teams;
  const cellsOf = (id: string) => score1.find((x: any) => x.id === id)?.cells;
  check("記分板：紅隊 3 格、藍隊 1 格", cellsOf("red") === 3 && cellsOf("blue") === 1, score1);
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
  const far = { lat: g.originLat + 0.005, lng: g.originLng + 0.005, accuracy: 10, source: "gps" };
  await sa.emit("location:update", far);
  const out = await sa.emit("location:update", far);
  check("走出整個網格 → cellId 也是 null", out.ok && out.data.accepted && out.data.cellId === null, out);

  // ---- 測試模式跟正式模式（PLAY_MODE）：正式模式只收手機 GPS 的位置 ----
  const manual = await sa.emit("location:update", { ...far, source: "manual" });
  const noSource = await sa.emit("location:update", { lat: far.lat, lng: far.lng, accuracy: 10 });
  if (playMode === "gps") {
    check("正式模式：點地圖走路送來的位置 → GPS_ONLY", !manual.ok && manual.error?.code === "GPS_ONLY", manual);
    check("正式模式：沒說從哪來的位置也不收 → GPS_ONLY", !noSource.ok && noSource.error?.code === "GPS_ONLY", noSource);
  } else {
    check("測試模式：點地圖走路送來的位置照收", manual.ok && manual.data.accepted, manual);
    check("測試模式：沒說從哪來的位置也照收（還沒改的前端不會壞）", noSource.ok && noSource.data.accepted, noSource);
  }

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

  // ---- 墨水用完就不開視野（MS3 報告的「墨水耗盡仍開視野」） ----
  // frank 到圖書館南邊、沒人去過的地方：先塗一格（會開視野），再往西放技能把墨水花光，然後往東走一格
  const spot = [...campusIds].map(parseCell).find((c) => c.row > t.row + 6 && [1, 2, 3].every((d) => campusIds.has(cellId(c.row, c.col + d))));
  check("（測試前提）圖書館南邊找得到連續 4 格校園格子", spot);
  const F: string = (await api("POST", "/auth/login", null, { nickname: "frank", password: "pass1234", teamId: "blue" })).json.token;
  const sf = connect(F);
  await sf.ready;
  const fr1 = await sf.emit("location:update", at(spot!.row, spot!.col));
  await wait(200);
  check("frank 塗成功 → 開了周圍的視野", fr1.ok && fr1.data.claimed && sf.take("cells:revealed").flatMap((p) => p.cells).length > 1, fr1);
  for (const [ability, distance] of [["beam", 100], ["meteor", 100], ["snare", 60]] as const) {
    await sf.emit("ability:cast", { ability, direction: { x: -1, z: 0 }, distance });
  }
  const frankInk: number = (await api("GET", "/players/me", F)).json.ink;
  check(`（測試前提）frank 放技能把墨水花光了（剩 ${frankInk}，塗一格要 5）`, frankInk < 5, frankInk);
  await wait(200);
  sf.take("cells:revealed");
  const fr2 = await sf.emit("location:update", at(spot!.row, spot!.col + 1));
  await wait(200);
  const revealedNoInk = sf.take("cells:revealed").flatMap((p) => p.cells);
  check(
    "墨水不夠塗色的時候，走到新的一格不會開視野",
    fr2.ok && fr2.data.accepted && fr2.data.claimed === false && revealedNoInk.length === 0,
    { fr2, revealed: revealedNoInk.length },
  );
  sf.socket.close();

  const [e1, e2] = await Promise.all([endRoundAsAdmin(2), endRoundAsAdmin(2)]);
  check("同時按兩次結束第 2 局，只會結束一次（另一個 ROUND_CLOSED）", [e1.status, e2.status].sort().join() === "200,409", [e1, e2]);
  const e3 = await endRoundAsAdmin(2);
  check("之後再按結束第 2 局也一樣是 ROUND_CLOSED，不會把第 3 局也結束掉", e3.status === 409 && e3.json?.error?.code === "ROUND_CLOSED", e3);

  sa.socket.close();
  sb.socket.close();
  console.log(failures === 0 ? "\nALL PASSED" : `\n${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

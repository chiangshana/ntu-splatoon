// 壓力測試：故意讓很多請求同時打進來，看後端會不會卡死（deadlock）或出錯（500）
//
// 做法：同一隊的兩個人，同時沿著同一列格子走、中間再同時放幾個技能，
// 幾十個請求會一起搶同樣的格子跟視野。全部回來、沒有 500 就算過
// 有些請求會被擋（例如墨水不夠、技能冷卻），那是正常的遊戲規則，不算錯
// 3D 畫布也一起測：另一隊的兩個人加進來，四個人同時對同一棟建築噴單發、丟水彈（水彈會打到好幾棟，最容易互相卡住）
//
// 每次隨機挑一列校園的格子走，不用清資料庫，可以一直重跑
// 想指定走哪一列：ROW=13 npm run test:e2e
import { cellCenter, type CampusGrid } from "../src/domain/geo";

const BASE = process.env.BASE ?? "http://localhost:3000";

async function api(method: string, path: string, token?: string | null, body?: unknown): Promise<{ status: number; json: any }> {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function main() {
  const suffix = Date.now().toString(36);
  const grid = (await api("GET", "/map/grid")).json;
  const g: CampusGrid = grid.campus;
  const joinable: string[] = grid.teams.filter((t: any) => t.joinable).map((t: any) => t.id);
  const teamId = joinable[Math.floor(Math.random() * joinable.length)];
  const otherTeam = joinable.find((id) => id !== teamId)!;

  const tokens: string[] = [];
  for (const name of [`carol${suffix}`, `dave${suffix}`]) {
    tokens.push((await api("POST", "/auth/login", null, { nickname: name, password: "pass1234", teamId })).json.token);
  }
  const others: string[] = [];
  for (const name of [`eve${suffix}`, `frank${suffix}`]) {
    others.push((await api("POST", "/auth/login", null, { nickname: name, password: "pass1234", teamId: otherTeam })).json.token);
  }

  // 挑一列校園格子比較多的，沿著那一列走
  const cells: { row: number; col: number }[] = (await api("GET", "/map/cells", tokens[0])).json.cells;
  const colsByRow = new Map<number, number[]>();
  for (const c of cells) colsByRow.set(c.row, [...(colsByRow.get(c.row) ?? []), c.col]);
  const longRows = [...colsByRow.keys()].filter((r) => colsByRow.get(r)!.length >= 15);
  const row = process.env.ROW ? Number(process.env.ROW) : longRows[Math.floor(Math.random() * longRows.length)];
  const cols = [...(colsByRow.get(row) ?? [])].sort((a, b) => a - b);

  const jobs: Promise<{ status: number; json: any }>[] = [];
  for (const col of cols) {
    for (const t of tokens) jobs.push(api("POST", "/players/me/location", t, { ...cellCenter(row, col, g), accuracy: 10 }));
  }
  // 中間插幾個技能（有些會因為冷卻、墨水不夠被擋，那是正常的業務錯誤）
  for (const t of tokens) {
    jobs.push(api("POST", "/abilities/snare/cast", t, { direction: { x: 1, z: 0 }, distance: 40 }));
    jobs.push(api("POST", "/abilities/ice/cast", t, { direction: { x: 1, z: 0 }, distance: 100 }));
  }

  // 3D 畫布：隨便挑一棟有名字的建築，四個人同時對它噴、在它旁邊丟水彈
  const named = (await api("GET", "/map/buildings")).json.features.filter((f: any) => f.properties.hasRealName);
  const target = named[Math.floor(Math.random() * named.length)].properties;
  const shot = { lat: target.centroidLat, lng: target.centroidLng, buildingId: target.id };
  for (const t of [...tokens, ...others]) {
    for (let i = 0; i < 3; i++) jobs.push(api("POST", "/paint/shoot", t, { ...shot, mode: "SINGLE" }));
    jobs.push(api("POST", "/paint/shoot", t, { ...shot, mode: "BOMB" }));
  }

  const started = Date.now();
  const results = await Promise.all(jobs);
  const ms = Date.now() - started;
  const byStatus: Record<string, number> = {};
  for (const r of results) {
    const key = r.status >= 400 ? `${r.status} ${r.json?.error?.code}` : String(r.status);
    byStatus[key] = (byStatus[key] ?? 0) + 1;
  }
  console.log(`${teamId} 隊在 row ${row}（${cols.length} 格）：${results.length} 個請求同時送出，${ms} ms 全部回來`, byStatus);
  // 畫布上每棟建築的層數都要合理：0 ～ maxHp，0 層的一定是白的
  const canvas = (await api("GET", "/map/canvas")).json;
  const broken = canvas.buildings.filter((b: any) => b.hp < 0 || b.hp > b.maxHp || (b.hp === 0) !== (b.ownerTeamId === null));
  console.log(`3D 畫布打的是「${target.name}」，畫布上 ${canvas.buildings.length} 棟有紀錄，${broken.length === 0 ? "層數都合理" : `有 ${broken.length} 棟層數不對`}`);
  if (broken.length > 0) console.log(broken);
  const internal = results.filter((r) => r.status >= 500);
  const passed = internal.length === 0 && broken.length === 0;
  console.log(passed ? "STRESS PASSED（沒有 500，建築層數都合理）" : `STRESS FAILED：${internal.length} 個 500、${broken.length} 棟層數不對`);
  process.exit(passed ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

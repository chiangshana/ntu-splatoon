/**
 * 縮時回放：把一局裡的每個水花、建築被打中的每一下，照時間排好、壓小，給大螢幕快轉重播
 *
 * 為什麼要壓：一局 15 分鐘、很多人一起玩的話會有好幾千個水花，
 * 每一筆都寫成 { "lat": …, "lng": … } 會很大，所以改成一排數字，隊伍、建築用編號
 * 太多的話會平均挑一部分（maxEvents），建築每棟的最後一下一定留著，重播完的顏色才會跟結算一樣
 *
 * 這裡只做計算、不碰資料庫，讀資料庫的是 services/replay.service.ts，測試在 test/replay.test.ts
 */
import type { PaintMode } from "./paint";

export const REPLAY_MODES: PaintMode[] = ["SINGLE", "BOMB", "TRAIL"];

export interface ReplaySplatterIn {
  createdAt: Date;
  lat: number;
  lng: number;
  teamId: string;
  mode: PaintMode;
}

export interface ReplayHitIn {
  createdAt: Date;
  buildingId: string;
  ownerTeamId: string | null; // 打完之後是哪隊的
  hp: number; // 打完之後幾層
  maxHp: number;
  captured: boolean;
}

/**
 * 給前端的樣子：
 * - splatters 每一筆是 [第幾毫秒, 緯度, 經度, 隊伍編號, 噴法編號]
 * - hits 每一筆是 [第幾毫秒, 建築編號, 打完是哪隊（-1 是白的）, 打完幾層, 幾層塗滿, 這下有沒有塗滿（1 或 0）]
 * 「第幾毫秒」是從這局開始算；隊伍編號對 teams、建築編號對 buildings、噴法編號對 modes
 */
export interface ReplayPacked {
  durationMs: number;
  teams: string[];
  buildings: string[];
  modes: PaintMode[];
  splatters: [number, number, number, number, number][];
  hits: [number, number, number, number, number, 0 | 1][];
  thinned: boolean; // true 就是太多了，有挑過（地上的水花會少一些，建築最後的顏色還是對的）
}

/** 從 list 平均挑最多 max 個，第一個跟最後一個一定在，順序不變 */
export function sampleEvenly<T>(list: T[], max: number): T[] {
  if (list.length <= max) return list;
  if (max <= 0) return [];
  if (max === 1) return [list[list.length - 1]];
  const step = (list.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => list[Math.round(i * step)]);
}

/**
 * 建築被打中的紀錄太多的時候挑一部分：每棟的最後一下一定留（重播完的顏色才對），
 * 剩下的名額再從其他的平均挑。順序不變
 */
export function thinHits<T extends { buildingId: string }>(hits: T[], max: number): T[] {
  if (hits.length <= max) return hits;
  const lastOf = new Map<string, number>();
  hits.forEach((h, i) => lastOf.set(h.buildingId, i));
  const keep = new Set(lastOf.values());
  const rest = hits.map((_, i) => i).filter((i) => !keep.has(i));
  for (const i of sampleEvenly(rest, Math.max(0, max - keep.size))) keep.add(i);
  return hits.filter((_, i) => keep.has(i));
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6; // 小數點後 6 位，大概 10 公分，夠準了

/**
 * 把一局的水花跟建築紀錄壓成回放的格式
 * teamOrder：隊伍的順序（前端照這個順序拿顏色）；沒列到的隊伍會自己加在後面
 * 水花要先照時間排好；建築紀錄要照寫進資料庫的順序（BuildingHit 的 id）排好
 */
export function packReplay(input: {
  startedAt: Date;
  endedAt: Date; // 還沒結束的局就給現在的時間
  teamOrder: string[];
  splatters: ReplaySplatterIn[];
  hits: ReplayHitIn[];
  maxEvents: number; // 水花、建築紀錄各最多幾筆
}): ReplayPacked {
  const start = input.startedAt.getTime();
  const durationMs = Math.max(0, input.endedAt.getTime() - start);
  const at = (d: Date) => Math.min(durationMs, Math.max(0, d.getTime() - start));

  const teams = [...input.teamOrder];
  const teamIndex = (id: string) => {
    let i = teams.indexOf(id);
    if (i === -1) i = teams.push(id) - 1;
    return i;
  };
  const buildings: string[] = [];
  const buildingIndex = new Map<string, number>();
  const buildingNo = (id: string) => {
    let i = buildingIndex.get(id);
    if (i === undefined) {
      i = buildings.push(id) - 1;
      buildingIndex.set(id, i);
    }
    return i;
  };

  const splatters = sampleEvenly(input.splatters, input.maxEvents);
  const hits = thinHits(input.hits, input.maxEvents);
  // 建築紀錄的時間不能往回跳：很多人同時打同一棟的時候，先拿到時間的人不一定先寫進去，
  // 前端是照時間播的，所以照寫進去的順序，時間只能一樣或更晚，最後的顏色才會跟結算一樣
  let lastHitAt = 0;
  const hitAt = (d: Date) => (lastHitAt = Math.max(lastHitAt, at(d)));
  return {
    durationMs,
    teams,
    buildings,
    modes: REPLAY_MODES,
    splatters: splatters.map((s) => [at(s.createdAt), round6(s.lat), round6(s.lng), teamIndex(s.teamId), REPLAY_MODES.indexOf(s.mode)]),
    hits: hits.map((h) => [
      hitAt(h.createdAt),
      buildingNo(h.buildingId),
      h.ownerTeamId === null ? -1 : teamIndex(h.ownerTeamId),
      h.hp,
      h.maxHp,
      h.captured ? 1 : 0,
    ]),
    thinned: splatters.length < input.splatters.length || hits.length < input.hits.length,
  };
}

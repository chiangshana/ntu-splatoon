/**
 * 本局任務：每一局從下面的清單抽 3 個，大家拿到的都一樣，完成一個就補墨水
 *
 * 抽哪 3 個是照「第幾局」算的（同一局不管問幾次都一樣），所以不用存進資料庫
 * 進度是每個人自己的，只算這一局做的事（3D 畫布）
 *
 * 想加新的任務：在 MISSIONS 加一個，stat 要是 RoundStats 裡有的那幾種
 * 獎勵多少墨水、一局抽幾個，在 config.ts 的 canvas3d.missions 改
 *
 * 這裡只做計算、不碰資料庫，測試在 test/missions.test.ts
 */

/** 這個人這一局做了多少事，任務的進度就是看這些數字 */
export interface RoundStats {
  splatters: number; // 噴了幾發（哪種噴法都算）
  bombs: number; // 丟了幾顆超大水彈
  trails: number; // 留了幾個走路軌跡
  buildings: number; // 塗到（或洗到）幾棟不同的建築
  captures: number; // 親手塗滿幾棟
  washes: number; // 洗掉別隊幾層漆
}

export type MissionStat = keyof RoundStats;

export interface Mission {
  id: string;
  text: string; // 給玩家看的任務說明
  stat: MissionStat; // 看哪個數字
  target: number; // 到多少算完成
}

export const MISSIONS: Mission[] = [
  { id: "shots20", text: "噴 20 發漆彈（哪種都算）", stat: "splatters", target: 20 },
  { id: "bombs2", text: "丟 2 顆超大水彈", stat: "bombs", target: 2 },
  { id: "trail10", text: "邊走邊噴，留下 10 個走路軌跡", stat: "trails", target: 10 },
  { id: "buildings5", text: "塗到 5 棟不同的建築", stat: "buildings", target: 5 },
  { id: "capture1", text: "親手補上塗滿一棟的最後一發", stat: "captures", target: 1 },
  { id: "wash3", text: "洗掉別隊 3 層漆", stat: "washes", target: 3 },
];

/**
 * 第 roundId 局的任務
 * walking 是 false 的時候（教室裡點地圖玩，不會真的走路），不抽要走路的任務
 */
export function missionsForRound(roundId: number, opts: { count: number; walking: boolean }): Mission[] {
  const pool = MISSIONS.filter((m) => opts.walking || m.stat !== "trails");
  // 用局數當亂數種子洗牌：同一局每次洗出來都一樣，不同局會不一樣
  const random = seededRandom(roundId);
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, Math.max(0, opts.count));
}

/** 任務的進度，最多就是 target（超過了也只顯示滿的） */
export function missionProgress(m: Mission, stats: RoundStats): number {
  return Math.min(m.target, Math.max(0, stats[m.stat]));
}

/** 這些任務裡面，有哪些剛好達成了（done 是之前就完成過的，不會再算一次） */
export function newlyCompleted(missions: Mission[], stats: RoundStats, done: Set<string>): Mission[] {
  return missions.filter((m) => !done.has(m.id) && stats[m.stat] >= m.target);
}

// 給一個數字當種子，每次叫都吐一個 0～1 的亂數，同一個種子吐出來的順序都一樣（mulberry32 這個算法）
function seededRandom(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

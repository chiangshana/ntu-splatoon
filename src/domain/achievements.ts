/**
 * 成就徽章：做到某件事就解鎖一個，永久的，一局結束也不會清掉
 *
 * 想加新的成就：
 * 1. 在下面 ACHIEVEMENTS 加一個（id 用英文、不要跟別的重複，解鎖過的人資料庫存的就是這個 id）
 * 2. 在 earnedByPainting 寫什麼時候算達成（噴漆相關的），
 *    或是在 services/progress.service.ts 自己找地方解鎖（例如找神廟、一局結束、做完新手教學）
 * 想改門檻（例如 100 發改 200 發）改 GOALS 就好，說明文字會跟著變
 *
 * 這裡只做計算、不碰資料庫，測試在 test/achievements.test.ts
 */
import type { PaintMode } from "./paint";

/** 門檻，說明文字跟判斷都用這裡的數字 */
export const GOALS = {
  hundred: 100, // 累計噴幾發
  walker: 50, // 累計幾個走路軌跡
  landlord: 10, // 累計親手塗滿幾棟
  explorer: 10, // 塗過幾棟不同的建築
  bomber: 3, // 一顆水彈同時塗到幾棟
};

export const ACHIEVEMENTS = [
  { id: "first_shot", emoji: "🎯", name: "第一發", description: "噴出第一發漆彈" },
  { id: "hundred", emoji: "💯", name: "百發百中", description: `累計噴 ${GOALS.hundred} 發` },
  { id: "walker", emoji: "👟", name: "散步達人", description: `邊走邊噴，累計留下 ${GOALS.walker} 個走路軌跡` },
  { id: "first_capture", emoji: "🏁", name: "最後一塊拼圖", description: "親手補上塗滿一棟的最後一發" },
  { id: "landlord", emoji: "🏰", name: "包租公", description: `累計親手塗滿 ${GOALS.landlord} 棟` },
  { id: "explorer", emoji: "🗺️", name: "校園巡禮", description: `塗過 ${GOALS.explorer} 棟不同的建築` },
  { id: "cleaner", emoji: "🧽", name: "洗白白", description: "把別隊的建築洗回白的" },
  { id: "bomber", emoji: "💣", name: "一石三鳥", description: `一顆超大水彈同時塗到 ${GOALS.bomber} 棟` },
  { id: "shrine_hunter", emoji: "⛩️", name: "神廟獵人", description: "一局之內找到全部的隱藏神廟" },
  { id: "mvp", emoji: "👑", name: "本局 MVP", description: "拿到一局的 MVP 第一名（3D 畫布）" },
  { id: "winner", emoji: "🏆", name: "勝利的滋味", description: "有出力的那一局，你們隊贏了" },
  { id: "graduate", emoji: "🎓", name: "新手畢業", description: "做完新手教學的每一步" },
  { id: "boss_slayer", emoji: "👹", name: "打倒大魔王", description: "親手補上本局大魔王的最後一發" },
] as const;

export type AchievementId = (typeof ACHIEVEMENTS)[number]["id"];
export type Achievement = (typeof ACHIEVEMENTS)[number];

const byId = new Map<string, Achievement>(ACHIEVEMENTS.map((a) => [a.id, a]));

/** 用 id 找成就。資料庫裡有、但這裡已經刪掉的成就會拿到 undefined */
export function achievementById(id: string): Achievement | undefined {
  return byId.get(id);
}

/** 這個人到現在為止（每一局加起來）的累計數字，包含剛噴的這一發 */
export interface CareerStats {
  splatters: number; // 噴了幾發（地上的水花，哪種噴法都算）
  trails: number; // 其中幾個是走路軌跡
  captures: number; // 親手塗滿幾棟（打出塗滿那一下的人才算）
  clears: number; // 把別隊的建築洗回白的幾次
  buildings: number; // 打中過幾棟不同的建築
}

/** 剛噴的這一發 */
export interface ShotFacts {
  mode: PaintMode;
  buildingsHit: number; // 這一發有幾棟建築真的被塗到或洗到（被擋下來的不算）
  bossCaptured?: boolean; // 這一發剛好把本局大魔王塗滿
}

/**
 * 噴完一發之後，達成了哪些噴漆相關的成就（已經解鎖過的也會列出來，呼叫的人自己挑掉）
 * 找神廟、MVP、勝利不在這裡，見 services/progress.service.ts
 */
export function earnedByPainting(career: CareerStats, shot: ShotFacts): AchievementId[] {
  const earned: AchievementId[] = [];
  if (career.splatters >= 1) earned.push("first_shot");
  if (career.splatters >= GOALS.hundred) earned.push("hundred");
  if (career.trails >= GOALS.walker) earned.push("walker");
  if (career.captures >= 1) earned.push("first_capture");
  if (career.captures >= GOALS.landlord) earned.push("landlord");
  if (career.buildings >= GOALS.explorer) earned.push("explorer");
  if (career.clears >= 1) earned.push("cleaner");
  if (shot.mode === "BOMB" && shot.buildingsHit >= GOALS.bomber) earned.push("bomber");
  if (shot.bossCaptured) earned.push("boss_slayer");
  return earned;
}

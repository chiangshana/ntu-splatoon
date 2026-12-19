/**
 * 3D 畫布的規則（照組內的規格書 v1.1 第 2 節）：漆彈打到建築會怎樣、分數怎麼算、走路回多少墨水
 *
 * 建築要打 5 發才會從 1 樓塗到屋頂（hp 0～5，每發 20%）：
 *   - 沒人的建築：打一發就變成你們隊的，hp = 1
 *   - 自己隊的：hp + 1，塗滿 5 層就算完全佔領，有 10 秒保護期
 *   - 別隊的：把對方的漆洗掉一層（hp - 1），洗到 0 就變回白的，下一發就能從 1 樓開始塗
 * 被擋下來的情況（地面的水花還是照留、墨水照扣，只是這棟建築不動）：
 *   - SHIELDED：建築有護盾
 *   - CONSECUTIVE_HIT：同一個人不能連續兩發打同一棟（要隊友接力，或換一棟）
 *   - ALREADY_FULL：自己隊已經塗滿了
 *   - BUILDING_COOLDOWN：別隊剛塗滿，還在 10 秒保護期
 *
 * 這裡只做計算、不碰資料庫，測試在 test/paint.test.ts
 */

/** 三種噴法：單發、超大水彈、走路軌跡 */
export type PaintMode = "SINGLE" | "BOMB" | "TRAIL";

/** 一棟建築在這一局的塗色進度（資料庫 BuildingState 那張表存的就是這些） */
export interface BuildingPaint {
  ownerTeamId: string | null; // 誰的漆，null 是白的（hp = 0）
  hp: number; // 塗了幾層，0 ～ maxHp
  maxHp: number; // 幾層塗滿，預設 5
  lastPaintedById: string | null; // 最後一發打中的人（擋同一個人連打用）
  capturedAt: Date | null; // 塗滿的時間（算保護期用）
  shieldUntil: Date | null; // 護盾到什麼時候（之後給道具用）
}

export interface PaintRules {
  buildingCooldownSec: number; // 塗滿之後的保護期
  forbidConsecutiveBuildingHit: boolean; // 同一個人能不能連續打同一棟（自己測 5 層動畫的時候可以先改 false）
}

export type BlockReason = "SHIELDED" | "CONSECUTIVE_HIT" | "ALREADY_FULL" | "BUILDING_COOLDOWN";

/** 打中的那一下是塗自己隊的（PAINT，白的變 1 樓也算）還是洗掉別隊的一層（WASH） */
export type HitEffect = "PAINT" | "WASH";

export type PaintOutcome =
  | { ok: true; next: BuildingPaint; effect: HitEffect; captured: boolean } // captured：這一發剛好把它塗滿
  | { ok: false; reason: BlockReason };

/** 一張白的建築（這一局還沒人打過） */
export function blankBuilding(maxHp: number): BuildingPaint {
  return { ownerTeamId: null, hp: 0, maxHp, lastPaintedById: null, capturedAt: null, shieldUntil: null };
}

/** 一發打到一棟建築，建築會變成怎樣（規格書 2.2 的狀態機，照順序判斷） */
export function paintBuilding(
  b: BuildingPaint,
  shooter: { playerId: string; teamId: string },
  now: Date,
  rules: PaintRules,
): PaintOutcome {
  // 1. 護盾
  if (b.shieldUntil && b.shieldUntil > now) return { ok: false, reason: "SHIELDED" };
  // 2. 同一個人不能連打
  if (rules.forbidConsecutiveBuildingHit && b.lastPaintedById === shooter.playerId) return { ok: false, reason: "CONSECUTIVE_HIT" };

  const hit = { lastPaintedById: shooter.playerId };
  // 3A. 白的：變成自己隊的 1 樓
  if (b.ownerTeamId === null || b.hp <= 0) {
    const captured = b.maxHp <= 1;
    return { ok: true, effect: "PAINT", captured, next: { ...b, ...hit, ownerTeamId: shooter.teamId, hp: 1, capturedAt: captured ? now : null } };
  }
  // 3B. 自己隊的：往上加一層，剛好塗滿就開始保護期
  if (b.ownerTeamId === shooter.teamId) {
    if (b.hp >= b.maxHp) return { ok: false, reason: "ALREADY_FULL" };
    const hp = b.hp + 1;
    const captured = hp >= b.maxHp;
    return { ok: true, effect: "PAINT", captured, next: { ...b, ...hit, hp, capturedAt: captured ? now : b.capturedAt } };
  }
  // 3C. 別隊的：剛塗滿還在保護期就洗不動，不然洗掉一層，洗到 0 就變回白的
  if (b.hp >= b.maxHp && b.capturedAt && now.getTime() - b.capturedAt.getTime() < rules.buildingCooldownSec * 1000) {
    return { ok: false, reason: "BUILDING_COOLDOWN" };
  }
  const hp = b.hp - 1;
  if (hp <= 0) return { ok: true, effect: "WASH", captured: false, next: { ...b, ...hit, ownerTeamId: null, hp: 0, capturedAt: null } };
  return { ok: true, effect: "WASH", captured: false, next: { ...b, ...hit, hp, capturedAt: null } };
}

/** 被擋下來的時候給玩家看的話（規格書 7.2） */
export function blockMessage(reason: BlockReason, buildingName: string): string {
  switch (reason) {
    case "BUILDING_COOLDOWN":
      return `地面已上色！但「${buildingName}」剛被佔領，保護期內無法搶奪`;
    case "CONSECUTIVE_HIT":
      return `地面已上色！但同一人不能連打「${buildingName}」，快找隊友接力或換棟塗`;
    case "ALREADY_FULL":
      return `「${buildingName}」已經被你們隊完全塗滿囉！`;
    case "SHIELDED":
      return `地面已上色！但「${buildingName}」目前有護盾保護`;
  }
}

/** 塗滿了沒（記分板的「佔領幾棟」只算塗滿的） */
export const isCaptured = (b: Pick<BuildingPaint, "hp" | "maxHp">) => b.hp >= b.maxHp;

// ---- 分數 ----

/** 每種噴法留下一個水花算幾分（規格書 2.1：單發 1、水彈 3、軌跡 1） */
export type SplatterPoints = Record<PaintMode, number>;

export interface TeamCanvasScore {
  id: string;
  name: string;
  color: string;
  capturedBuildings: number; // 完全塗滿的建築有幾棟
  splatters: number; // 地上的水花有幾個
  points: number; // 總分 = 水花分數 + 塗滿的建築各加 bonusScore（預設 5）
}

/**
 * 算每隊的分數
 * splatterCounts：每隊每種噴法有幾個水花；captured：塗滿的建築是哪隊的、值幾分
 */
export function scoreTeams(
  teams: { id: string; name: string; color: string }[],
  splatterCounts: { teamId: string; mode: PaintMode; count: number }[],
  captured: { ownerTeamId: string; bonusScore: number }[],
  points: SplatterPoints,
): TeamCanvasScore[] {
  return teams.map((t) => {
    const mine = splatterCounts.filter((s) => s.teamId === t.id);
    const buildings = captured.filter((c) => c.ownerTeamId === t.id);
    const splatters = mine.reduce((s, x) => s + x.count, 0);
    const splatterPoints = mine.reduce((s, x) => s + x.count * points[x.mode], 0);
    return {
      ...t,
      capturedBuildings: buildings.length,
      splatters,
      points: splatterPoints + buildings.reduce((s, b) => s + b.bonusScore, 0),
    };
  });
}

/** 照分數排、看誰贏：第一名有兩隊一樣多就是平手，大家都 0 分也不算誰贏 */
export function rankCanvasTeams(teams: TeamCanvasScore[]): { teams: TeamCanvasScore[]; winnerTeamId: string | null } {
  const sorted = [...teams].sort((a, b) => b.points - a.points);
  const [first, second] = sorted;
  const won = first !== undefined && first.points > 0 && (second === undefined || first.points > second.points);
  return { teams: sorted, winnerTeamId: won ? first.id : null };
}

// ---- 走路回墨水（規格書 6.3） ----

/**
 * 每有效走滿 10 公尺回 perTenMeters 點墨水，沒滿 10 公尺的部分留著下次接著算
 * carryMeters：上次還沒滿 10 公尺的部分；movedMeters：這次走了多遠
 */
export function walkInk(carryMeters: number, movedMeters: number, perTenMeters: number): { gained: number; carryMeters: number } {
  const total = Math.max(0, carryMeters) + Math.max(0, movedMeters);
  const steps = Math.floor(total / 10);
  return { gained: steps * perTenMeters, carryMeters: total - steps * 10 };
}

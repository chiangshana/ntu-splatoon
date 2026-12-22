/**
 * 佔領的規則：一格現在能不能被塗、能不能加護盾
 * 只負責判斷，不碰資料庫，所以很好測（test/territory.test.ts）
 */

/** 一格現在的狀態 */
export interface CellState {
  ownerTeamId: string | null; // 哪一隊的，沒人就是 null
  claimedAt: Date | null; // 最後被塗的時間
  shieldUntil: Date | null; // 護盾到什麼時候
}

// 不能塗的原因：本來就是自己隊的、有護盾、剛被塗過還在冷卻
export type ClaimBlock = "ALREADY_OURS" | "SHIELDED" | "COOLDOWN";

/** 回傳不能塗的原因；可以塗的話回傳 null */
export function claimBlock(
  cell: CellState,
  teamId: string,
  now: Date,
  rules: { cooldownSec: number; breakShield?: boolean }, // breakShield：可以無視護盾（雷暴長槍）
): ClaimBlock | null {
  if (cell.ownerTeamId === teamId) return "ALREADY_OURS";
  if (!rules.breakShield && cell.shieldUntil && cell.shieldUntil > now) return "SHIELDED";
  if (cell.claimedAt && now.getTime() - cell.claimedAt.getTime() < rules.cooldownSec * 1000) return "COOLDOWN";
  return null;
}

/** 護盾只能加在自己隊的格子，而且只會讓護盾變久，不會把本來比較久的蓋成比較短 */
export function canShield(cell: CellState, teamId: string, until: Date): boolean {
  return cell.ownerTeamId === teamId && (!cell.shieldUntil || cell.shieldUntil < until);
}

/**
 * 一局一局玩：時間到就結算，看哪隊格子最多，然後整張地圖清空重來
 *
 * 這個檔案只負責「算」：這局幾點結束、誰贏
 * 真的去清資料庫、開下一局的是 services/round.service.ts
 */

export interface TeamCells {
  id: string;
  name: string;
  color: string;
  cells: number; // 結束的時候佔了幾格
}

/** 一隊的結算：2D 的格子數，加上 3D 畫布的佔領棟數、水花數、總分 */
export interface TeamResult extends TeamCells {
  capturedBuildings: number;
  splatters: number;
  points: number;
}

/** 存進資料庫的結算結果（Round.result 那欄） */
export interface RoundResult {
  teams: TeamResult[]; // 照決定輸贏的那個數字從多排到少
  winnerTeamId: string | null; // 平手、或大家都 0 的話是 null
  decidedBy: "points" | "cells"; // 這局是看 3D 畫布的分數還是 2D 的格子數決定輸贏
  mvp: { nickname: string; teamId: string; cells: number }[]; // 2D：結束時手上格子最多的前三個人
  canvasMvp: { playerId?: string; nickname: string; teamId: string; points: number; splatters: number }[]; // 3D：噴最多分的前三個人（playerId 是 12/18 之後的局才有）
  // 本局大魔王結束的時候是誰的、塗到幾層（12/19 之後的局才有，見 domain/bosses.ts）
  bosses?: { buildingId: string; name: string; ownerTeamId: string | null; hp: number; maxHp: number; captured: boolean }[];
}

/** 這局幾點結束。minutes 填 0 就是不限時間，要主持人自己按結束 */
export function roundEndsAt(startedAt: Date, minutes: number): Date | null {
  return minutes > 0 ? new Date(startedAt.getTime() + minutes * 60_000) : null;
}

/** 誰贏：格子最多的那隊。第一名有兩隊一樣多就算平手，大家都是 0 也不算誰贏 */
export function decideWinner<T extends TeamCells>(teams: T[]): { teams: T[]; winnerTeamId: string | null } {
  const sorted = [...teams].sort((a, b) => b.cells - a.cells);
  const [first, second] = sorted;
  const won = first !== undefined && first.cells > 0 && (second === undefined || first.cells > second.cells);
  return { teams: sorted, winnerTeamId: won ? first.id : null };
}

/**
 * 一局誰贏：這局有人在 3D 畫布上得分，就比 3D 的總分（規格書 v1.1）；
 * 大家都只玩 2D（3D 都是 0 分），就照以前比格子數
 */
export function decideRoundWinner(teams: TeamResult[]): { teams: TeamResult[]; winnerTeamId: string | null; decidedBy: "points" | "cells" } {
  if (!teams.some((t) => t.points > 0)) return { ...decideWinner(teams), decidedBy: "cells" };
  const sorted = [...teams].sort((a, b) => b.points - a.points);
  const [first, second] = sorted;
  const won = first !== undefined && (second === undefined || first.points > second.points);
  return { teams: sorted, winnerTeamId: won ? first.id : null, decidedBy: "points" };
}

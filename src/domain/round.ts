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

/** 存進資料庫的結算結果（Round.result 那欄） */
export interface RoundResult {
  teams: TeamCells[]; // 照格子數從多排到少
  winnerTeamId: string | null; // 平手、或大家都 0 格的話是 null
  mvp: { nickname: string; teamId: string; cells: number }[]; // 結束時手上格子最多的前三個人
}

/** 這局幾點結束。minutes 填 0 就是不限時間，要主持人自己按結束 */
export function roundEndsAt(startedAt: Date, minutes: number): Date | null {
  return minutes > 0 ? new Date(startedAt.getTime() + minutes * 60_000) : null;
}

/** 誰贏：格子最多的那隊。第一名有兩隊一樣多就算平手，大家都是 0 也不算誰贏 */
export function decideWinner(teams: TeamCells[]): { teams: TeamCells[]; winnerTeamId: string | null } {
  const sorted = [...teams].sort((a, b) => b.cells - a.cells);
  const [first, second] = sorted;
  const won = first !== undefined && first.cells > 0 && (second === undefined || first.cells > second.cells);
  return { teams: sorted, winnerTeamId: won ? first.id : null };
}

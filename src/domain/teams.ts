/**
 * 隨機分派隊伍：註冊的時候隊伍選「隨機」，就幫他挑一隊
 *
 * 不是完全亂抽，是挑現在人最少的那隊（一樣少的話才從那幾隊裡面隨便抽一隊），
 * 這樣大家都按隨機的時候，每隊的人數會差不多
 * 只做計算、不碰資料庫，測試在 test/teams.test.ts
 */

/** teams：每隊現在有幾個人；random：給 0～1 之間的亂數（測試的時候可以固定） */
export function pickBalancedTeam(teams: { id: string; players: number }[], random: () => number = Math.random): string {
  if (teams.length === 0) throw new Error("沒有隊伍可以分");
  const fewest = Math.min(...teams.map((t) => t.players));
  const candidates = teams.filter((t) => t.players === fewest);
  return candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))].id;
}

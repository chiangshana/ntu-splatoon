/**
 * 本局大魔王：開新的一局的時候挑、給前端看的樣子、一局結束的時候誰打倒了
 *
 * 規則跟怎麼挑在 domain/bosses.ts；一隻要幾層、加幾分、一局幾隻在 config.ts 的 canvas3d.bosses
 * 挑好的存在 Round.bosses，噴漆（paint.service.ts）建這局的建築紀錄的時候照這個給層數，算分的時候照這個加分
 */
import { buildingById, buildings } from "../buildings";
import { config } from "../config";
import type { Tx } from "../db";
import { bossCandidates, parseBosses, pickBosses, type BossPick } from "../domain/bosses";
import { AppError } from "../lib/errors";

const rules = () => config.canvas3d.bosses;

/** 一局存的大魔王（Round.bosses 那欄）讀出來 */
export function bossesOf(round: { bosses: unknown } | null | undefined): BossPick[] {
  return parseBosses(round?.bosses);
}

/** 給前端看的樣子：哪一棟、叫什麼、在哪、要幾層、塗滿加幾分 */
export function bossView(b: BossPick) {
  const building = buildingById(b.buildingId);
  return {
    buildingId: b.buildingId,
    name: building?.name ?? b.buildingId,
    lat: building?.center.lat ?? null,
    lng: building?.center.lng ?? null,
    maxHp: b.maxHp,
    bonusScore: b.bonusScore,
  };
}

/** 主持人在 2D 頁挑下一局大魔王的選單：能當大魔王的建築，照名字排（GET /map/boss-candidates） */
export function bossChoices() {
  return bossCandidates(buildings, rules().minAreaSqm)
    .map((b) => ({ buildingId: b.id, name: b.name, lat: b.center.lat, lng: b.center.lng }))
    .sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));
}

/** 主持人指定的建築 id 都要存在、不能重複，不然回 400 */
export function checkBossIds(ids: string[]): string[] {
  const unique = [...new Set(ids)];
  const unknown = unique.filter((id) => !buildingById(id));
  if (unknown.length > 0) throw new AppError(400, "UNKNOWN_BUILDING", `沒有這棟建築：${unknown.join("、")}`, { unknown });
  return unique;
}

/**
 * 下一局的大魔王
 * requested：主持人指定的建築 id（給空陣列就是下一局沒有大魔王）；沒給就隨機挑，上一局的（previous）先不要再出來
 */
export function nextBosses(previous: BossPick[], requested?: string[]): BossPick[] {
  const r = rules();
  const ids = requested
    ? requested
    : pickBosses(bossCandidates(buildings, r.minAreaSqm), {
        count: r.perRound,
        minGapMeters: r.minGapMeters,
        exclude: new Set(previous.map((b) => b.buildingId)),
        random: Math.random,
      }).map((b) => b.id);
  return ids.map((buildingId) => ({ buildingId, maxHp: r.maxHp, bonusScore: r.bonusScore }));
}

/** 一局結束的時候每隻大魔王的樣子：誰的、塗到幾層、有沒有塗滿（存進結算結果） */
export async function bossStandings(tx: Tx, roundId: number, bosses: BossPick[]) {
  if (bosses.length === 0) return [];
  const states = await tx.buildingState.findMany({
    where: { roundId, buildingId: { in: bosses.map((b) => b.buildingId) } },
    select: { buildingId: true, ownerTeamId: true, hp: true, maxHp: true },
  });
  return bosses.map((b) => {
    const s = states.find((x) => x.buildingId === b.buildingId);
    const hp = s?.hp ?? 0;
    const maxHp = s?.maxHp ?? b.maxHp;
    return {
      buildingId: b.buildingId,
      name: buildingById(b.buildingId)?.name ?? b.buildingId,
      ownerTeamId: s?.ownerTeamId ?? null,
      hp,
      maxHp,
      captured: !!s?.ownerTeamId && hp >= maxHp,
    };
  });
}

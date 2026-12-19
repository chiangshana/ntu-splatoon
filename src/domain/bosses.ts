/**
 * 本局大魔王：每一局挑幾棟有名的大建築，要塗比較多層（預設 15 層）才塗滿，塗滿那隊加很多分（預設 50 分）
 * 讓大家有一個一起搶的目標，配隊伍標記「一起打這裡」剛好
 *
 * 開新的一局的時候挑好，存在那一局（Round.bosses），之後改設定、改建築清冊都不會影響已經開始的局，
 * 以前的局重播、算分也都照當時的
 * 主持人結束一局的時候可以指定下一局是哪幾棟（POST /admin/round/end 帶 nextBosses），沒指定就隨機挑
 *
 * 誰能當：OSM 上有真正名字的、夠大的（config 的 minAreaSqm），工地、棚架、溫室、倉庫這種不算
 * 怎麼挑：隨機，但兩隻要隔夠遠（minGapMeters），大家才會分頭打；上一局的大魔王這局先不要再出來
 *
 * 一隻要幾層、加幾分、一局幾隻在 config.ts 的 canvas3d.bosses 改
 * 這裡只做計算、不碰資料庫，測試在 test/bosses.test.ts
 */
import { distanceMeters, type LatLng } from "./geo";

/** 存在那一局的樣子：哪一棟、要幾層、塗滿加幾分 */
export interface BossPick {
  buildingId: string;
  maxHp: number;
  bonusScore: number;
}

/** 挑的時候要看的建築資料（src/buildings.ts 的 Building 就有這些） */
export interface BossCandidate {
  id: string;
  name: string;
  hasRealName: boolean;
  area: number; // 平方公尺
  buildingType: string; // OSM 的 building 標籤
  center: LatLng;
}

/** 這些種類的建築不當大魔王（工地、屋頂棚架、溫室、倉庫、機房） */
export const NOT_BOSS_TYPES = new Set(["construction", "roof", "greenhouse", "warehouse", "service", "industrial"]);

/** 能當大魔王的建築 */
export function bossCandidates<T extends BossCandidate>(list: T[], minAreaSqm: number): T[] {
  return list.filter((b) => b.hasRealName && b.area >= minAreaSqm && !NOT_BOSS_TYPES.has(b.buildingType) && !b.name.includes("施工"));
}

/**
 * 隨機挑 count 棟。random 是 0～1 的亂數（測試的時候可以給固定的）
 * - 兩棟至少隔 minGapMeters；隔不開的話（候選太少）就放寬，數量優先
 * - exclude 裡的（上一局的）先不挑；不挑就不夠的話才拿來補
 * 回傳的順序就是挑到的順序
 */
export function pickBosses<T extends BossCandidate>(
  candidates: T[],
  opts: { count: number; minGapMeters: number; exclude?: Set<string>; random: () => number },
): T[] {
  const count = Math.max(0, Math.floor(opts.count));
  const shuffled = [...candidates];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(opts.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const fresh = shuffled.filter((b) => !opts.exclude?.has(b.id));
  const old = shuffled.filter((b) => opts.exclude?.has(b.id));
  const picked: T[] = [];
  const farEnough = (b: T) => picked.every((p) => distanceMeters(p.center, b.center) >= opts.minGapMeters);
  // 照順序放寬：沒出現過又夠遠的 → 沒出現過的 → 上一局的又夠遠的 → 上一局的
  for (const [pool, needGap] of [[fresh, true], [fresh, false], [old, true], [old, false]] as const) {
    for (const b of pool) {
      if (picked.length >= count) return picked;
      if (picked.includes(b) || (needGap && !farEnough(b))) continue;
      picked.push(b);
    }
  }
  return picked;
}

/** 資料庫裡存的那一欄讀回來（不是陣列、或格式不對的就跳過，不讓一筆壞資料弄壞整局） */
export function parseBosses(raw: unknown): BossPick[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x) => {
    if (!x || typeof x !== "object") return [];
    const { buildingId, maxHp, bonusScore } = x as Record<string, unknown>;
    if (typeof buildingId !== "string" || typeof maxHp !== "number" || typeof bonusScore !== "number") return [];
    return [{ buildingId, maxHp: Math.max(1, Math.floor(maxHp)), bonusScore }];
  });
}

/** 這棟是不是這局的大魔王，是的話回傳它的設定 */
export function bossOf(bosses: BossPick[], buildingId: string): BossPick | undefined {
  return bosses.find((b) => b.buildingId === buildingId);
}

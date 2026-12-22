/**
 * 技能表：六招的數值都在這裡改（射程、冷卻、花多少墨水、打到多大）
 *
 * 這六招跟前端那個 LinearAbiltyCastingThreeJS 的六個技能一一對應，
 * id 跟順序都跟它的 ELEMENTS 一樣，所以 id 跟順序不要亂改，不然前端會對錯招
 *
 * 前端瞄準完會丟出 cast(origin, direction, distance)，後端只收 direction（方向）跟 distance（多遠）
 * origin（從哪裡放）不用前端給，後端一律用玩家最後回報的位置
 *
 * 這裡的距離是校園裡真的公尺，比那個 repo 原本的數字大很多（它的射程只有 15～26）
 * 前端開機的時候要用 GET /abilities 拿到的數字，蓋掉它 settings.js 裡的 range、minRange、zoneRadius
 */
import { cellsAlongSegment, type CampusGrid, type LocalPoint } from "./geo";

export const ABILITY_IDS = ["ice", "thunder", "meteor", "beam", "snare", "glacier"] as const;
export type AbilityId = (typeof ABILITY_IDS)[number];

export interface AbilityDef {
  id: AbilityId;
  name: string;
  aim: "LINE" | "ZONE"; // 前端用箭頭（LINE）還是圓圈（ZONE）瞄準，就是那個 repo 的 CastShape
  range: number; // 最遠可以放多遠（公尺）
  minRange: number; // 比這個近就不能放
  cooldownSec: number; // 放完要等幾秒才能再放
  inkCost: number; // 放一次花多少墨水
  /** 打到的範圍。LINE 是從腳下拉到終點的一條線（halfWidth 是線的一半寬）；CIRCLE 是以終點為圓心的圓 */
  hit: { shape: "LINE"; halfWidth: number } | { shape: "CIRCLE"; radius: number };
  /** 打到之後做什麼：PAINT 是塗色（breakShield 是能不能無視護盾）；SHIELD 是幫自己隊的格子加護盾 */
  effect: { kind: "PAINT"; breakShield: boolean } | { kind: "SHIELD"; durationSec: number };
}

export const ABILITIES: Record<AbilityId, AbilityDef> = {
  // Q 鍵 Frost Lance：基本款，便宜、冷卻短
  ice: {
    id: "ice",
    name: "冰霜長槍",
    aim: "LINE",
    range: 120,
    minRange: 20,
    cooldownSec: 20,
    inkCost: 15,
    hit: { shape: "LINE", halfWidth: 8 },
    effect: { kind: "PAINT", breakShield: false },
  },
  // E 鍵 Storm Lance：很細但很遠，可以無視護盾直接塗
  thunder: {
    id: "thunder",
    name: "雷暴長槍",
    aim: "LINE",
    range: 160,
    minRange: 20,
    cooldownSec: 45,
    inkCost: 20,
    hit: { shape: "LINE", halfWidth: 0 },
    effect: { kind: "PAINT", breakShield: true },
  },
  // R 鍵 Cinder Fall：丟到遠處，只炸落點那一圈，腳下不會塗到
  meteor: {
    id: "meteor",
    name: "燼火隕落",
    aim: "LINE",
    range: 200,
    minRange: 40,
    cooldownSec: 60,
    inkCost: 25,
    hit: { shape: "CIRCLE", radius: 30 },
    effect: { kind: "PAINT", breakShield: false },
  },
  // F 鍵 Nova Beam：又粗又遠，最貴
  beam: {
    id: "beam",
    name: "新星光束",
    aim: "LINE",
    range: 200,
    minRange: 20,
    cooldownSec: 120,
    inkCost: 40,
    hit: { shape: "LINE", halfWidth: 20 },
    effect: { kind: "PAINT", breakShield: false },
  },
  // V 鍵 Voltaic Snare：圓圈瞄準，塗一大圈，可以直接放在自己腳下
  snare: {
    id: "snare",
    name: "電能陷阱",
    aim: "ZONE",
    range: 120,
    minRange: 0,
    cooldownSec: 90,
    inkCost: 30,
    hit: { shape: "CIRCLE", radius: 50 },
    effect: { kind: "PAINT", breakShield: false },
  },
  // X 鍵 Glacial Crown：圓圈瞄準，不塗色，是幫圈裡面自己隊的格子加護盾
  glacier: {
    id: "glacier",
    name: "冰川王冠",
    aim: "ZONE",
    range: 100,
    minRange: 0,
    cooldownSec: 180,
    inkCost: 30,
    hit: { shape: "CIRCLE", radius: 60 },
    effect: { kind: "SHIELD", durationSec: 300 },
  },
};

// 算出來的結果：可以放的話告訴你打到哪幾格；不行的話告訴你為什麼（方向是 0、或太近）
export type CastPlan =
  | { ok: true; direction: LocalPoint; distance: number; end: LocalPoint; cellIds: string[] }
  | { ok: false; reason: "BAD_DIRECTION" | "TOO_CLOSE" };

/**
 * 算出這次放下去會打到哪些格子，規則跟前端那個 repo 的 AimController 一樣：
 * 比 minRange 近就不給放，超過 range 就自動縮回 range
 */
export function planCast(
  def: AbilityDef,
  origin: LocalPoint,
  direction: LocalPoint,
  distance: number,
  g: CampusGrid,
): CastPlan {
  const length = Math.hypot(direction.x, direction.z);
  if (!Number.isFinite(length) || length < 1e-6) return { ok: false, reason: "BAD_DIRECTION" };
  if (distance < def.minRange) return { ok: false, reason: "TOO_CLOSE" };

  const d = Math.min(distance, def.range); // 超過射程就縮回來
  const dir = { x: direction.x / length, z: direction.z / length }; // 只留方向，長度變成 1
  const end = { x: origin.x + dir.x * d, z: origin.z + dir.z * d }; // 落點
  // 線形的技能算「從腳下到落點」這條線蓋到的格子，圓形的算「以落點為圓心」的圓
  const cells =
    def.hit.shape === "LINE"
      ? cellsAlongSegment(origin, end, def.hit.halfWidth, g)
      : cellsAlongSegment(end, end, def.hit.radius, g);
  return { ok: true, direction: dir, distance: d, end, cellIds: cells.map((c) => c.id) };
}

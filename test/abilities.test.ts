// 測技能：瞄準的規則（太近不給放、太遠縮回來），還有每一招會打到哪幾格
// 單元測試不用開資料庫，npm test 一秒內就跑完；每個 it("…") 就是一個檢查，名字就是它在檢查什麼
import { describe, expect, it } from "vitest";
import { ABILITIES, ABILITY_IDS, planCast, type AbilityDef } from "../src/domain/abilities";
import type { CampusGrid, LocalPoint } from "../src/domain/geo";

const g: CampusGrid = { originLat: 25.021, originLng: 121.53, cellSizeMeters: 40, rows: 10, cols: 10 };
const origin = { x: 100, z: 220 }; // r5c2 的中心
const east = { x: 1, z: 0 };

function mustPlan(def: AbilityDef, from: LocalPoint, direction: LocalPoint, distance: number) {
  const plan = planCast(def, from, direction, distance, g);
  if (!plan.ok) throw new Error(`應該要可以放，結果是 ${plan.reason}`);
  return plan;
}

describe("技能表", () => {
  it("id 跟順序都跟 LinearAbiltyCastingThreeJS 的 ELEMENTS 一樣", () => {
    expect(ABILITY_IDS).toEqual(["ice", "thunder", "meteor", "beam", "snare", "glacier"]);
    for (const id of ABILITY_IDS) expect(ABILITIES[id].id).toBe(id);
  });
});

describe("planCast", () => {
  it("方向是 0 的話拒絕", () => {
    expect(planCast(ABILITIES.ice, origin, { x: 0, z: 0 }, 50, g)).toEqual({ ok: false, reason: "BAD_DIRECTION" });
  });

  it("比 minRange 近就拒絕", () => {
    expect(planCast(ABILITIES.ice, origin, east, ABILITIES.ice.minRange - 1, g)).toEqual({
      ok: false,
      reason: "TOO_CLOSE",
    });
  });

  it("圈圈技能可以放在自己腳下", () => {
    expect(mustPlan(ABILITIES.snare, origin, east, 0).cellIds).toContain("r5c2");
  });

  it("超過 range 就縮回 range，方向會變成長度 1", () => {
    const plan = mustPlan(ABILITIES.ice, origin, { x: 3, z: 4 }, 9999);
    expect(plan.distance).toBe(ABILITIES.ice.range);
    expect(plan.direction.x).toBeCloseTo(0.6);
    expect(plan.direction.z).toBeCloseTo(0.8);
  });

  it("冰霜長槍往東放 120 公尺，塗到同一列的 4 格", () => {
    expect(mustPlan(ABILITIES.ice, origin, east, 120).cellIds.sort()).toEqual(["r5c2", "r5c3", "r5c4", "r5c5"]);
  });

  it("新星光束比較粗，會塗到旁邊那一列", () => {
    const nearTopEdge = { x: 100, z: 210 }; // 在 r5c2 裡，離北邊那列只有 10 公尺
    const cells = mustPlan(ABILITIES.beam, nearTopEdge, east, 120).cellIds;
    expect(cells).toContain("r4c3");
    expect(cells).not.toContain("r6c3");
  });

  it("燼火隕落只炸終點那一圈，不會塗到腳下", () => {
    const cells = mustPlan(ABILITIES.meteor, origin, east, 120).cellIds;
    expect(cells).toContain("r5c5");
    expect(cells).not.toContain("r5c2");
  });
});

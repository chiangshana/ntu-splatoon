// 測道具：什麼時候可以用、用下去會做什麼
import { describe, expect, it } from "vitest";
import { planItemUse, type ItemUseContext } from "../src/domain/items";

const now = new Date("2026-11-06T12:00:00Z");
const base: ItemUseContext = { teamId: "red", ink: 50, maxInk: 100, now, target: null };
const shield = { kind: "SHIELD", durationSec: 600 } as const;
const target = (ownerTeamId: string | null) => ({ id: "r1c1", ownerTeamId, claimedAt: null, shieldUntil: null });

describe("planItemUse", () => {
  it("護盾要指定格子", () => {
    expect(planItemUse(shield, base)).toEqual({ ok: false, reason: "NEED_TARGET" });
  });

  it("護盾只能用在自己隊的格子", () => {
    expect(planItemUse(shield, { ...base, target: target("blue") })).toEqual({ ok: false, reason: "NOT_OUR_CELL" });
  });

  it("護盾加在自己隊的格子，持續 durationSec 秒", () => {
    expect(planItemUse(shield, { ...base, target: target("red") })).toEqual({
      ok: true,
      action: { kind: "SHIELD_CELL", cellId: "r1c1", until: new Date(now.getTime() + 600_000) },
    });
  });

  it("墨水罐不會補超過上限", () => {
    expect(planItemUse({ kind: "INK_REFILL", amount: 50 }, { ...base, ink: 80 })).toEqual({
      ok: true,
      action: { kind: "ADD_INK", amount: 20 },
    });
  });

  it("墨水滿了不能用墨水罐", () => {
    expect(planItemUse({ kind: "INK_REFILL", amount: 50 }, { ...base, ink: 100 })).toEqual({
      ok: false,
      reason: "INK_FULL",
    });
  });
});

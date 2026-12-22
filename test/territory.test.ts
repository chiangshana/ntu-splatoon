// 測佔領規則：一格什麼時候能塗、什麼時候能加護盾
import { describe, expect, it } from "vitest";
import { canShield, claimBlock, type CellState } from "../src/domain/territory";

const now = new Date("2026-11-06T12:00:00Z");
const secondsFromNow = (s: number) => new Date(now.getTime() + s * 1000);
const rules = { cooldownSec: 60 };
const cell = (patch: Partial<CellState> = {}): CellState => ({
  ownerTeamId: null,
  claimedAt: null,
  shieldUntil: null,
  ...patch,
});

describe("claimBlock", () => {
  it("沒人的格子可以塗", () => {
    expect(claimBlock(cell(), "red", now, rules)).toBeNull();
  });

  it("自己隊的格子不用再塗", () => {
    expect(claimBlock(cell({ ownerTeamId: "red" }), "red", now, rules)).toBe("ALREADY_OURS");
  });

  it("剛被塗過的格子要等冷卻", () => {
    expect(claimBlock(cell({ ownerTeamId: "blue", claimedAt: secondsFromNow(-10) }), "red", now, rules)).toBe("COOLDOWN");
    expect(claimBlock(cell({ ownerTeamId: "blue", claimedAt: secondsFromNow(-61) }), "red", now, rules)).toBeNull();
  });

  it("有護盾塗不掉，但破盾的技能可以", () => {
    const shielded = cell({ ownerTeamId: "blue", claimedAt: secondsFromNow(-600), shieldUntil: secondsFromNow(100) });
    expect(claimBlock(shielded, "red", now, rules)).toBe("SHIELDED");
    expect(claimBlock(shielded, "red", now, { ...rules, breakShield: true })).toBeNull();
  });

  it("護盾過期就沒用了", () => {
    const expired = cell({ ownerTeamId: "blue", claimedAt: secondsFromNow(-600), shieldUntil: secondsFromNow(-1) });
    expect(claimBlock(expired, "red", now, rules)).toBeNull();
  });
});

describe("canShield", () => {
  it("只能加在自己隊的格子", () => {
    expect(canShield(cell({ ownerTeamId: "red" }), "red", secondsFromNow(300))).toBe(true);
    expect(canShield(cell({ ownerTeamId: "blue" }), "red", secondsFromNow(300))).toBe(false);
    expect(canShield(cell(), "red", secondsFromNow(300))).toBe(false);
  });

  it("不會把比較久的護盾蓋短", () => {
    const longShield = cell({ ownerTeamId: "red", shieldUntil: secondsFromNow(900) });
    expect(canShield(longShield, "red", secondsFromNow(300))).toBe(false);
    expect(canShield(longShield, "red", secondsFromNow(1200))).toBe(true);
  });
});

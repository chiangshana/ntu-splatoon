// 測成就：什麼時候算達成、門檻跟說明文字有沒有對上
import { describe, expect, it } from "vitest";
import { ACHIEVEMENTS, GOALS, achievementById, earnedByPainting, type CareerStats } from "../src/domain/achievements";

const zero: CareerStats = { splatters: 0, trails: 0, captures: 0, clears: 0, buildings: 0 };
const single = { mode: "SINGLE" as const, buildingsHit: 0 };

describe("成就清單", () => {
  it("id 不重複，每個都有 emoji、名字、說明", () => {
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
    for (const a of ACHIEVEMENTS) expect(a.emoji && a.name && a.description).toBeTruthy();
  });

  it("說明裡的數字跟門檻一樣（改 GOALS 說明會跟著變）", () => {
    expect(achievementById("hundred")?.description).toContain(String(GOALS.hundred));
    expect(achievementById("explorer")?.description).toContain(String(GOALS.explorer));
    expect(achievementById("nope")).toBeUndefined();
  });
});

describe("噴漆的成就", () => {
  it("什麼都還沒做就什麼都沒有", () => {
    expect(earnedByPainting(zero, single)).toEqual([]);
  });

  it("噴了第一發就有「第一發」", () => {
    expect(earnedByPainting({ ...zero, splatters: 1 }, single)).toEqual(["first_shot"]);
  });

  it("累計的門檻：差一點不算，剛好到就算", () => {
    expect(earnedByPainting({ ...zero, splatters: GOALS.hundred - 1 }, single)).not.toContain("hundred");
    expect(earnedByPainting({ ...zero, splatters: GOALS.hundred }, single)).toContain("hundred");
    expect(earnedByPainting({ ...zero, trails: GOALS.walker }, single)).toContain("walker");
    expect(earnedByPainting({ ...zero, buildings: GOALS.explorer }, single)).toContain("explorer");
    expect(earnedByPainting({ ...zero, captures: GOALS.landlord - 1 }, single)).toEqual(["first_capture"]);
    expect(earnedByPainting({ ...zero, captures: GOALS.landlord }, single)).toEqual(["first_capture", "landlord"]);
    expect(earnedByPainting({ ...zero, clears: 1 }, single)).toEqual(["cleaner"]);
  });

  it("「一石三鳥」只算超大水彈，而且是這一發打到幾棟", () => {
    expect(earnedByPainting(zero, { mode: "BOMB", buildingsHit: GOALS.bomber })).toEqual(["bomber"]);
    expect(earnedByPainting(zero, { mode: "BOMB", buildingsHit: GOALS.bomber - 1 })).toEqual([]);
    expect(earnedByPainting(zero, { mode: "SINGLE", buildingsHit: 5 })).toEqual([]);
    // 親手把大魔王塗滿
    expect(earnedByPainting(zero, { mode: "SINGLE", buildingsHit: 1, bossCaptured: true })).toEqual(["boss_slayer"]);
    expect(earnedByPainting(zero, { mode: "SINGLE", buildingsHit: 1, bossCaptured: false })).toEqual([]);
  });
});

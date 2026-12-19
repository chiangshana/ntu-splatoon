// 測本局任務：每局抽哪幾個、進度、什麼時候算完成
import { describe, expect, it } from "vitest";
import { MISSIONS, missionProgress, missionsForRound, newlyCompleted, type RoundStats } from "../src/domain/missions";

const none: RoundStats = { splatters: 0, bombs: 0, trails: 0, buildings: 0, captures: 0, washes: 0 };
const ids = (list: { id: string }[]) => list.map((m) => m.id);

describe("每局抽任務", () => {
  it("同一局不管問幾次都一樣", () => {
    expect(ids(missionsForRound(7, { count: 3, walking: true }))).toEqual(ids(missionsForRound(7, { count: 3, walking: true })));
  });

  it("抽 3 個、不會重複", () => {
    for (let round = 1; round <= 50; round++) {
      const list = missionsForRound(round, { count: 3, walking: true });
      expect(list).toHaveLength(3);
      expect(new Set(ids(list)).size).toBe(3);
    }
  });

  it("不同局會換任務，而且每個任務都抽得到", () => {
    const seen = new Set<string>();
    const sets = new Set<string>();
    for (let round = 1; round <= 50; round++) {
      const list = ids(missionsForRound(round, { count: 3, walking: true }));
      list.forEach((id) => seen.add(id));
      sets.add([...list].sort().join());
    }
    expect(seen.size).toBe(MISSIONS.length);
    expect(sets.size).toBeGreaterThan(5);
  });

  it("在教室裡玩（不會走路）不會抽到要走路的任務", () => {
    for (let round = 1; round <= 50; round++) {
      expect(missionsForRound(round, { count: 3, walking: false }).every((m) => m.stat !== "trails")).toBe(true);
    }
  });

  it("要抽的比清單還多，就全部給", () => {
    expect(missionsForRound(1, { count: 99, walking: true })).toHaveLength(MISSIONS.length);
    expect(missionsForRound(1, { count: 0, walking: true })).toEqual([]);
  });
});

describe("任務進度", () => {
  const bombs = MISSIONS.find((m) => m.stat === "bombs")!;

  it("進度最多到 target", () => {
    expect(missionProgress(bombs, { ...none, bombs: 1 })).toBe(1);
    expect(missionProgress(bombs, { ...none, bombs: 99 })).toBe(bombs.target);
  });

  it("到了才算完成；之前完成過的不會再算一次", () => {
    expect(newlyCompleted([bombs], { ...none, bombs: bombs.target - 1 }, new Set())).toEqual([]);
    expect(newlyCompleted([bombs], { ...none, bombs: bombs.target }, new Set())).toEqual([bombs]);
    expect(newlyCompleted([bombs], { ...none, bombs: bombs.target }, new Set([bombs.id]))).toEqual([]);
  });
});

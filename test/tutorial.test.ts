// 測新手教學的規則：教哪幾步、什麼時候算做到、什麼時候畢業
import { describe, expect, it } from "vitest";
import { ACHIEVEMENTS } from "../src/domain/achievements";
import { allDone, stepsDone, TUTORIAL_STEPS, tutorialSteps } from "../src/domain/tutorial";

const ids = (list: readonly { id: string }[]) => list.map((s) => s.id);
const none = { buildings: 0, bombs: 0, trails: 0 };

describe("教哪幾步", () => {
  it("每一步都有 id、emoji、標題、說明，id 不重複", () => {
    expect(new Set(ids(TUTORIAL_STEPS)).size).toBe(TUTORIAL_STEPS.length);
    for (const s of TUTORIAL_STEPS) {
      expect(s.emoji).not.toBe("");
      expect(s.title).not.toBe("");
      expect(s.text).not.toBe("");
    }
  });

  it("在教室裡點地圖玩：不教「邊走邊噴」，第一步是噴第一發", () => {
    const steps = ids(tutorialSteps(false));
    expect(steps).not.toContain("trail");
    expect(steps[0]).toBe("shoot");
    expect(steps).toContain("ping");
  });

  it("拿手機走路玩：每一步都教", () => {
    expect(ids(tutorialSteps(true))).toEqual(ids(TUTORIAL_STEPS));
  });

  it("做完會解鎖的「新手畢業」在成就清單裡", () => {
    expect(ACHIEVEMENTS.some((a) => a.id === "graduate")).toBe(true);
  });
});

describe("什麼時候算做到", () => {
  it("什麼都還沒噴：都沒做到", () => {
    expect(stepsDone(none)).toEqual([]);
  });

  it("打中 1 棟：第一發；打中 2 棟不同的：換一棟", () => {
    expect(stepsDone({ ...none, buildings: 1 })).toEqual(["shoot"]);
    expect(stepsDone({ ...none, buildings: 2 })).toEqual(["shoot", "switch"]);
  });

  it("丟過水彈、留過軌跡", () => {
    expect(stepsDone({ ...none, bombs: 1 })).toEqual(["bomb"]);
    expect(stepsDone({ ...none, trails: 3 })).toEqual(["trail"]);
  });

  it("標記不是看噴漆的紀錄（標的時候直接算）", () => {
    expect(stepsDone({ buildings: 99, bombs: 99, trails: 99 })).not.toContain("ping");
  });
});

describe("畢業", () => {
  const classroom = ids(tutorialSteps(false));

  it("每一步都做到才算", () => {
    expect(allDone(new Set(classroom), false)).toBe(true);
    expect(allDone(new Set(classroom.slice(1)), false)).toBe(false);
  });

  it("在教室裡玩不用走路那一步；拿手機走路玩的話要", () => {
    expect(allDone(new Set(classroom), true)).toBe(false);
    expect(allDone(new Set([...classroom, "trail"]), true)).toBe(true);
  });
});

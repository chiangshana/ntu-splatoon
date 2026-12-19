// 測 3D 畫布的規則（規格書 v1.1 第 2 節）：5 發塗滿、不能連打、保護期、洗漆、分數、走路回墨水
import { describe, expect, it } from "vitest";
import {
  blankBuilding,
  blockMessage,
  paintBuilding,
  rankCanvasTeams,
  scoreTeams,
  walkInk,
  type BuildingPaint,
  type PaintOutcome,
} from "../src/domain/paint";

const rules = { buildingCooldownSec: 10, forbidConsecutiveBuildingHit: true };
const at = (sec: number) => new Date(Date.UTC(2026, 11, 1, 12, 0, sec));
const pinkA = { playerId: "a", teamId: "pink" };
const pinkB = { playerId: "b", teamId: "pink" };
const cyanC = { playerId: "c", teamId: "cyan" };
const cyanD = { playerId: "d", teamId: "cyan" };

// 一路打下去，每一發都要成功，回傳最後的樣子
function shoot(b: BuildingPaint, shots: { playerId: string; teamId: string }[], startSec = 0): BuildingPaint {
  return shots.reduce((cur, s, i) => {
    const r = paintBuilding(cur, s, at(startSec + i), rules);
    if (!r.ok) throw new Error(`第 ${i + 1} 發被擋：${r.reason}`);
    return r.next;
  }, b);
}
const blocked = (r: PaintOutcome) => (r.ok ? null : r.reason);

describe("建築 5 發從 1 樓塗滿", () => {
  it("白的建築打一發，變成自己隊的 1 樓", () => {
    const r = paintBuilding(blankBuilding(5), pinkA, at(0), rules);
    expect(r.ok && r.next).toMatchObject({ ownerTeamId: "pink", hp: 1, lastPaintedById: "a" });
  });

  it("兩個同隊的人輪流打，第 5 發塗滿、開始保護期", () => {
    const b = shoot(blankBuilding(5), [pinkA, pinkB, pinkA, pinkB]);
    expect(b.hp).toBe(4);
    const r = paintBuilding(b, pinkA, at(4), rules);
    expect(r.ok && r.captured).toBe(true);
    expect(r.ok && r.next).toMatchObject({ hp: 5, capturedAt: at(4) });
  });

  it("同一個人連打第 2 發會被擋（CONSECUTIVE_HIT），建築不動", () => {
    const b = shoot(blankBuilding(5), [pinkA]);
    expect(blocked(paintBuilding(b, pinkA, at(1), rules))).toBe("CONSECUTIVE_HIT");
  });

  it("規則關掉的話，一個人也可以連打（自己測 5 層動畫用）", () => {
    const solo = { ...rules, forbidConsecutiveBuildingHit: false };
    let b = blankBuilding(5);
    for (let i = 0; i < 5; i++) {
      const r = paintBuilding(b, pinkA, at(i), solo);
      if (!r.ok) throw new Error(r.reason);
      b = r.next;
    }
    expect(b.hp).toBe(5);
  });

  it("自己隊已經塗滿了再打會說 ALREADY_FULL", () => {
    const full = shoot(blankBuilding(5), [pinkA, pinkB, pinkA, pinkB, pinkA]);
    expect(blocked(paintBuilding(full, pinkB, at(20), rules))).toBe("ALREADY_FULL");
  });

  it("有護盾的時候打不動（SHIELDED），護盾過了就可以", () => {
    const b = { ...blankBuilding(5), shieldUntil: at(30) };
    expect(blocked(paintBuilding(b, pinkA, at(10), rules))).toBe("SHIELDED");
    expect(paintBuilding(b, pinkA, at(31), rules).ok).toBe(true);
  });

  it("JSON 裡改成 maxHp 10 的大魔王，要 10 發才塗滿", () => {
    const b = shoot(blankBuilding(10), [pinkA, pinkB, pinkA, pinkB, pinkA, pinkB, pinkA, pinkB, pinkA]);
    expect(b.hp).toBe(9);
    const r = paintBuilding(b, pinkB, at(9), rules);
    expect(r.ok && r.captured).toBe(true);
  });
});

describe("別隊來洗漆", () => {
  const full = shoot(blankBuilding(5), [pinkA, pinkB, pinkA, pinkB, pinkA]); // 第 4 秒塗滿

  it("剛塗滿的 10 秒內洗不動（BUILDING_COOLDOWN）", () => {
    expect(blocked(paintBuilding(full, cyanC, at(13), rules))).toBe("BUILDING_COOLDOWN");
  });

  it("保護期過了，每發洗掉一層", () => {
    const r = paintBuilding(full, cyanC, at(14), rules);
    expect(r.ok && r.next).toMatchObject({ ownerTeamId: "pink", hp: 4, lastPaintedById: "c", capturedAt: null });
  });

  it("每一下會說是塗（PAINT）還是洗（WASH），戰報紀錄、成就、任務要用", () => {
    expect(paintBuilding(blankBuilding(5), pinkA, at(0), rules)).toMatchObject({ ok: true, effect: "PAINT" });
    expect(paintBuilding(shoot(blankBuilding(5), [pinkA]), pinkB, at(1), rules)).toMatchObject({ ok: true, effect: "PAINT" });
    expect(paintBuilding(full, cyanC, at(14), rules)).toMatchObject({ ok: true, effect: "WASH" });
  });

  it("沒塗滿的建築沒有保護期，馬上可以洗", () => {
    const half = shoot(blankBuilding(5), [pinkA, pinkB]);
    const r = paintBuilding(half, cyanC, at(2), rules);
    expect(r.ok && r.next.hp).toBe(1);
  });

  it("洗到 0 就變回白的，下一發是新隊伍的 1 樓", () => {
    const one = shoot(blankBuilding(5), [pinkA]);
    const washed = paintBuilding(one, cyanC, at(1), rules);
    expect(washed.ok && washed.next).toMatchObject({ ownerTeamId: null, hp: 0 });
    // 洗白的人不能馬上自己再打（還是連打），換隊友就可以從 1 樓開始
    expect(blocked(paintBuilding(washed.ok ? washed.next : one, cyanC, at(2), rules))).toBe("CONSECUTIVE_HIT");
    const r = paintBuilding(washed.ok ? washed.next : one, cyanD, at(2), rules);
    expect(r.ok && r.next).toMatchObject({ ownerTeamId: "cyan", hp: 1 });
  });
});

describe("被擋下來的提示", () => {
  it("每種原因都有中文提示，會帶建築名字", () => {
    for (const reason of ["SHIELDED", "CONSECUTIVE_HIT", "ALREADY_FULL", "BUILDING_COOLDOWN"] as const) {
      expect(blockMessage(reason, "總圖書館")).toContain("總圖書館");
    }
  });
});

describe("分數", () => {
  const teams = [
    { id: "pink", name: "螢光粉", color: "#ff2a85" },
    { id: "cyan", name: "螢光青", color: "#00d4ff" },
  ];
  const points = { SINGLE: 1, BOMB: 3, TRAIL: 1 };

  it("水花分數＋塗滿的建築各加 bonusScore", () => {
    const score = scoreTeams(
      teams,
      [
        { teamId: "pink", mode: "SINGLE", count: 10 },
        { teamId: "pink", mode: "BOMB", count: 2 },
        { teamId: "cyan", mode: "TRAIL", count: 4 },
      ],
      [{ ownerTeamId: "pink", bonusScore: 5 }, { ownerTeamId: "pink", bonusScore: 5 }, { ownerTeamId: "cyan", bonusScore: 10 }],
      points,
    );
    expect(score[0]).toMatchObject({ id: "pink", splatters: 12, capturedBuildings: 2, points: 10 + 6 + 10 });
    expect(score[1]).toMatchObject({ id: "cyan", splatters: 4, capturedBuildings: 1, points: 4 + 10 });
  });

  it("分數最高的贏，同分或大家都 0 分算平手", () => {
    const base = { name: "", color: "", capturedBuildings: 0, splatters: 0 };
    expect(rankCanvasTeams([{ ...base, id: "pink", points: 3 }, { ...base, id: "cyan", points: 8 }]).winnerTeamId).toBe("cyan");
    expect(rankCanvasTeams([{ ...base, id: "pink", points: 8 }, { ...base, id: "cyan", points: 8 }]).winnerTeamId).toBeNull();
    expect(rankCanvasTeams([{ ...base, id: "pink", points: 0 }, { ...base, id: "cyan", points: 0 }]).winnerTeamId).toBeNull();
  });
});

describe("走路回墨水", () => {
  it("每走滿 10 公尺回 5，沒滿的部分留到下次", () => {
    expect(walkInk(0, 25, 5)).toEqual({ gained: 10, carryMeters: 5 });
    expect(walkInk(5, 7, 5)).toEqual({ gained: 5, carryMeters: 2 });
    expect(walkInk(2, 3, 5)).toEqual({ gained: 0, carryMeters: 5 });
  });
});

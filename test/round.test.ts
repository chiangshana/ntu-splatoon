// 測一局一局：幾點結束、誰贏
import { describe, expect, it } from "vitest";
import { decideRoundWinner, decideWinner, roundEndsAt, type TeamCells } from "../src/domain/round";

const team = (id: string, cells: number): TeamCells => ({ id, name: id, color: "#000", cells });
const start = new Date("2026-11-08T12:00:00Z");

describe("roundEndsAt", () => {
  it("15 分鐘一局，就是開始之後 15 分鐘結束", () => {
    expect(roundEndsAt(start, 15)).toEqual(new Date("2026-11-08T12:15:00Z"));
  });

  it("填 0 就是不限時間", () => {
    expect(roundEndsAt(start, 0)).toBeNull();
  });
});

describe("decideWinner", () => {
  it("格子多的贏，而且會照格子數排好", () => {
    const r = decideWinner([team("red", 10), team("blue", 30)]);
    expect(r.winnerTeamId).toBe("blue");
    expect(r.teams.map((t) => t.id)).toEqual(["blue", "red"]);
  });

  it("一樣多就是平手", () => {
    expect(decideWinner([team("red", 20), team("blue", 20)]).winnerTeamId).toBeNull();
  });

  it("大家都 0 格不算誰贏", () => {
    expect(decideWinner([team("red", 0), team("blue", 0)]).winnerTeamId).toBeNull();
  });

  it("三隊的時候只看第一名跟第二名", () => {
    expect(decideWinner([team("red", 5), team("blue", 9), team("green", 9)]).winnerTeamId).toBeNull();
    expect(decideWinner([team("red", 5), team("blue", 9), team("green", 3)]).winnerTeamId).toBe("blue");
  });
});

describe("decideRoundWinner（3D 畫布加進來之後）", () => {
  const t = (id: string, cells: number, points: number) => ({ id, name: id, color: "#000", cells, capturedBuildings: 0, splatters: points, points });

  it("有人在 3D 畫布得分，就比總分，不看格子", () => {
    const r = decideRoundWinner([t("pink", 30, 5), t("cyan", 2, 12)]);
    expect(r).toMatchObject({ winnerTeamId: "cyan", decidedBy: "points" });
    expect(r.teams[0].id).toBe("cyan");
  });

  it("3D 分數同分算平手", () => {
    expect(decideRoundWinner([t("pink", 30, 8), t("cyan", 2, 8)]).winnerTeamId).toBeNull();
  });

  it("大家都沒玩 3D（都是 0 分），照以前比格子", () => {
    expect(decideRoundWinner([t("pink", 30, 0), t("cyan", 2, 0)])).toMatchObject({ winnerTeamId: "pink", decidedBy: "cells" });
  });
});

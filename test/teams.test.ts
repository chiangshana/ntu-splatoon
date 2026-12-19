// 測隨機分派隊伍：挑人最少的那隊，一樣少才隨便抽
import { describe, expect, it } from "vitest";
import { pickBalancedTeam } from "../src/domain/teams";

describe("pickBalancedTeam", () => {
  it("挑人最少的那隊", () => {
    expect(pickBalancedTeam([{ id: "pink", players: 5 }, { id: "cyan", players: 3 }, { id: "lime", players: 4 }])).toBe("cyan");
  });

  it("一樣少的話從那幾隊裡面抽，看亂數決定", () => {
    const teams = [{ id: "pink", players: 2 }, { id: "cyan", players: 2 }, { id: "lime", players: 9 }];
    expect(pickBalancedTeam(teams, () => 0)).toBe("pink");
    expect(pickBalancedTeam(teams, () => 0.99)).toBe("cyan");
  });

  it("亂數剛好是 1 也不會超出範圍", () => {
    expect(pickBalancedTeam([{ id: "pink", players: 0 }, { id: "cyan", players: 0 }], () => 1)).toBe("cyan");
  });

  it("沒有隊伍的話直接報錯", () => {
    expect(() => pickBalancedTeam([])).toThrow();
  });
});

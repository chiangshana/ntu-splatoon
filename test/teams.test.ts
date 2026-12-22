// 測隨機分派隊伍：挑人最少的那隊，一樣少才隨便抽
import { describe, expect, it } from "vitest";
import { pickBalancedTeam } from "../src/domain/teams";

describe("pickBalancedTeam", () => {
  it("挑人最少的那隊", () => {
    expect(pickBalancedTeam([{ id: "red", players: 5 }, { id: "blue", players: 3 }])).toBe("blue");
  });

  it("一樣少的話從那幾隊裡面抽，看亂數決定", () => {
    const teams = [{ id: "red", players: 2 }, { id: "blue", players: 2 }, { id: "green", players: 9 }];
    expect(pickBalancedTeam(teams, () => 0)).toBe("red");
    expect(pickBalancedTeam(teams, () => 0.99)).toBe("blue");
  });

  it("亂數剛好是 1 也不會超出範圍", () => {
    expect(pickBalancedTeam([{ id: "red", players: 0 }, { id: "blue", players: 0 }], () => 1)).toBe("blue");
  });

  it("沒有隊伍的話直接報錯", () => {
    expect(() => pickBalancedTeam([])).toThrow();
  });
});

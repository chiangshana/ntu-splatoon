// 測墨水自己回復的算法
import { describe, expect, it } from "vitest";
import { regenInk } from "../src/domain/ink";

const rule = { max: 100, amount: 1, everySec: 10 };
const t0 = new Date("2026-11-06T12:00:00Z");
const after = (sec: number) => new Date(t0.getTime() + sec * 1000);

describe("regenInk", () => {
  it("還不到 10 秒就不會回", () => {
    expect(regenInk(50, t0, after(9), rule)).toEqual({ ink: 50, since: t0 });
  });

  it("25 秒回 2，剩下的 5 秒留著下次算", () => {
    expect(regenInk(50, t0, after(25), rule)).toEqual({ ink: 52, since: after(20) });
  });

  it("最多回到滿，滿了就從現在重新算", () => {
    expect(regenInk(95, t0, after(600), rule)).toEqual({ ink: 100, since: after(600) });
  });

  it("本來就滿的話不會多，since 一直跟著現在", () => {
    expect(regenInk(100, t0, after(30), rule)).toEqual({ ink: 100, since: after(30) });
  });

  it("amount 設成 0 就是關掉回復", () => {
    expect(regenInk(50, t0, after(600), { ...rule, amount: 0 }).ink).toBe(50);
  });
});

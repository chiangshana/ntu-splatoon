// 測縮時回放：怎麼壓小、太多的時候怎麼挑、建築最後的顏色對不對
import { describe, expect, it } from "vitest";
import { packReplay, sampleEvenly, thinHits, type ReplayHitIn } from "../src/domain/replay";

const start = new Date(Date.UTC(2026, 11, 18, 12, 0, 0));
const at = (sec: number) => new Date(start.getTime() + sec * 1000);

describe("平均挑", () => {
  it("沒超過就全部給", () => {
    expect(sampleEvenly([1, 2, 3], 5)).toEqual([1, 2, 3]);
  });

  it("超過了就平均挑，第一個跟最後一個一定在", () => {
    const list = Array.from({ length: 100 }, (_, i) => i);
    const got = sampleEvenly(list, 10);
    expect(got).toHaveLength(10);
    expect(got[0]).toBe(0);
    expect(got[9]).toBe(99);
    expect([...got].sort((a, b) => a - b)).toEqual(got);
    expect(sampleEvenly(list, 1)).toEqual([99]);
    expect(sampleEvenly(list, 0)).toEqual([]);
  });
});

describe("建築紀錄太多的時候", () => {
  it("每棟的最後一下一定留著，順序不變", () => {
    const hits = Array.from({ length: 50 }, (_, i) => ({ buildingId: i % 5 === 0 ? "b" : "a", n: i }));
    const got = thinHits(hits, 6);
    expect(got.length).toBeLessThanOrEqual(6);
    expect(got.some((h) => h.n === 49)).toBe(true); // a 的最後一下
    expect(got.some((h) => h.n === 45)).toBe(true); // b 的最後一下
    expect(got.map((h) => h.n)).toEqual([...got.map((h) => h.n)].sort((x, y) => x - y));
  });
});

describe("壓成回放的格式", () => {
  const hit = (sec: number, buildingId: string, ownerTeamId: string | null, hp: number, captured = false): ReplayHitIn => ({
    createdAt: at(sec),
    buildingId,
    ownerTeamId,
    hp,
    maxHp: 5,
    captured,
  });

  it("時間從這局開始算，隊伍、建築、噴法都變成編號", () => {
    const r = packReplay({
      startedAt: start,
      endedAt: at(60),
      teamOrder: ["pink", "cyan"],
      splatters: [
        { createdAt: at(1), lat: 25.0171234567, lng: 121.5398765432, teamId: "cyan", mode: "BOMB" },
        { createdAt: at(2), lat: 25.017, lng: 121.54, teamId: "red", mode: "TRAIL" }, // 以前的隊伍，不在 teamOrder 裡
      ],
      hits: [hit(1, "way_1", "cyan", 1), hit(30, "way_2", null, 0)],
      maxEvents: 100,
    });
    expect(r.durationMs).toBe(60_000);
    expect(r.teams).toEqual(["pink", "cyan", "red"]);
    expect(r.splatters).toEqual([
      [1000, 25.017123, 121.539877, 1, 1],
      [2000, 25.017, 121.54, 2, 2],
    ]);
    expect(r.buildings).toEqual(["way_1", "way_2"]);
    expect(r.hits).toEqual([
      [1000, 0, 1, 1, 5, 0],
      [30_000, 1, -1, 0, 5, 0],
    ]);
    expect(r.thinned).toBe(false);
  });

  it("建築紀錄的時間不會往回跳（照寫進去的順序播，最後的顏色才對）", () => {
    // 第 2 筆先拿到時間、比較晚才寫進去：時間比第 1 筆早，但要排在後面播
    const r = packReplay({
      startedAt: start,
      endedAt: at(60),
      teamOrder: ["pink"],
      splatters: [],
      hits: [hit(10, "way_1", "pink", 3), hit(9, "way_1", "pink", 4)],
      maxEvents: 100,
    });
    expect(r.hits.map((h) => h[0])).toEqual([10_000, 10_000]);
    expect(r.hits.at(-1)?.[3]).toBe(4);
  });

  it("時間超出這局的範圍就夾在頭尾", () => {
    const r = packReplay({
      startedAt: start,
      endedAt: at(10),
      teamOrder: ["pink"],
      splatters: [{ createdAt: at(-5), lat: 25, lng: 121, teamId: "pink", mode: "SINGLE" }],
      hits: [hit(99, "way_1", "pink", 1)],
      maxEvents: 100,
    });
    expect(r.splatters[0][0]).toBe(0);
    expect(r.hits[0][0]).toBe(10_000);
  });

  it("太多的時候會挑，而且會說有挑過", () => {
    const splatters = Array.from({ length: 30 }, (_, i) => ({ createdAt: at(i), lat: 25, lng: 121, teamId: "pink", mode: "SINGLE" as const }));
    const r = packReplay({ startedAt: start, endedAt: at(60), teamOrder: ["pink"], splatters, hits: [], maxEvents: 10 });
    expect(r.splatters).toHaveLength(10);
    expect(r.thinned).toBe(true);
  });
});

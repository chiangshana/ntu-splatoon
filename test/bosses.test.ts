// 測本局大魔王：誰能當、怎麼挑（隔夠遠、上一局的先不要）、存起來的資料讀回來
import { describe, expect, it } from "vitest";
import { buildings } from "../src/buildings";
import { config } from "../src/config";
import { bossCandidates, bossOf, parseBosses, pickBosses, type BossCandidate } from "../src/domain/bosses";
import { distanceMeters } from "../src/domain/geo";
import { bossChoices } from "../src/services/boss.service";

// 固定的「亂數」：每次吐一樣的順序，測試才會每次都一樣
function fakeRandom(seed: number) {
  let x = seed;
  return () => {
    x = (x * 9301 + 49297) % 233280;
    return x / 233280;
  };
}

// 排成一條線的假建築，每棟隔 100 公尺（緯度 0.0009 度大概是 100 公尺）
const line: BossCandidate[] = Array.from({ length: 10 }, (_, i) => ({
  id: `b${i}`,
  name: `館 ${i}`,
  hasRealName: true,
  area: 3000,
  buildingType: "university",
  center: { lat: 25.01 + i * 0.0009, lng: 121.54 },
}));
const ids = (list: { id: string }[]) => list.map((b) => b.id);

describe("誰能當大魔王", () => {
  it("要有真的名字、夠大，工地、棚架、溫室不算", () => {
    const list: BossCandidate[] = [
      { ...line[0], id: "ok" },
      { ...line[0], id: "noname", hasRealName: false },
      { ...line[0], id: "small", area: 500 },
      { ...line[0], id: "roof", buildingType: "roof" },
      { ...line[0], id: "site", name: "新宿舍（施工中）" },
    ];
    expect(ids(bossCandidates(list, 1500))).toEqual(["ok"]);
  });

  it("真的建築清冊裡照現在的設定挑得出至少 10 棟（才不會每局都一樣）", () => {
    const pool = bossCandidates(buildings, config.canvas3d.bosses.minAreaSqm);
    expect(pool.length).toBeGreaterThanOrEqual(10);
    expect(pool.every((b) => b.hasRealName)).toBe(true);
  });
});

describe("挑大魔王", () => {
  it("挑到要的數量、不會重複", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const picked = pickBosses(line, { count: 3, minGapMeters: 0, random: fakeRandom(seed) });
      expect(picked).toHaveLength(3);
      expect(new Set(ids(picked)).size).toBe(3);
    }
  });

  it("兩隻要隔夠遠", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const [a, b] = pickBosses(line, { count: 2, minGapMeters: 250, random: fakeRandom(seed) });
      expect(distanceMeters(a.center, b.center)).toBeGreaterThanOrEqual(250);
    }
  });

  it("隔不開的話（候選太少）就放寬，數量優先", () => {
    const close = line.slice(0, 3); // 三棟都擠在 200 公尺內
    expect(pickBosses(close, { count: 3, minGapMeters: 1000, random: fakeRandom(1) })).toHaveLength(3);
  });

  it("上一局的先不挑；不挑就不夠的話才拿來補", () => {
    const exclude = new Set(["b0", "b1", "b2", "b3", "b4", "b5", "b6", "b7"]);
    for (let seed = 1; seed <= 20; seed++) {
      expect(ids(pickBosses(line, { count: 2, minGapMeters: 0, exclude, random: fakeRandom(seed) })).sort()).toEqual(["b8", "b9"]);
    }
    expect(pickBosses(line, { count: 4, minGapMeters: 0, exclude, random: fakeRandom(3) })).toHaveLength(4);
  });

  it("同樣的亂數挑出來一樣，不同的亂數會換人", () => {
    expect(ids(pickBosses(line, { count: 2, minGapMeters: 0, random: fakeRandom(5) }))).toEqual(
      ids(pickBosses(line, { count: 2, minGapMeters: 0, random: fakeRandom(5) })),
    );
    const seen = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) ids(pickBosses(line, { count: 2, minGapMeters: 0, random: fakeRandom(seed) })).forEach((id) => seen.add(id));
    expect(seen.size).toBeGreaterThan(5);
  });

  it("一局 0 隻、或候選比要的少，都不會出錯", () => {
    expect(pickBosses(line, { count: 0, minGapMeters: 0, random: Math.random })).toEqual([]);
    expect(pickBosses(line.slice(0, 1), { count: 3, minGapMeters: 0, random: Math.random })).toHaveLength(1);
    expect(pickBosses([], { count: 2, minGapMeters: 0, random: Math.random })).toEqual([]);
  });
});

describe("存起來的大魔王", () => {
  it("讀回來的時候，格式不對的跳過", () => {
    const raw = [{ buildingId: "way_1", maxHp: 15, bonusScore: 50 }, { buildingId: 3 }, null, "x", { buildingId: "way_2", maxHp: 0, bonusScore: 1 }];
    expect(parseBosses(raw)).toEqual([
      { buildingId: "way_1", maxHp: 15, bonusScore: 50 },
      { buildingId: "way_2", maxHp: 1, bonusScore: 1 }, // 層數至少 1
    ]);
    expect(parseBosses(null)).toEqual([]);
    expect(parseBosses({})).toEqual([]);
  });

  it("bossOf 找得到這局的大魔王，不是的回 undefined", () => {
    const bosses = [{ buildingId: "way_1", maxHp: 15, bonusScore: 50 }];
    expect(bossOf(bosses, "way_1")?.maxHp).toBe(15);
    expect(bossOf(bosses, "way_2")).toBeUndefined();
  });
});

describe("主持人挑大魔王的選單（GET /map/boss-candidates）", () => {
  it("就是能當大魔王的那些建築，照名字排、沒有重複", () => {
    const choices = bossChoices();
    const cands = bossCandidates(buildings, config.canvas3d.bosses.minAreaSqm);
    expect(choices.map((c) => c.buildingId).sort()).toEqual(cands.map((b) => b.id).sort());
    expect(new Set(choices.map((c) => c.buildingId)).size).toBe(choices.length);
    const names = choices.map((c) => c.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "zh-Hant")));
    expect(choices.find((c) => c.name === "總圖書館")?.buildingId).toBe("rel_14045849");
  });
});

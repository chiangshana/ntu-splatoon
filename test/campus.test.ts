// 測校園邊界：一個點算不算在校園裡、哪些格子算遊戲範圍，還有每個地標都在校園裡（不然 seed 會失敗）
import { describe, expect, it } from "vitest";
import { LANDMARKS } from "../prisma/landmarks";
import { campusMap } from "../src/campus";
import { buildCampusMap, campusCellAt, insideRings, onlyCampus, type Ring } from "../src/domain/campus";
import { fromLocal, toLocal, type CampusGrid } from "../src/domain/geo";

const square: Ring = [
  { lat: 0, lng: 0 },
  { lat: 0, lng: 1 },
  { lat: 1, lng: 1 },
  { lat: 1, lng: 0 },
  { lat: 0, lng: 0 },
];
const hole: Ring = [
  { lat: 0.4, lng: 0.4 },
  { lat: 0.4, lng: 0.6 },
  { lat: 0.6, lng: 0.6 },
  { lat: 0.6, lng: 0.4 },
  { lat: 0.4, lng: 0.4 },
];

describe("insideRings", () => {
  it("方形裡面算、外面不算", () => {
    expect(insideRings({ lat: 0.2, lng: 0.2 }, [square])).toBe(true);
    expect(insideRings({ lat: 1.5, lng: 0.5 }, [square])).toBe(false);
  });

  it("在洞裡面算外面", () => {
    expect(insideRings({ lat: 0.5, lng: 0.5 }, [square, hole])).toBe(false);
    expect(insideRings({ lat: 0.2, lng: 0.2 }, [square, hole])).toBe(true);
  });
});

describe("buildCampusMap", () => {
  const grid: CampusGrid = { originLat: 25.02, originLng: 121.53, cellSizeMeters: 40, rows: 3, cols: 3 };
  // 包住左上角 2×2 格的中心（中心在 20、60 公尺，第三格的中心在 100 公尺）
  const box: Ring = [
    { x: -5, z: -5 },
    { x: 85, z: -5 },
    { x: 85, z: 85 },
    { x: -5, z: 85 },
    { x: -5, z: -5 },
  ].map((p) => fromLocal(p, grid));
  const map = buildCampusMap(grid, [box]);

  it("只有中心點在邊界裡的格子算進來", () => {
    expect([...map.cellIds].sort()).toEqual(["r0c0", "r0c1", "r1c0", "r1c1"]);
  });

  it("campusCellAt、onlyCampus 會把範圍外的格子拿掉", () => {
    expect(campusCellAt({ x: 30, z: 30 }, map)?.id).toBe("r0c0");
    expect(campusCellAt({ x: 110, z: 30 }, map)).toBeNull();
    expect(onlyCampus(["r0c0", "r2c2", "r1c1"], map)).toEqual(["r0c0", "r1c1"]);
  });
});

describe("台大的地圖（OSM 資料）", () => {
  it("校園裡有幾百格，而且比整個網格少", () => {
    expect(campusMap.cellIds.size).toBeGreaterThan(500);
    expect(campusMap.cellIds.size).toBeLessThan(campusMap.grid.rows * campusMap.grid.cols);
  });

  it("每個地標都在校園的格子裡（不然 seed 會失敗）", () => {
    for (const l of LANDMARKS) {
      expect(campusCellAt(toLocal(l, campusMap.grid), campusMap), l.name).not.toBeNull();
    }
  });

  it("校外的地方不算", () => {
    expect(insideRings({ lat: 25.0339, lng: 121.5645 }, campusMap.rings)).toBe(false); // 台北 101
    expect(insideRings({ lat: 25.0141, lng: 121.5341 }, campusMap.rings)).toBe(false); // 公館捷運站那個路口
  });
});

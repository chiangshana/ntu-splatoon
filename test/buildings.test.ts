// 檢查 src/data/ntu-buildings.json（scripts/osm-buildings.ts 抓的）：每棟都在校園裡、id 不重複、數字合理
// 手動改過那個 JSON（改名字、刪方塊、調 maxHp）之後跑 npm test，這裡會幫你檢查有沒有改壞
import { describe, expect, it } from "vitest";
import { buildingById, buildings, buildingsWithin, distanceToBuilding, nearestBuilding } from "../src/buildings";
import { campusMap } from "../src/campus";
import { insideRings } from "../src/domain/campus";

describe("台大建築清冊", () => {
  it("有建築，而且 id 都不重複", () => {
    expect(buildings.length).toBeGreaterThan(50);
    expect(new Set(buildings.map((b) => b.id)).size).toBe(buildings.length);
  });

  it("每棟的中心點都在台大校界裡", () => {
    const outside = buildings.filter((b) => !insideRings(b.center, campusMap.rings)).map((b) => b.name);
    expect(outside).toEqual([]);
  });

  it("每棟都有名字、maxHp 至少 1、樓高在 3.5～75 公尺", () => {
    for (const b of buildings) {
      expect(b.name.trim(), b.id).not.toBe("");
      expect(b.maxHp, b.id).toBeGreaterThanOrEqual(1);
      expect(b.rawHeight, b.id).toBeGreaterThanOrEqual(3.5);
      expect(b.rawHeight, b.id).toBeLessThanOrEqual(75);
      expect(b.rawBase, b.id).toBeLessThan(b.rawHeight);
    }
  });

  it("每一圈都是封閉的，至少 4 個點", () => {
    for (const b of buildings) {
      for (const ring of b.polygons.flat()) {
        expect(ring.length, b.id).toBeGreaterThanOrEqual(4);
        expect(ring[0], b.id).toEqual(ring[ring.length - 1]);
      }
    }
  });

  it("找得到總圖書館，站在中心點就是 0 公尺，水彈範圍會包含它", () => {
    const lib = buildings.find((b) => b.name === "總圖書館");
    expect(lib).toBeDefined();
    expect(buildingById(lib!.id)).toBe(lib);
    expect(distanceToBuilding(lib!.center, lib!)).toBe(0);
    expect(buildingsWithin(lib!.center, 35).map((b) => b.id)).toContain(lib!.id);
  });

  it("nearestBuilding：站在總圖中間找得到總圖，校園外的空地找不到", () => {
    const lib = buildings.find((b) => b.name === "總圖書館")!;
    expect(nearestBuilding(lib.center, 0)?.id).toBe(lib.id);
    expect(nearestBuilding({ lat: 25.0339, lng: 121.5645 }, 15)).toBeUndefined(); // 台北 101
  });

  it("nearestBuilding 找到的一定是最近的那棟", () => {
    const p = { lat: lib0().center.lat + 0.0003, lng: lib0().center.lng + 0.0003 };
    const found = nearestBuilding(p, 1000)!;
    const closest = Math.min(...buildings.map((b) => distanceToBuilding(p, b)));
    expect(distanceToBuilding(p, found)).toBe(closest);
    expect(nearestBuilding(p, closest - 0.01)).toBeUndefined();
  });
});

function lib0() {
  return buildings.find((b) => b.name === "總圖書館")!;
}

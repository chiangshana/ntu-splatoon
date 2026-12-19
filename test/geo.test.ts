// 測座標換算：經緯度、公尺、格子之間換來換去會不會換錯，還有一條線會蓋到哪幾格
import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import {
  cellAt,
  cellCenter,
  cellId,
  cellsAlongSegment,
  distanceMeters,
  fromLocal,
  toCell,
  toLocal,
  type CampusGrid,
} from "../src/domain/geo";

const g: CampusGrid = { originLat: 25.021, originLng: 121.53, cellSizeMeters: 40, rows: 10, cols: 10 };
const ids = (cells: { id: string }[]) => cells.map((c) => c.id).sort();

describe("經緯度跟格子互換", () => {
  it("每一格的中心換回來都還是同一格", () => {
    for (const grid of [g, config.campus]) {
      for (let row = 0; row < grid.rows; row++) {
        for (let col = 0; col < grid.cols; col++) {
          expect(toCell(cellCenter(row, col, grid), grid)).toEqual({ id: cellId(row, col), row, col });
        }
      }
    }
  });

  it("網格外面回傳 null", () => {
    expect(toCell({ lat: g.originLat + 0.001, lng: g.originLng + 0.001 }, g)).toBeNull(); // 北邊外面
    expect(toCell({ lat: g.originLat - 0.001, lng: g.originLng - 0.001 }, g)).toBeNull(); // 西邊外面
    expect(cellAt({ x: 10, z: 400 }, g)).toBeNull(); // 10 格 × 40 公尺，z = 400 剛好超出南邊
  });

  it("公尺座標跟經緯度可以來回換", () => {
    const p = { x: 123.4, z: 321 };
    const back = toLocal(fromLocal(p, g), g);
    expect(back.x).toBeCloseTo(p.x, 6);
    expect(back.z).toBeCloseTo(p.z, 6);
  });

  it("相鄰兩格的中心差一個格子大小", () => {
    expect(distanceMeters(cellCenter(3, 3, g), cellCenter(3, 4, g))).toBeCloseTo(40, 0);
    expect(distanceMeters(cellCenter(3, 3, g), cellCenter(4, 3, g))).toBeCloseTo(40, 0);
  });
});

describe("cellsAlongSegment", () => {
  it("沿著一列的細線只會塗到那一列", () => {
    const from = { x: 60, z: 100 }; // r2c1 的中心
    const to = { x: 220, z: 100 }; // r2c5 的中心
    expect(ids(cellsAlongSegment(from, to, 0, g))).toEqual(["r2c1", "r2c2", "r2c3", "r2c4", "r2c5"]);
  });

  it("圓：半徑小只有自己那格，大一點會碰到上下左右", () => {
    const c = { x: 220, z: 220 }; // r5c5 的中心
    expect(ids(cellsAlongSegment(c, c, 10, g))).toEqual(["r5c5"]);
    expect(ids(cellsAlongSegment(c, c, 25, g))).toEqual(["r4c5", "r5c4", "r5c5", "r5c6", "r6c5"]);
  });

  it("完全在網格外面的線段什麼都不會碰到", () => {
    expect(cellsAlongSegment({ x: -500, z: -500 }, { x: -100, z: -100 }, 5, g)).toEqual([]);
  });
});

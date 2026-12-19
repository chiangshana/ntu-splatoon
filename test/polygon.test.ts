// 測多邊形的計算：面積、中心點、在不在裡面、離多遠
import { describe, expect, it } from "vitest";
import { centroid, distanceToPolygon, insidePolygon, polygonArea, signedArea, type Polygon } from "../src/domain/polygon";

// 一個 10 × 10 公尺的正方形，中間挖一個 4 × 4 的洞（像有中庭的建築）
const square = [
  { x: 0, z: 0 },
  { x: 10, z: 0 },
  { x: 10, z: 10 },
  { x: 0, z: 10 },
  { x: 0, z: 0 },
];
const hole = [
  { x: 3, z: 3 },
  { x: 7, z: 3 },
  { x: 7, z: 7 },
  { x: 3, z: 7 },
];
const courtyard: Polygon = [square, hole];

describe("面積", () => {
  it("正方形是 100 平方公尺，繞的方向只影響正負", () => {
    expect(Math.abs(signedArea(square))).toBe(100);
    expect(signedArea([...square].reverse())).toBe(-signedArea(square));
  });

  it("有洞的話要扣掉洞", () => {
    expect(polygonArea(courtyard)).toBe(84);
  });
});

describe("中心點", () => {
  it("正方形的中心點在正中間", () => {
    expect(centroid([[square]])).toEqual({ x: 5, z: 5 });
  });

  it("兩塊一樣大的，中心點在兩塊中間", () => {
    const right = square.map((p) => ({ x: p.x + 20, z: p.z }));
    expect(centroid([[square], [right]])).toEqual({ x: 15, z: 5 });
  });
});

describe("在不在裡面、離多遠", () => {
  it("在牆裡面就是 0", () => {
    expect(insidePolygon({ x: 1, z: 1 }, courtyard)).toBe(true);
    expect(distanceToPolygon({ x: 1, z: 1 }, courtyard)).toBe(0);
  });

  it("在中庭（洞）裡面不算在建築裡，距離是到最近那面牆", () => {
    expect(insidePolygon({ x: 5, z: 5 }, courtyard)).toBe(false);
    expect(distanceToPolygon({ x: 5, z: 5 }, courtyard)).toBe(2);
  });

  it("在外面就是到最近那條邊的距離", () => {
    expect(distanceToPolygon({ x: 13, z: 5 }, courtyard)).toBe(3);
    expect(distanceToPolygon({ x: 13, z: 14 }, courtyard)).toBe(5); // 到角落 (10, 10)
  });
});

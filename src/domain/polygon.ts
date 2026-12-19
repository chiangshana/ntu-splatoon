/**
 * 多邊形的計算：面積、中心點、一個點在不在裡面、離多邊形多遠
 * 3D 畫布的建築就是一個一個多邊形（建築的地面形狀），這裡負責跟它們有關的數學
 *
 * 座標都用公尺（geo.ts 的 toLocal 換出來的 { x, z }：x 往東、z 往南）
 * 校園才 1～2 公里大，直接當平面算就夠準
 * 只做計算、不碰資料庫，測試在 test/polygon.test.ts
 */
import type { LocalPoint } from "./geo";

/** 一圈：頭尾相接的點。最後一點跟第一點一樣或不一樣都可以 */
export type Ring = LocalPoint[];

/** 一個多邊形：第一圈是外框，後面的是中間的洞（例如有中庭的建築） */
export type Polygon = Ring[];

// 去掉重複的最後一點，比較好算
function open(ring: Ring): Ring {
  const first = ring[0];
  const last = ring[ring.length - 1];
  return ring.length > 1 && first.x === last.x && first.z === last.z ? ring.slice(0, -1) : ring;
}

/**
 * 一圈的「有方向的面積」（鞋帶公式），單位平方公尺
 * 正負代表繞的方向，要面積的話取絕對值
 */
export function signedArea(ring: Ring): number {
  const pts = open(ring);
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return sum / 2;
}

/** 多邊形的面積：外框減掉洞 */
export function polygonArea(polygon: Polygon): number {
  const [outer, ...holes] = polygon;
  return Math.max(0, Math.abs(signedArea(outer)) - holes.reduce((s, h) => s + Math.abs(signedArea(h)), 0));
}

/** 好幾個多邊形合起來的中心點（照面積加權）。只看外框，洞忽略不算 */
export function centroid(polygons: Polygon[]): LocalPoint {
  let area = 0;
  let cx = 0;
  let cz = 0;
  for (const [outer] of polygons) {
    const pts = open(outer);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const cross = a.x * b.z - b.x * a.z;
      area += cross;
      cx += (a.x + b.x) * cross;
      cz += (a.z + b.z) * cross;
    }
  }
  if (Math.abs(area) < 1e-9) {
    // 面積是 0（退化成一條線之類的），就用所有點的平均
    const pts = polygons.flatMap(([outer]) => open(outer));
    return { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, z: pts.reduce((s, p) => s + p.z, 0) / pts.length };
  }
  return { x: cx / (3 * area), z: cz / (3 * area) };
}

/** 點在不在一圈裡面（射線法：往一個方向拉線，穿過奇數次就在裡面） */
export function insideRing(p: LocalPoint, ring: Ring): boolean {
  const pts = open(ring);
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/** 點在不在多邊形裡面：在外框裡、而且不在洞裡 */
export function insidePolygon(p: LocalPoint, polygon: Polygon): boolean {
  const [outer, ...holes] = polygon;
  return insideRing(p, outer) && !holes.some((h) => insideRing(p, h));
}

// 點到一段線的最短距離
function distanceToSegment(p: LocalPoint, a: LocalPoint, b: LocalPoint): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz));
}

/** 點離多邊形多遠（公尺）。在裡面就是 0，在外面就是到最近那條邊的距離 */
export function distanceToPolygon(p: LocalPoint, polygon: Polygon): number {
  if (insidePolygon(p, polygon)) return 0;
  let best = Infinity;
  for (const ring of polygon) {
    const pts = open(ring);
    for (let i = 0; i < pts.length; i++) best = Math.min(best, distanceToSegment(p, pts[i], pts[(i + 1) % pts.length]));
  }
  return best;
}

/** 點離好幾個多邊形（一棟建築可能分成好幾塊）最近的那塊有多遠 */
export function distanceToPolygons(p: LocalPoint, polygons: Polygon[]): number {
  return Math.min(...polygons.map((polygon) => distanceToPolygon(p, polygon)));
}

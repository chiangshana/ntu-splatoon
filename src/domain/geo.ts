/**
 * 位置有三種寫法，這個檔案負責互相轉換：
 *
 * 1. 經緯度 { lat, lng }：手機 GPS 給的就是這個
 * 2. 公尺座標 { x, z }：從地圖西北角開始量，往東 x 公尺、往南 z 公尺
 *    跟 Three.js 地面（x/z 平面）的方向一樣，前端可以直接拿來放特效
 * 3. 格子 { id, row, col }：公尺座標除以格子大小（40 公尺）再無條件捨去，就知道是第幾列第幾欄
 *
 * 校園很小，直接把地球當成平的來算就夠準了
 */

export interface LatLng {
  lat: number; // 緯度
  lng: number; // 經度
}

export interface LocalPoint {
  x: number; // 往東幾公尺
  z: number; // 往南幾公尺
}

// 地圖的方格長怎樣（數字在 config.ts 的 campus）
export interface CampusGrid {
  originLat: number;
  originLng: number;
  cellSizeMeters: number;
  rows: number;
  cols: number;
}

export interface CellRef {
  id: string; // 例如 r13c20
  row: number;
  col: number;
}

// 緯度 1 度大約 111,320 公尺；經度 1 度的長度要再乘上 cos(緯度)，越往北越短
// 地球半徑也要用對應的數字，兩種算距離的方法才對得起來
const METERS_PER_DEG_LAT = 111_320;
const EARTH_RADIUS_M = 6_378_137;

const rad = (deg: number) => (deg * Math.PI) / 180;
const metersPerDegLng = (g: CampusGrid) => METERS_PER_DEG_LAT * Math.cos(rad(g.originLat));

/** 第 row 列、第 col 欄的格子 id，例如 r13c20 */
export function cellId(row: number, col: number): string {
  return `r${row}c${col}`;
}

/** 經緯度 → 公尺座標 */
export function toLocal(p: LatLng, g: CampusGrid): LocalPoint {
  return {
    x: (p.lng - g.originLng) * metersPerDegLng(g),
    z: (g.originLat - p.lat) * METERS_PER_DEG_LAT,
  };
}

/** 公尺座標 → 經緯度 */
export function fromLocal(p: LocalPoint, g: CampusGrid): LatLng {
  return {
    lat: g.originLat - p.z / METERS_PER_DEG_LAT,
    lng: g.originLng + p.x / metersPerDegLng(g),
  };
}

/** 公尺座標在哪一格；在網格外面回傳 null */
export function cellAt(p: LocalPoint, g: CampusGrid): CellRef | null {
  const row = Math.floor(p.z / g.cellSizeMeters);
  const col = Math.floor(p.x / g.cellSizeMeters);
  if (row < 0 || row >= g.rows || col < 0 || col >= g.cols) return null;
  return { id: cellId(row, col), row, col };
}

/** 經緯度在哪一格；在網格外面回傳 null */
export function toCell(p: LatLng, g: CampusGrid): CellRef | null {
  return cellAt(toLocal(p, g), g);
}

/** 某一格中心點的公尺座標 */
export function cellCenterLocal(row: number, col: number, g: CampusGrid): LocalPoint {
  return { x: (col + 0.5) * g.cellSizeMeters, z: (row + 0.5) * g.cellSizeMeters };
}

/** 某一格中心點的經緯度 */
export function cellCenter(row: number, col: number, g: CampusGrid): LatLng {
  return fromLocal(cellCenterLocal(row, col, g), g);
}

/** 兩個經緯度距離幾公尺（haversine 公式，地圖 App 算直線距離也是用這個） */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/**
 * 從 a 畫一條線到 b，線往兩邊各加粗 radius 公尺，回傳蓋到的所有格子（碰到一點點也算）
 * a 跟 b 是同一個點的時候，畫出來就是一個半徑 radius 的圓
 * 技能打到哪幾格、開視野開到哪幾格，都是用這個算的
 *
 * 做法：先框出一個大概的範圍，再一格一格看「線到這格的最短距離」有沒有小於 radius
 */
export function cellsAlongSegment(a: LocalPoint, b: LocalPoint, radius: number, g: CampusGrid): CellRef[] {
  const size = g.cellSizeMeters;
  const minCol = Math.max(0, Math.floor((Math.min(a.x, b.x) - radius) / size));
  const maxCol = Math.min(g.cols - 1, Math.floor((Math.max(a.x, b.x) + radius) / size));
  const minRow = Math.max(0, Math.floor((Math.min(a.z, b.z) - radius) / size));
  const maxRow = Math.min(g.rows - 1, Math.floor((Math.max(a.z, b.z) + radius) / size));

  const cells: CellRef[] = [];
  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      const box = { minX: col * size, maxX: (col + 1) * size, minZ: row * size, maxZ: (row + 1) * size };
      if (segmentBoxDistance(a, b, box) <= radius) cells.push({ id: cellId(row, col), row, col });
    }
  }
  return cells;
}

// 一格的四個邊在哪（公尺座標）
interface Box {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

// 下面四個都是純數學，看不懂可以跳過，知道它們在算「距離」跟「有沒有碰到」就好

// 線段到方格的最短距離：線有穿過方格就是 0，不然就是「線的兩端到方格」跟「方格四個角到線」裡面最近的那個
function segmentBoxDistance(a: LocalPoint, b: LocalPoint, box: Box): number {
  if (segmentHitsBox(a, b, box)) return 0;
  const corners = [
    { x: box.minX, z: box.minZ },
    { x: box.maxX, z: box.minZ },
    { x: box.minX, z: box.maxZ },
    { x: box.maxX, z: box.maxZ },
  ];
  return Math.min(
    pointBoxDistance(a, box),
    pointBoxDistance(b, box),
    ...corners.map((c) => pointSegmentDistance(c, a, b)),
  );
}

// 一個點到方格的最短距離（點在方格裡面就是 0）
function pointBoxDistance(p: LocalPoint, box: Box): number {
  const dx = Math.max(box.minX - p.x, 0, p.x - box.maxX);
  const dz = Math.max(box.minZ - p.z, 0, p.z - box.maxZ);
  return Math.hypot(dx, dz);
}

// 一個點到線段的最短距離
function pointSegmentDistance(p: LocalPoint, a: LocalPoint, b: LocalPoint): number {
  const abx = b.x - a.x;
  const abz = b.z - a.z;
  const len2 = abx * abx + abz * abz;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * abx + (p.z - a.z) * abz) / len2));
  return Math.hypot(p.x - (a.x + t * abx), p.z - (a.z + t * abz));
}

// 線段有沒有穿過方格（Liang–Barsky 演算法）：拿方格的四個邊一邊一邊去裁這條線，裁到不剩就是沒穿過
function segmentHitsBox(a: LocalPoint, b: LocalPoint, box: Box): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  let t0 = 0;
  let t1 = 1;
  const edges: [number, number][] = [
    [-dx, a.x - box.minX],
    [dx, box.maxX - a.x],
    [-dz, a.z - box.minZ],
    [dz, box.maxZ - a.z],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
  }
  return true;
}

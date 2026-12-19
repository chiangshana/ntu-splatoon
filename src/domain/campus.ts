/**
 * 校園邊界：一個點在不在校園裡、哪些格子算遊戲範圍
 *
 * 邊界是從 OpenStreetMap 抓的，格式是 GeoJSON 的 MultiPolygon（好幾塊多邊形，台大被馬路切成好幾塊）
 * 注意 GeoJSON 的座標是 [經度, 緯度]，跟平常講的順序相反
 * 一格的「中心點」在邊界裡面，那一格才算遊戲範圍
 */
import { cellAt, cellCenter, cellId, type CampusGrid, type CellRef, type LatLng, type LocalPoint } from "./geo";

// 一圈邊界，就是一串頭尾相接的經緯度
export type Ring = LatLng[];

export interface CampusMap {
  grid: CampusGrid;
  /** 邊界的每一圈。外框跟中間的洞都放在一起，判斷的時候用「穿過幾次」的規則就分得出來 */
  rings: Ring[];
  /** 遊戲範圍裡的格子 */
  cellIds: ReadonlySet<string>;
}

/** 把 GeoJSON 的座標轉成一圈一圈的 { lat, lng } */
export function ringsFromMultiPolygon(coordinates: number[][][][]): Ring[] {
  return coordinates.flatMap((polygon) => polygon.map((ring) => ring.map(([lng, lat]) => ({ lat, lng }))));
}

/**
 * 一個點在不在邊界裡面（射線法）
 * 從這個點往東拉一條線，數它穿過邊界幾次：奇數次就在裡面、偶數次就在外面
 * 洞也一起數，所以在洞裡面會被當成外面
 */
export function insideRings(p: LatLng, rings: Ring[]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i];
      const b = ring[j];
      if (a.lat > p.lat !== b.lat > p.lat && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/** 一格一格檢查中心點在不在校園裡，算出遊戲範圍 */
export function buildCampusMap(grid: CampusGrid, rings: Ring[]): CampusMap {
  const cellIds = new Set<string>();
  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      if (insideRings(cellCenter(row, col, grid), rings)) cellIds.add(cellId(row, col));
    }
  }
  return { grid, rings, cellIds };
}

/** 跟 geo.ts 的 cellAt 一樣，但不在遊戲範圍裡的格子回傳 null */
export function campusCellAt(p: LocalPoint, map: CampusMap): CellRef | null {
  const cell = cellAt(p, map.grid);
  return cell && map.cellIds.has(cell.id) ? cell : null;
}

/** 把不在遊戲範圍裡的格子拿掉 */
export function onlyCampus(cellIds: Iterable<string>, map: CampusMap): string[] {
  return [...cellIds].filter((id) => map.cellIds.has(id));
}

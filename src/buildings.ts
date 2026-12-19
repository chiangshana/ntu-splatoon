/**
 * 台大校總區的建築（src/data/ntu-buildings.json，用 scripts/osm-buildings.ts 從 OSM 抓的）
 *
 * 後端一開機就把每棟建築的形狀換成公尺座標，之後判斷「這一發打到哪幾棟」都用這一份：
 * - buildingById：用 id（way_123、rel_456）找建築
 * - distanceToBuilding：一個點離某棟建築多遠（在裡面就是 0）
 * - buildingsWithin：某個點周圍幾公尺內有哪些建築（超大水彈用）
 * - nearestBuilding：離某個點最近的建築（隊伍標記用）
 *
 * 建築資料是 © OpenStreetMap contributors（ODbL 授權），前端畫地圖的地方要標出處
 */
import data from "./data/ntu-buildings.json";
import { config } from "./config";
import { toLocal, type LatLng, type LocalPoint } from "./domain/geo";
import { distanceToPolygons, type Polygon } from "./domain/polygon";

export interface Building {
  id: string;
  name: string;
  hasRealName: boolean;
  maxHp: number; // 要幾發才塗滿（預設 5，JSON 裡可以個別改）
  bonusScore: number; // 塗滿的時候這隊加幾分
  rawHeight: number;
  rawBase: number;
  area: number; // 平方公尺（挑大魔王用）
  buildingType: string; // OSM 的 building 標籤（university、dormitory…）
  center: LatLng;
  polygons: Polygon[]; // 公尺座標，算距離用
}

type Coordinates = number[][][] | number[][][][];

// GeoJSON 的 [經度, 緯度] 換成公尺座標的多邊形
function toPolygons(type: string, coordinates: Coordinates): Polygon[] {
  const polys = (type === "MultiPolygon" ? coordinates : [coordinates]) as number[][][][];
  return polys.map((poly) => poly.map((ring) => ring.map(([lng, lat]) => toLocal({ lat, lng }, config.campus))));
}

export const buildingData = data;

export const buildings: Building[] = data.features.map((f) => ({
  id: f.properties.id,
  name: f.properties.name,
  hasRealName: f.properties.hasRealName,
  maxHp: f.properties.maxHp,
  bonusScore: f.properties.bonusScore,
  rawHeight: f.properties.rawHeight,
  rawBase: f.properties.rawBase,
  area: f.properties.area,
  buildingType: f.properties.buildingType,
  center: { lat: f.properties.centroidLat, lng: f.properties.centroidLng },
  polygons: toPolygons(f.geometry.type, f.geometry.coordinates as Coordinates),
}));

const byId = new Map(buildings.map((b) => [b.id, b]));

export function buildingById(id: string): Building | undefined {
  return byId.get(id);
}

/** 一個點離這棟建築多遠（公尺），在建築裡面就是 0 */
export function distanceToBuilding(p: LatLng, b: Building): number {
  return distanceToPolygons(toLocal(p, config.campus), b.polygons);
}

/** 離這個點最近的建築，超過 maxMeters 公尺就當成沒有（隊伍標記用：標在建築上或旁邊，就幫忙帶上館名） */
export function nearestBuilding(p: LatLng, maxMeters: number): Building | undefined {
  const here: LocalPoint = toLocal(p, config.campus);
  let best: Building | undefined;
  let bestMeters = Infinity;
  for (const b of buildings) {
    const d = distanceToPolygons(here, b.polygons);
    if (d < bestMeters) {
      best = b;
      bestMeters = d;
    }
  }
  return bestMeters <= maxMeters ? best : undefined;
}

/** 某個點周圍 radius 公尺內的建築（碰到建築的任何一邊就算），照 id 排好 */
export function buildingsWithin(p: LatLng, radius: number): Building[] {
  const here: LocalPoint = toLocal(p, config.campus);
  return buildings.filter((b) => distanceToPolygons(here, b.polygons) <= radius).sort((a, b) => a.id.localeCompare(b.id));
}

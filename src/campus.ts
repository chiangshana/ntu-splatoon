/**
 * 台大校總區的地圖 = config.campus 的方格 + OpenStreetMap 上的校園邊界（src/data/ntu-campus.json）
 *
 * 後端一開機就先算好「哪些格子在校園裡」，之後大家都用這一份，seed 建格子也是用這一份
 * 邊界資料是 © OpenStreetMap contributors（ODbL 授權），前端畫地圖的地方要標出處
 */
import boundary from "./data/ntu-campus.json";
import { config } from "./config";
import { buildCampusMap, ringsFromMultiPolygon } from "./domain/campus";
import { cellAt, toLocal } from "./domain/geo";

export const campusBoundary = boundary;
export const campusMap = buildCampusMap(config.campus, ringsFromMultiPolygon(boundary.geometry.coordinates));

// 邊界有一部分跑到方格外面的話，那邊就玩不到，開機的時候提醒一下
const outside = campusMap.rings.flat().filter((p) => !cellAt(toLocal(p, config.campus), config.campus)).length;
if (outside > 0) {
  console.warn(`校園邊界有 ${outside} 個點在網格外面，config.campus 要調大（跑 npm run osm:campus 會印建議值）`);
}

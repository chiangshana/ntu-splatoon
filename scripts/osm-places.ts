/**
 * 查台大校園裡 OpenStreetMap 上有哪些地點，想加新地標的時候用來找座標：
 *   npm run osm:places -- 圖書館
 *   npm run osm:places -- 飲水機        （沒名字的飲水機、便利商店、餐廳也查得到）
 * 印出來的 lat、lng 可以直接貼進 prisma/landmarks.ts，它也會告訴你那裡在哪一格、算不算遊戲範圍
 * 要連網路，查的是 Overpass（OSM 的查詢服務），有時候會很慢或在忙，等一下再試就好
 * 資料是 © OpenStreetMap contributors，ODbL 授權
 */
import { campusMap } from "../src/campus";
import { campusCellAt, insideRings } from "../src/domain/campus";
import { toLocal } from "../src/domain/geo";

// 沒有名字的地點用種類來找，例如打「飲水機」
const KIND_NAMES: Record<string, string> = {
  drinking_water: "飲水機",
  food_court: "美食廣場",
  restaurant: "餐廳",
  cafe: "咖啡廳",
  fast_food: "速食",
  library: "圖書館",
  convenience: "便利商店",
  supermarket: "超市",
};

interface OverpassElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

// 用校園邊界的經緯度範圍查（每台 Overpass 都支援），查回來再用邊界篩掉校外的
function buildQuery(): string {
  const points = campusMap.rings.flat();
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const bbox = [Math.min(...lats), Math.min(...lngs), Math.max(...lats), Math.max(...lngs)].join(",");
  return `[out:json][timeout:60];
(
  nwr["name"](${bbox});
  nwr["amenity"~"^(${Object.keys(KIND_NAMES).join("|")})$"](${bbox});
  nwr["shop"~"^(convenience|supermarket)$"](${bbox});
);
out center tags;`;
}

// 公開的 Overpass 伺服器常常忙線（502、504）或很慢，失敗就換下一台
const OVERPASS_SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"];

async function queryOverpass(query: string): Promise<OverpassElement[]> {
  for (const url of OVERPASS_SERVERS) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "User-Agent": "ntu-splatoon (student campus game)" },
      body: new URLSearchParams({ data: query }),
      signal: AbortSignal.timeout(60_000),
    }).catch(() => null);
    const elements = res?.ok ? ((await res.json()) as { elements: OverpassElement[] }).elements : [];
    // 整個校園範圍不可能一個東西都沒有，空的就當成這台有問題
    if (elements.length > 0) return elements;
    console.warn(`${url} 沒有正常回應（${res ? res.status : "連不上或超過 60 秒"}），換下一台`);
  }
  throw new Error("Overpass 伺服器都在忙，等一下再試");
}

async function main() {
  const keyword = process.argv[2];
  if (!keyword) {
    console.log("用法：npm run osm:places -- 關鍵字（例如 圖書館、飲水機、便利商店）");
    process.exit(1);
  }

  const elements = await queryOverpass(buildQuery());
  let found = 0;
  for (const el of elements) {
    const tags = el.tags ?? {};
    const kind = KIND_NAMES[tags.amenity] ?? KIND_NAMES[tags.shop] ?? "";
    const label = [tags.name, tags["name:en"], tags.brand, kind].filter(Boolean).join(" / ");
    if (!label.toLowerCase().includes(keyword.toLowerCase())) continue;

    const lat = el.center?.lat ?? el.lat;
    const lng = el.center?.lon ?? el.lon;
    if (lat == null || lng == null || !insideRings({ lat, lng }, campusMap.rings)) continue;
    const cell = campusCellAt(toLocal({ lat, lng }, campusMap.grid), campusMap);
    console.log(
      `${label}\n  lat: ${lat.toFixed(6)}, lng: ${lng.toFixed(6)}  ${cell ? `在 ${cell.id}` : "在校園裡，但那一格不算遊戲範圍"}  https://www.openstreetmap.org/${el.type}/${el.id}`,
    );
    found++;
  }
  console.log(found ? `\n找到 ${found} 個` : "找不到，換個關鍵字試試");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

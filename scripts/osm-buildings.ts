/**
 * 從 OpenStreetMap 抓台大校總區裡的每一棟建築，存成 src/data/ntu-buildings.json（規格書 v1.1 第 4 節）
 * 平常不用跑，OSM 上的建築有人改過、或想重新整理的時候再跑：npx tsx scripts/osm-buildings.ts
 *
 * 抓下來的不是 3D 模型，只是「每棟建築的地面形狀＋樓高＋館名」，前端（MapLibre）會自己把它拉高成 3D
 * 想改某棟的名字、刪掉沒意義的小方塊、或讓總圖變成 maxHp 10 的大魔王，直接改那個 JSON 就好，不用動程式
 *
 * 會照規格書的 6 步做：
 * 1. 只留中心點在台大校界裡的建築（校界用 src/data/ntu-campus.json，跟 npm run osm:campus 抓的同一份）
 * 2. relation 型的建築（有中庭的那種）把一段一段的牆接成封閉的圈，id 叫 rel_編號；way 型的叫 way_編號，
 *    已經是 relation 一部分、又沒有名字的 way 就跳過，不然會重複
 * 3. 館名：先看建築自己的名字標籤 → 建築裡面有名字的地點（優先大學、圖書館）→ 下面 NTU_KNOWN_BUILDINGS 那張表
 * 4. 沒名字、又小於 40 平方公尺的（警衛亭、變電箱、雨遮）丟掉；其他沒名字的叫「學生宿舍 #1」「校內館舍 #2」這種
 * 5. 樓高：有 height 就用它（3.5～75 公尺），有樓層數就用 樓層 × 3.8 + 1.5，都沒有就照建築種類給一個預設值
 * 6. 存成 GeoJSON
 *
 * Overpass（OSM 的查詢服務）常常忙線，會自動換下一台。都不行的話等一下再跑，
 * 或是自己用瀏覽器把查詢結果存下來，再把檔案路徑傳進來：npx tsx scripts/osm-buildings.ts ./overpass.json
 * 地圖資料是 © OpenStreetMap contributors，ODbL 授權，用到的地方都要標出處
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import campusBoundary from "../src/data/ntu-campus.json";
import { config } from "../src/config";
import { insideRings, ringsFromMultiPolygon } from "../src/domain/campus";
import { fromLocal, toLocal, type LatLng, type LocalPoint } from "../src/domain/geo";
import { centroid, insidePolygon, polygonArea, signedArea, type Polygon } from "../src/domain/polygon";

const OUTPUT = join(__dirname, "../src/data/ntu-buildings.json");

// 規格書 4.1 的三台 Overpass 跟查詢語法
const SERVERS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];
const BBOX = "25.0108,121.5326,25.0226,121.5472";
const QUERY = `[out:json][timeout:25];
(
  relation(4007738);
  way["building"](${BBOX});
  relation["building"](${BBOX});
  node["name"]["amenity"~"^(university|library|college|school|theatre|arts_centre|community_centre|research_institute)$"](${BBOX});
  node["name"]["office"](${BBOX});
  node["name"]["building"](${BBOX});
);
out geom;`;

/**
 * 原型（ntu-3d-splatoon.html）裡的 45 棟台大館舍座標表，給「OSM 上沒名字」的建築補名用（第 3 順位）
 * 我手上沒有原型那個檔案，所以先空著。把那 45 棟照這個格式貼進來再跑一次，輸出就會跟原型一樣：
 *   { name: "總圖書館", lat: 25.01742, lng: 121.54055 },
 */
const NTU_KNOWN_BUILDINGS: { name: string; lat: number; lng: number }[] = [];
const KNOWN_MATCH_METERS = 18; // 座標點離建築中心點多近也算（不在多邊形裡的話）

const NAME_TAGS = ["name:zh-Hant", "name:zh-TW", "name:zh", "name", "official_name", "short_name", "name:en"];
const MIN_UNNAMED_AREA = 40; // 平方公尺
const MAX_HP = 5;
const BONUS_SCORE = 5;

interface OsmPoint {
  lat: number;
  lon: number;
}
interface OsmElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
  geometry?: OsmPoint[];
  members?: { type: string; ref: number; role: string; geometry?: OsmPoint[] }[];
}

interface Building {
  id: string;
  osmId: number;
  tags: Record<string, string>;
  polygons: Polygon[]; // 公尺座標
  memberWayIds?: number[];
}

const grid = config.campus;
const campusRings = ringsFromMultiPolygon(campusBoundary.geometry.coordinates);
const local = (p: OsmPoint): LocalPoint => toLocal({ lat: p.lat, lng: p.lon }, grid);
const round = (n: number, digits: number) => Number(n.toFixed(digits));

async function load(): Promise<OsmElement[]> {
  const file = process.argv[2];
  if (file) return JSON.parse(readFileSync(file, "utf8")).elements;
  for (const server of SERVERS) {
    try {
      console.log(`問 ${server} …`);
      const res = await fetch(server, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "ntu-splatoon (student campus game)" },
        body: `data=${encodeURIComponent(QUERY)}`,
        signal: AbortSignal.timeout(90_000),
      });
      if (!res.ok) throw new Error(`回傳 ${res.status}`);
      const json = (await res.json()) as { elements?: OsmElement[] };
      if (!json.elements?.length) throw new Error("回傳是空的");
      return json.elements;
    } catch (err) {
      console.warn(`  這台不行：${err instanceof Error ? err.message : err}`);
    }
  }
  throw new Error("三台 Overpass 都不行，等一下再試，或自己下載查詢結果再把檔案路徑傳進來");
}

// 名字標籤照順序找第一個有的
function nameOf(tags: Record<string, string> | undefined): string | null {
  for (const key of NAME_TAGS) {
    const v = tags?.[key]?.trim();
    if (v) return v;
  }
  return null;
}

/** 把一段一段的牆（way 的座標）頭尾接起來，接成封閉的圈。接不起來的段落就丟掉 */
function stitchRings(segments: OsmPoint[][]): OsmPoint[][] {
  const key = (p: OsmPoint) => `${p.lat},${p.lon}`;
  const left = segments.filter((s) => s.length >= 2).map((s) => [...s]);
  const rings: OsmPoint[][] = [];
  while (left.length > 0) {
    const ring = left.shift()!;
    let grew = true;
    while (key(ring[0]) !== key(ring[ring.length - 1]) && grew) {
      grew = false;
      const tail = key(ring[ring.length - 1]);
      for (let i = 0; i < left.length; i++) {
        const s = left[i];
        if (key(s[0]) === tail) ring.push(...s.slice(1));
        else if (key(s[s.length - 1]) === tail) ring.push(...[...s].reverse().slice(1));
        else continue;
        left.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (key(ring[0]) === key(ring[ring.length - 1]) && ring.length >= 4) rings.push(ring);
  }
  return rings;
}

// 步驟 2：relation 型的建築（外框可能好幾塊，中間可能有洞）
function fromRelation(el: OsmElement): Building | null {
  const ways = (el.members ?? []).filter((m) => m.type === "way" && m.geometry);
  const outers = stitchRings(ways.filter((m) => m.role === "outer" || m.role === "" || m.role === "outline").map((m) => m.geometry!));
  const inners = stitchRings(ways.filter((m) => m.role === "inner").map((m) => m.geometry!));
  if (outers.length === 0) return null;
  const polygons: Polygon[] = outers.map((o) => [o.map(local)]);
  for (const inner of inners) {
    const ring = inner.map(local);
    const owner = polygons.find((p) => insidePolygon(ring[0], [p[0]]));
    if (owner) owner.push(ring);
  }
  return { id: `rel_${el.id}`, osmId: el.id, tags: el.tags ?? {}, polygons, memberWayIds: ways.map((m) => m.ref) };
}

function fromWay(el: OsmElement): Building | null {
  const pts = el.geometry ?? [];
  if (pts.length < 4) return null;
  const closed = pts[0].lat === pts[pts.length - 1].lat && pts[0].lon === pts[pts.length - 1].lon;
  const ring = (closed ? pts : [...pts, pts[0]]).map(local);
  return { id: `way_${el.id}`, osmId: el.id, tags: el.tags ?? {}, polygons: [[ring]] };
}

// 步驟 5：樓高（公尺）
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
function heightOf(tags: Record<string, string>): number {
  const height = parseFloat(tags.height ?? "");
  if (Number.isFinite(height) && height > 0) return clamp(height, 3.5, 75);
  const levels = parseFloat(tags["building:levels"] ?? "");
  if (Number.isFinite(levels) && levels > 0) return clamp(levels * 3.8 + 1.5, 4, 75);
  const type = tags.building;
  if (type === "dormitory") return 17;
  if (type === "sports_hall") return 15;
  if (type === "university") return 14;
  if (type === "roof" || type === "shed") return 4.5;
  return 11.5;
}
function baseOf(tags: Record<string, string>, height: number): number {
  const min = parseFloat(tags.min_height ?? "");
  return Number.isFinite(min) && min > 0 ? clamp(min, 0, height - 1) : 0;
}

// 沒名字的建築要叫什麼
function unnamedLabel(type: string | undefined): string {
  if (type === "dormitory") return "學生宿舍";
  if (type === "sports_hall" || type === "sports_centre") return "運動館舍";
  if (type === "roof" || type === "shed" || type === "carport") return "棚架";
  return "校內館舍";
}

// GeoJSON 的外框要逆時針、洞要順時針（地圖上北邊在上面看）
function toGeoJsonRing(ring: LocalPoint[], outer: boolean): number[][] {
  const coords = ring.map((p) => {
    const ll = fromLocal(p, grid);
    return [round(ll.lng, 7), round(ll.lat, 7)];
  });
  if (coords.length && (coords[0][0] !== coords[coords.length - 1][0] || coords[0][1] !== coords[coords.length - 1][1])) {
    coords.push([...coords[0]]);
  }
  // 公尺座標的 z 是往南，所以 signedArea > 0 在地圖上是順時針
  const clockwise = signedArea(ring) > 0;
  return clockwise === outer ? coords.reverse() : coords;
}

async function main() {
  const elements = await load();
  console.log(`拿到 ${elements.length} 筆 OSM 資料`);

  const relations = elements.filter((e) => e.type === "relation" && e.tags?.building).map(fromRelation);
  const broken = relations.filter((b) => b === null).length;
  const relBuildings = relations.filter((b): b is Building => b !== null);
  const memberWays = new Set(relBuildings.flatMap((b) => b.memberWayIds ?? []));
  const wayBuildings = elements
    .filter((e) => e.type === "way" && e.tags?.building && !(memberWays.has(e.id) && !nameOf(e.tags)))
    .map(fromWay)
    .filter((b): b is Building => b !== null);

  const pois = elements
    .filter((e) => e.type === "node" && e.lat !== undefined && e.lon !== undefined && nameOf(e.tags))
    .map((e) => ({ name: nameOf(e.tags)!, at: local({ lat: e.lat!, lon: e.lon! }), preferred: /^(university|library)$/.test(e.tags?.amenity ?? "") }))
    // 有大學、圖書館標籤的排前面，補名的時候優先用
    .sort((a, b) => Number(b.preferred) - Number(a.preferred));
  const known = NTU_KNOWN_BUILDINGS.map((k) => ({ name: k.name, at: toLocal({ lat: k.lat, lng: k.lng }, grid) }));

  let outsideCampus = 0;
  let tiny = 0;
  const counters = new Map<string, number>();
  const features = [];
  for (const b of [...relBuildings, ...wayBuildings].sort((x, y) => x.id.localeCompare(y.id))) {
    // 步驟 1：中心點要在校界裡
    const center = centroid(b.polygons);
    const centerLatLng: LatLng = fromLocal(center, grid);
    if (!insideRings(centerLatLng, campusRings)) {
      outsideCampus++;
      continue;
    }
    const area = b.polygons.reduce((s, p) => s + polygonArea(p), 0);

    // 步驟 3：館名
    let name = nameOf(b.tags);
    if (!name) name = pois.find((p) => b.polygons.some((poly) => insidePolygon(p.at, poly)))?.name ?? null;
    if (!name) {
      name =
        known.find((k) => b.polygons.some((poly) => insidePolygon(k.at, poly)) || Math.hypot(k.at.x - center.x, k.at.z - center.z) < KNOWN_MATCH_METERS)
          ?.name ?? null;
    }
    const hasRealName = name !== null;

    // 步驟 4：沒名字的小方塊丟掉，其他沒名字的給一個編號
    if (!hasRealName && area < MIN_UNNAMED_AREA) {
      tiny++;
      continue;
    }
    if (!hasRealName) {
      const label = unnamedLabel(b.tags.building);
      const n = (counters.get(label) ?? 0) + 1;
      counters.set(label, n);
      name = `${label} #${n}`;
    }

    const rawHeight = heightOf(b.tags);
    const geometry =
      b.polygons.length === 1
        ? { type: "Polygon", coordinates: b.polygons[0].map((ring, i) => toGeoJsonRing(ring, i === 0)) }
        : { type: "MultiPolygon", coordinates: b.polygons.map((poly) => poly.map((ring, i) => toGeoJsonRing(ring, i === 0))) };
    features.push({
      type: "Feature",
      properties: {
        id: b.id,
        name,
        hasRealName,
        buildingType: b.tags.building,
        rawHeight: round(rawHeight, 1),
        rawBase: round(baseOf(b.tags, rawHeight), 1),
        area: Math.round(area),
        centroidLng: round(centerLatLng.lng, 6),
        centroidLat: round(centerLatLng.lat, 6),
        maxHp: MAX_HP,
        bonusScore: BONUS_SCORE,
      },
      geometry,
    });
  }

  const namedCount = features.filter((f) => f.properties.hasRealName).length;
  const output = {
    type: "FeatureCollection",
    properties: {
      source: "OpenStreetMap，台大校總區 relation 4007738 範圍裡的建築",
      attribution: "© OpenStreetMap contributors",
      license: "ODbL 1.0 https://opendatacommons.org/licenses/odbl/",
      generatedAt: new Date().toISOString(),
      count: features.length,
      namedCount,
    },
    features,
  };
  writeFileSync(OUTPUT, JSON.stringify(output) + "\n");

  console.log(`\n存好了：${OUTPUT}`);
  console.log(`  一共 ${features.length} 棟，有真正名字的 ${namedCount} 棟`);
  for (const [label, n] of counters) console.log(`  沒名字、叫「${label} #n」的 ${n} 棟`);
  console.log(`  丟掉的：校界外 ${outsideCampus} 棟、沒名字又太小 ${tiny} 個、relation 接不起來 ${broken} 個`);
  if (NTU_KNOWN_BUILDINGS.length === 0) console.log("  （NTU_KNOWN_BUILDINGS 還是空的，貼上原型的 45 棟之後再跑一次，沒名字的會更少）");
}

main().catch((err) => {
  console.error(`\n✗ ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});

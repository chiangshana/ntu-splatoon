/**
 * 從 OpenStreetMap 抓台大校總區的邊界，存成 src/data/ntu-campus.json
 * 平常不用跑，OSM 上的校園邊界有人改過的時候再跑一次就好：npm run osm:campus
 *
 * OSM 上台大校總區是 relation 4007738。它的邊界是一段一段的線（way），
 * 這個檔案負責把它們頭尾接起來變成一圈一圈的，再存成 GeoJSON
 * 跑完會順便檢查 config.campus 的方格蓋不蓋得住整個校園，蓋不住會印出建議的數字
 *
 * 沒網路的話可以先自己下載 relation 的 full.json，再把路徑傳進來：npm run osm:campus -- ./relation-full.json
 * 地圖資料是 © OpenStreetMap contributors，ODbL 授權，用到的地方都要標出處
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { config } from "../src/config";
import { cellAt, toLocal } from "../src/domain/geo";

const RELATION_ID = 4007738;
const OUTPUT = join(__dirname, "../src/data/ntu-campus.json");

interface OsmNode {
  type: "node";
  id: number;
  lat: number;
  lon: number;
}
interface OsmWay {
  type: "way";
  id: number;
  nodes: number[];
}
interface OsmRelation {
  type: "relation";
  id: number;
  version: number;
  timestamp: string;
  members: { type: string; ref: number; role: string }[];
  tags: Record<string, string>;
}
type OsmElement = OsmNode | OsmWay | OsmRelation;

async function load(): Promise<OsmElement[]> {
  const file = process.argv[2];
  if (file) return JSON.parse(readFileSync(file, "utf8")).elements;
  const url = `https://api.openstreetmap.org/api/0.6/relation/${RELATION_ID}/full.json`;
  const res = await fetch(url, { headers: { "User-Agent": "ntu-splatoon (student campus game)" } });
  if (!res.ok) throw new Error(`OSM 回傳 ${res.status}`);
  return ((await res.json()) as { elements: OsmElement[] }).elements;
}

/** 把一段一段的 way 頭尾接起來，接成封閉的圈 */
function assembleRings(ways: number[][]): number[][] {
  const left = ways.map((w) => [...w]);
  const rings: number[][] = [];
  while (left.length > 0) {
    const ring = left.shift()!;
    while (ring[0] !== ring[ring.length - 1]) {
      const head = ring[0];
      const tail = ring[ring.length - 1];
      const i = left.findIndex((w) => w[0] === tail || w[w.length - 1] === tail || w[0] === head || w[w.length - 1] === head);
      if (i === -1) throw new Error(`邊界沒有接起來，卡在 node ${tail}`);
      const [w] = left.splice(i, 1);
      if (w[0] === tail) ring.push(...w.slice(1));
      else if (w[w.length - 1] === tail) ring.push(...w.reverse().slice(1));
      else if (w[w.length - 1] === head) ring.unshift(...w.slice(0, -1));
      else ring.unshift(...w.reverse().slice(0, -1));
    }
    rings.push(ring);
  }
  return rings;
}

// 射線法，只給 assemble 完分配「洞」用
function contains(ring: number[][], [x, y]: number[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

async function main() {
  const elements = await load();
  const nodes = new Map<number, OsmNode>();
  const ways = new Map<number, OsmWay>();
  let relation: OsmRelation | undefined;
  for (const el of elements) {
    if (el.type === "node") nodes.set(el.id, el);
    else if (el.type === "way") ways.set(el.id, el);
    else if (el.id === RELATION_ID) relation = el;
  }
  if (!relation) throw new Error(`資料裡找不到 relation ${RELATION_ID}`);

  const wayNodes = (role: string) =>
    relation!.members
      .filter((m) => m.type === "way" && m.role === role)
      .map((m) => {
        const way = ways.get(m.ref);
        if (!way) throw new Error(`資料裡少了 way ${m.ref}`);
        return way.nodes;
      });
  // GeoJSON 的座標順序是 [lng, lat]
  const toCoords = (ring: number[]) =>
    ring.map((id) => {
      const n = nodes.get(id);
      if (!n) throw new Error(`資料裡少了 node ${id}`);
      return [n.lon, n.lat];
    });

  const outers = assembleRings(wayNodes("outer")).map(toCoords);
  const inners = assembleRings(wayNodes("inner")).map(toCoords);
  const polygons = outers.map((outer) => [outer, ...inners.filter((hole) => contains(outer, hole[0]))]);

  const feature = {
    type: "Feature",
    properties: {
      name: relation.tags.name,
      osmRelation: RELATION_ID,
      osmVersion: relation.version,
      osmTimestamp: relation.timestamp,
      attribution: "© OpenStreetMap contributors",
      license: "ODbL 1.0 (https://opendatacommons.org/licenses/odbl/1-0/)",
    },
    geometry: { type: "MultiPolygon", coordinates: polygons },
  };
  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, JSON.stringify(feature) + "\n");

  // 印一些資訊，順便檢查現在的 config.campus 蓋不蓋得住
  const points = polygons.flat(2);
  const lats = points.map((p) => p[1]);
  const lngs = points.map((p) => p[0]);
  const box = { north: Math.max(...lats), south: Math.min(...lats), west: Math.min(...lngs), east: Math.max(...lngs) };
  console.log(`寫好了 ${OUTPUT}`);
  console.log(`外框 ${outers.length} 圈、洞 ${inners.length} 個、共 ${points.length} 個點（OSM 版本 ${relation.version}）`);
  console.log("範圍：", box);

  const g = config.campus;
  const outside = points.filter(([lng, lat]) => !cellAt(toLocal({ lat, lng }, g), g)).length;
  if (outside === 0) console.log("config.campus 的網格蓋得住整個邊界 👍");
  else console.log(`有 ${outside} 個邊界點在網格外面，config.campus 要調整`);

  // 建議的網格：四周多留 20 公尺
  const margin = 20;
  const originLat = Math.ceil((box.north + margin / 111_320) * 1e4) / 1e4;
  const mPerLng = 111_320 * Math.cos((originLat * Math.PI) / 180);
  const originLng = Math.floor((box.west - margin / mPerLng) * 1e4) / 1e4;
  const rows = Math.ceil(((originLat - box.south) * 111_320 + margin) / g.cellSizeMeters);
  const cols = Math.ceil(((box.east - originLng) * mPerLng + margin) / g.cellSizeMeters);
  console.log(`建議（${g.cellSizeMeters} 公尺一格）：originLat ${originLat}、originLng ${originLng}、rows ${rows}、cols ${cols}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

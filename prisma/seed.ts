/**
 * seed 就是「一開始要先放進資料庫的東西」，跑 npm run db:seed（npm run demo 也會自動跑）
 *
 * 會做四件事：
 * 1. 建校園的格子（只建在校園邊界裡面的，見 src/campus.ts）
 * 2. 把 src/domain/catalog.ts 的道具寫進去
 * 3. 把 config.ts 的隊伍寫進去
 * 4. 照 prisma/landmarks.ts 建地標
 *
 * 重複跑沒關係：已經有的格子跳過、道具跟隊伍會更新成最新的、同名的地標跳過
 */
import { PrismaClient, Prisma } from "@prisma/client";
import { campusMap } from "../src/campus";
import { config } from "../src/config";
import { campusCellAt } from "../src/domain/campus";
import { cellCenter, cellId, toLocal } from "../src/domain/geo";
import { ITEM_CATALOG } from "../src/domain/catalog";
import { LANDMARKS } from "./landmarks";

const prisma = new PrismaClient();

async function main() {
  // 1. 格子
  const g = config.campus;
  const cells: Prisma.GridCellCreateManyInput[] = [];
  for (let row = 0; row < g.rows; row++) {
    for (let col = 0; col < g.cols; col++) {
      const id = cellId(row, col);
      if (!campusMap.cellIds.has(id)) continue; // 不在校園裡的不建
      const c = cellCenter(row, col, g);
      cells.push({ id, row, col, centerLat: c.lat, centerLng: c.lng });
    }
  }
  await prisma.gridCell.createMany({ data: cells, skipDuplicates: true });

  // 2. 道具（upsert = 有就更新、沒有就新增）
  for (const it of ITEM_CATALOG) {
    const data = { ...it, effect: it.effect as unknown as Prisma.InputJsonValue, tradable: it.tradable ?? true };
    await prisma.itemDefinition.upsert({ where: { code: it.code }, create: data, update: data });
  }

  // 3. 隊伍
  for (const t of config.teams) {
    await prisma.team.upsert({ where: { id: t.id }, create: t, update: t });
  }

  // 4. 地標。神廟自動設成藏起來；建築會把名字寫到那一格上
  for (const s of LANDMARKS) {
    const cell = campusCellAt(toLocal(s, g), campusMap);
    if (!cell) throw new Error(`「${s.name}」不在校園的格子裡，檢查一下 prisma/landmarks.ts 的座標`);
    const exists = await prisma.landmark.findFirst({ where: { name: s.name } });
    if (exists) continue;
    await prisma.landmark.create({ data: { ...s, hidden: s.type === "SHRINE", cellId: cell.id } });
    if (s.type === "BUILDING") await prisma.gridCell.update({ where: { id: cell.id }, data: { name: s.name } });
  }
  console.log(
    `seeded ${cells.length} cells, ${ITEM_CATALOG.length} items, ${config.teams.length} teams, ${LANDMARKS.length} landmarks`,
  );
}

main().finally(() => prisma.$disconnect());

/**
 * 地圖格子的讀跟寫：塗色、加護盾、開視野、記分板、排行榜，還有把地圖的變化通知給看得到的隊伍
 *
 * 會動到地圖的事情（走路、放技能、用道具）都要包在 withMapChanges 裡面做
 *
 * 很多人同時在動的時候，最怕的是「卡死」（deadlock）：
 * A 鎖住了格子 1、在等格子 2，B 鎖住了格子 2、在等格子 1，兩個人就永遠等下去
 * 解法是大家上鎖的順序都一樣：先鎖玩家 → 再鎖格子（照 id 排好）→ 視野留到最後一次寫（也排好）
 * 改了上鎖或寫入的順序，記得跑 scripts/stress.ts 確認沒有卡死
 */
import { Prisma } from "@prisma/client";
import { campusMap } from "../campus";
import { config } from "../config";
import { prisma, type Tx } from "../db";
import { onlyCampus } from "../domain/campus";
import { toLocal } from "../domain/geo";
import { canShield, claimBlock } from "../domain/territory";
import { cellView, revealAround } from "../domain/visibility";
import { publish, type Outgoing } from "../events";
import { AppError } from "../lib/errors";
import { openRound } from "./round.service";

/** 記錄一個請求裡改到哪些格子、要幫哪隊開哪些視野，最後統一處理 */
export class MapChanges {
  readonly changed = new Set<string>(); // 顏色或護盾有變的格子
  /** 隊伍 → 要開視野的格子。先記著，transaction 最後才一次寫進資料庫 */
  readonly toReveal = new Map<string, Set<string>>();
  /** 隊伍 → 真的是第一次看到的格子。寫進資料庫之後才知道哪些是新的 */
  readonly revealed = new Map<string, Set<string>>();

  addChanged(cellIds: Iterable<string>) {
    for (const id of cellIds) this.changed.add(id);
  }

  reveal(teamId: string, cellIds: Iterable<string>) {
    const set = this.toReveal.get(teamId) ?? new Set<string>();
    for (const id of cellIds) set.add(id);
    this.toReveal.set(teamId, set);
  }
}

/**
 * 會動到地圖的動作都用這個包起來
 * fn 裡面做事，順便把改了什麼記在 changes 裡；最後統一寫視野，
 * 整包成功之後才通知看得到的隊伍。中間失敗的話什麼都不會送出去
 */
export async function withMapChanges<T>(fn: (tx: Tx, changes: MapChanges) => Promise<T>): Promise<T> {
  const changes = new MapChanges();
  const result = await prisma.$transaction(async (tx) => {
    const value = await fn(tx, changes);
    await saveReveals(tx, changes);
    return value;
  });
  // 動作已經成功了，通知送失敗的話記下來就好，不要讓整個請求變成失敗
  await publishMapChanges(changes).catch((err) => console.error("送出地圖變化失敗", err));
  return result;
}

/** GET /map/cells：從這個玩家的隊伍看出去，地圖長什麼樣子（還沒開視野的格子看不到是誰的） */
export async function getMapCellsFor(playerId: string) {
  const player = await prisma.player.findUnique({ where: { id: playerId }, select: { teamId: true } });
  if (!player) throw new AppError(404, "NOT_FOUND", "找不到這個玩家");
  const [cells, revealed] = await Promise.all([
    prisma.gridCell.findMany({
      select: { id: true, row: true, col: true, centerLat: true, centerLng: true, name: true, ownerTeamId: true, shieldUntil: true },
      orderBy: [{ row: "asc" }, { col: "asc" }],
    }),
    prisma.revealedCell.findMany({ where: { teamId: player.teamId }, select: { cellId: true } }),
  ]);
  const seen = new Set(revealed.map((r) => r.cellId));
  return cells.filter((c) => campusMap.cellIds.has(c.id)).map((c) => cellView(c, seen.has(c.id)));
}

/** GET /map/score：每隊現在佔了幾格 */
export async function getScore() {
  const [teams, owned] = await Promise.all([
    prisma.team.findMany({ orderBy: { id: "asc" } }),
    prisma.gridCell.groupBy({ by: ["ownerTeamId"], where: { ownerTeamId: { not: null } }, _count: { _all: true } }),
  ]);
  const cellsOf = new Map(owned.map((o) => [o.ownerTeamId, o._count._all]));
  return {
    totalCells: campusMap.cellIds.size,
    teams: teams.map((t) => ({ ...t, cells: cellsOf.get(t.id) ?? 0 })),
  };
}

/**
 * GET /map/leaderboard：排行榜
 * 比的是「你塗的格子現在還有幾格是你的」（被別隊搶走就不算），
 * 一樣多的話再比這一局總共塗過幾次
 */
export async function getLeaderboard(limit = 10) {
  const round = await openRound();
  const [holding, claims] = await Promise.all([
    prisma.gridCell.groupBy({
      by: ["claimedById"],
      where: { claimedById: { not: null }, ownerTeamId: { not: null } },
      _count: { _all: true },
    }),
    prisma.claimEvent.groupBy({
      by: ["playerId"],
      where: round ? { createdAt: { gte: round.startedAt } } : {}, // 只算這一局的
      _count: { _all: true },
    }),
  ]);
  const holdingOf = new Map(holding.map((h) => [h.claimedById, h._count._all]));
  const claimsOf = new Map(claims.map((c) => [c.playerId, c._count._all]));
  const ids = [...new Set([...claimsOf.keys(), ...holding.flatMap((h) => h.claimedById ?? [])])];
  const players = await prisma.player.findMany({
    where: { id: { in: ids } },
    select: { id: true, nickname: true, teamId: true },
  });
  return players
    .map((p) => ({ nickname: p.nickname, teamId: p.teamId, cells: holdingOf.get(p.id) ?? 0, claims: claimsOf.get(p.id) ?? 0 }))
    .sort((a, b) => b.cells - a.cells || b.claims - a.claims)
    .slice(0, limit);
}

/**
 * 把這些格子鎖住，一直到 transaction 結束，照 id 排好再鎖
 *
 * 為什麼是 FOR NO KEY UPDATE 而不是比較常見的 FOR UPDATE：
 * 兩個都會擋住別人同時改這幾格，但 FOR UPDATE 管太多，
 * 連「別的表檢查這格存不存在」都會擋（寫視野、寫佔領紀錄的時候資料庫都會檢查）
 * 結果同隊兩個人在附近同時動作就互相卡死。這個是壓力測試真的抓到過的
 */
export async function lockCells(tx: Tx, cellIds: string[]): Promise<void> {
  if (cellIds.length === 0) return;
  await tx.$queryRaw`SELECT id FROM "GridCell" WHERE id IN (${Prisma.join(cellIds)}) ORDER BY id FOR NO KEY UPDATE`;
}

/**
 * 把這些格子塗成 teamId 的顏色，回傳真的有塗到的格子
 * 不能塗的會自己跳過：本來就是自己隊的、有護盾的（除非 breakShield）、還在冷卻的、不在校園裡的
 */
export async function claimCells(
  tx: Tx,
  changes: MapChanges,
  args: { playerId: string; teamId: string; cellIds: string[]; now: Date; breakShield?: boolean; castId?: string },
): Promise<string[]> {
  const { playerId, teamId, now } = args;
  const cellIds = onlyCampus(args.cellIds, campusMap);
  await lockCells(tx, cellIds);
  const cells = await tx.gridCell.findMany({ where: { id: { in: cellIds } } });
  const rules = { cooldownSec: config.game.cellCooldownSec, breakShield: args.breakShield };
  const claimed = cells.filter((c) => claimBlock(c, teamId, now, rules) === null).map((c) => c.id);
  if (claimed.length === 0) return [];

  await tx.gridCell.updateMany({
    where: { id: { in: claimed } },
    data: { ownerTeamId: teamId, claimedById: playerId, claimedAt: now, shieldUntil: null },
  });
  await tx.claimEvent.createMany({
    data: claimed.map((cellId) => ({ cellId, playerId, teamId, castId: args.castId, createdAt: now })),
  });
  changes.addChanged(claimed);

  // 塗到的格子自己隊一定看得到；塗到的格子裡有高塔的話，高塔周圍也一起開
  changes.reveal(teamId, claimed);
  const towers = await tx.landmark.findMany({ where: { type: "TOWER", cellId: { in: claimed } } });
  for (const t of towers) {
    changes.reveal(teamId, revealAround(toLocal(t, config.campus), t.revealRadius ?? 0, config.campus));
  }
  return claimed;
}

/** 幫 teamId 自己隊的格子加護盾，加到 until 這個時間。回傳有加到的格子 */
export async function shieldCells(
  tx: Tx,
  changes: MapChanges,
  teamId: string,
  cellIds: string[],
  until: Date,
): Promise<string[]> {
  const campusIds = onlyCampus(cellIds, campusMap);
  await lockCells(tx, campusIds);
  const cells = await tx.gridCell.findMany({ where: { id: { in: campusIds } } });
  const shielded = cells.filter((c) => canShield(c, teamId, until)).map((c) => c.id);
  if (shielded.length === 0) return [];
  await tx.gridCell.updateMany({ where: { id: { in: shielded } }, data: { shieldUntil: until } });
  changes.addChanged(shielded);
  return shielded;
}

// 把要開的視野一次寫進資料庫：只留校園裡的、排好順序再寫
// 已經看過的格子會被 skipDuplicates 跳過，所以寫進去的那些就是「第一次看到」的
async function saveReveals(tx: Tx, changes: MapChanges): Promise<void> {
  const teams = [...changes.toReveal.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [teamId, set] of teams) {
    const cellIds = onlyCampus(set, campusMap).sort();
    if (cellIds.length === 0) continue;
    const created = await tx.revealedCell.createManyAndReturn({
      data: cellIds.map((cellId) => ({ teamId, cellId })),
      skipDuplicates: true,
      select: { cellId: true },
    });
    changes.revealed.set(teamId, new Set(created.map((r) => r.cellId)));
  }
}

// 通知前端：
// - 剛開視野的格子送 cells:revealed 給那一隊
// - 顏色有變的格子送 cells:updated，但只送給看得到那格的隊伍，在迷霧裡的別隊收不到
async function publishMapChanges(changes: MapChanges): Promise<void> {
  const revealedIds = [...changes.revealed.values()].flatMap((set) => [...set]);
  const ids = [...new Set([...changes.changed, ...revealedIds])];
  if (ids.length === 0) return;

  // 送出去之前再讀一次資料庫，送的一定是最新的樣子
  const cells = await prisma.gridCell.findMany({
    where: { id: { in: ids } },
    select: { id: true, ownerTeamId: true, shieldUntil: true },
  });
  const byId = new Map(cells.map((c) => [c.id, c]));
  const pick = (cellIds: Iterable<string>) => [...cellIds].flatMap((id) => byId.get(id) ?? []);
  const messages: Outgoing[] = [];

  for (const [teamId, cellIds] of changes.revealed) {
    if (cellIds.size > 0) messages.push({ to: { team: teamId }, event: "cells:revealed", payload: { cells: pick(cellIds) } });
  }

  if (changes.changed.size > 0) {
    const seen = await prisma.revealedCell.findMany({
      where: { cellId: { in: [...changes.changed] } },
      select: { teamId: true, cellId: true },
    });
    const byTeam = new Map<string, string[]>();
    for (const s of seen) {
      if (changes.revealed.get(s.teamId)?.has(s.cellId)) continue; // 剛開視野的已經在 cells:revealed 裡送過了
      byTeam.set(s.teamId, [...(byTeam.get(s.teamId) ?? []), s.cellId]);
    }
    for (const [teamId, cellIds] of byTeam) {
      messages.push({ to: { team: teamId }, event: "cells:updated", payload: { cells: pick(cellIds) } });
    }
  }

  publish(messages);
}

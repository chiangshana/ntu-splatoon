/**
 * 地標：列出地標（神廟要自己找到才會出現）、在補給點補墨水、找神廟
 *
 * 地標放在哪裡在 prisma/landmarks.ts 改，補給點補多少在 config.ts 改
 */
import { config } from "../config";
import { prisma, type Tx } from "../db";
import { distanceMeters, type LatLng } from "../domain/geo";
import { AppError } from "../lib/errors";
import { grantItem } from "./inventory.service";
import { freshPosition, lockPlayer } from "./player.service";

/** GET /map/landmarks：所有地標，但藏起來的神廟只給已經找到的人看 */
export async function listLandmarks(playerId: string) {
  const [landmarks, visits] = await Promise.all([
    prisma.landmark.findMany({ orderBy: { name: "asc" } }),
    prisma.landmarkVisit.findMany({ where: { playerId }, select: { landmarkId: true } }),
  ]);
  const visited = new Set(visits.map((v) => v.landmarkId));
  return landmarks.filter((l) => !l.hidden || visited.has(l.id));
}

/** POST /landmarks/:id/supply：在補給點補墨水。要人在附近，補完要等冷卻才能再補 */
export async function useSupply(playerId: string, landmarkId: string, now = new Date()) {
  return prisma.$transaction(async (tx) => {
    const player = await lockPlayer(tx, playerId, now);
    const spot = await tx.landmark.findUnique({ where: { id: landmarkId } });
    if (!spot || spot.type !== "SUPPLY" || !spot.supplyKind) {
      throw new AppError(404, "NOT_FOUND", "找不到這個補給點");
    }
    if (distanceMeters(freshPosition(player, now), spot) > config.game.supplyReachMeters) {
      throw new AppError(409, "TOO_FAR", "離補給點太遠了");
    }

    const rule = config.game.supply[spot.supplyKind];
    const key = { playerId_landmarkId: { playerId, landmarkId } };
    const visit = await tx.landmarkVisit.findUnique({ where: key });
    const readyAt = visit && new Date(visit.lastUseAt.getTime() + rule.cooldownSec * 1000);
    if (readyAt && readyAt > now) throw new AppError(409, "COOLDOWN", "這個補給點還在冷卻", { readyAt });

    // 補到滿為止，不會超過上限
    const added = Math.min(rule.ink, config.game.maxInk - player.ink);
    if (added <= 0) throw new AppError(409, "INK_FULL", "墨水已經是滿的");
    const { ink } = await tx.player.update({ where: { id: playerId }, data: { ink: { increment: added } } });
    await tx.landmarkVisit.upsert({
      where: key,
      create: { playerId, landmarkId, firstVisitAt: now, lastUseAt: now },
      update: { lastUseAt: now },
    });
    return { added, ink, readyAt: new Date(now.getTime() + rule.cooldownSec * 1000) };
  });
}

/**
 * 走到還沒找過的神廟附近，就算找到了，送道具，每人每間只能領一次
 * 叫這個之前要先 lockPlayer（location.service 有做），
 * 不然同一個人同時送兩次位置，可能兩次都覺得「還沒領過」，就領到兩份
 */
export async function discoverShrines(tx: Tx, playerId: string, pos: LatLng, now: Date) {
  const shrines = await tx.landmark.findMany({ where: { type: "SHRINE", visits: { none: { playerId } } } });
  const found = shrines.filter((s) => distanceMeters(s, pos) <= (s.radiusMeters ?? 0));
  for (const s of found) {
    await tx.landmarkVisit.create({ data: { playerId, landmarkId: s.id, firstVisitAt: now, lastUseAt: now } });
    if (s.rewardItemCode) await grantItem(tx, playerId, s.rewardItemCode, 1);
  }
  return found.map((s) => ({ landmarkId: s.id, name: s.name, itemCode: s.rewardItemCode }));
}

/**
 * 放技能
 *
 * 流程：檢查能不能放（在不在校園、方向距離對不對、冷卻好了沒、墨水夠不夠）
 * → 扣墨水 → 塗色或加護盾 → 通知看得到的人播特效
 *
 * 技能的數值（射程、冷卻、墨水）在 domain/abilities.ts 改
 */
import { campusMap } from "../campus";
import { config } from "../config";
import { prisma } from "../db";
import { ABILITIES, ABILITY_IDS, planCast, type AbilityId } from "../domain/abilities";
import { campusCellAt, onlyCampus } from "../domain/campus";
import { toLocal, type LocalPoint } from "../domain/geo";
import { publish } from "../events";
import { AppError } from "../lib/errors";
import { freshPosition, lockPlayer } from "./player.service";
import { claimCells, shieldCells, withMapChanges } from "./territory.service";

const CAST_REFUSAL_TEXT = {
  BAD_DIRECTION: "方向不對",
  TOO_CLOSE: "太近了，不能放",
} as const;

/** 前端送來的：放哪一招、往哪個方向、多遠 */
export interface CastInput {
  ability: AbilityId;
  direction: LocalPoint;
  distance: number;
}

/** 廣播給大家的 ability:cast。前端收到之後，拿這些資料叫那個 repo 的 cast(origin, direction, distance) 播特效 */
export interface CastBroadcast {
  castId: string;
  playerId: string;
  teamId: string;
  ability: AbilityId;
  origin: LocalPoint;
  direction: LocalPoint;
  distance: number;
  cellIds: string[];
}

/** GET /abilities：技能表，再加上這個玩家每一招什麼時候可以再放（readyAt，沒在冷卻就是 null） */
export async function listAbilities(playerId: string, now = new Date()) {
  const last = await prisma.abilityCast.groupBy({ by: ["abilityId"], where: { playerId }, _max: { createdAt: true } });
  const lastAt = new Map(last.map((l) => [l.abilityId, l._max.createdAt]));
  return ABILITY_IDS.map((id) => {
    const def = ABILITIES[id];
    const at = lastAt.get(id);
    const readyAt = at ? new Date(at.getTime() + def.cooldownSec * 1000) : null;
    return { ...def, readyAt: readyAt && readyAt > now ? readyAt : null };
  });
}

export async function castAbility(playerId: string, input: CastInput, now = new Date()) {
  const def = ABILITIES[input.ability];
  const g = config.campus;

  const done = await withMapChanges(async (tx, changes) => {
    const player = await lockPlayer(tx, playerId, now);
    // 從哪裡放，用後端記的位置，不管前端傳什麼
    // 不然有人改一下送出去的資料，就可以人在宿舍、技能在總圖放
    const origin = toLocal(freshPosition(player, now), g);
    const originCell = campusCellAt(origin, campusMap);
    if (!originCell) throw new AppError(409, "OUTSIDE_CAMPUS", "要在校園裡才能放技能");

    const plan = planCast(def, origin, input.direction, input.distance, g);
    if (!plan.ok) throw new AppError(400, plan.reason, CAST_REFUSAL_TEXT[plan.reason]);
    // 打到校園外面的部分不算
    const cellIds = onlyCampus(plan.cellIds, campusMap);

    // 冷卻：找這個人上一次放這招是什麼時候
    const last = await tx.abilityCast.findFirst({
      where: { playerId, abilityId: def.id },
      orderBy: { createdAt: "desc" },
    });
    const readyAt = last && new Date(last.createdAt.getTime() + def.cooldownSec * 1000);
    if (readyAt && readyAt > now) throw new AppError(409, "COOLDOWN", "技能還在冷卻", { readyAt });
    if (player.ink < def.inkCost) throw new AppError(409, "NOT_ENOUGH_INK", "墨水不夠");

    // 記一筆「誰在什麼時候放了什麼」，下次算冷卻就是看這個
    const cast = await tx.abilityCast.create({
      data: {
        playerId,
        abilityId: def.id,
        originX: origin.x,
        originZ: origin.z,
        dirX: plan.direction.x,
        dirZ: plan.direction.z,
        distance: plan.distance,
        createdAt: now,
      },
    });
    const { ink } = await tx.player.update({ where: { id: playerId }, data: { ink: { decrement: def.inkCost } } });

    // 塗色的技能就塗，冰川王冠就是加護盾
    const affected =
      def.effect.kind === "PAINT"
        ? await claimCells(tx, changes, {
            playerId,
            teamId: player.teamId,
            cellIds,
            now,
            breakShield: def.effect.breakShield,
            castId: cast.id,
          })
        : await shieldCells(tx, changes, player.teamId, cellIds, new Date(now.getTime() + def.effect.durationSec * 1000));
    // 技能打到的地方，自己隊都看得到
    changes.reveal(player.teamId, cellIds);

    const broadcast: CastBroadcast = {
      castId: cast.id,
      playerId,
      teamId: player.teamId,
      ability: def.id,
      origin,
      direction: plan.direction,
      distance: plan.distance,
      cellIds,
    };
    return { broadcast, originCellId: originCell.id, affected, ink };
  });

  // 技能已經放出去了，特效通知送失敗的話記下來就好，不要讓整個請求變成失敗
  await publishCast(done.broadcast, [done.originCellId, ...done.broadcast.cellIds]).catch((err) =>
    console.error("送出技能特效失敗", err),
  );

  return {
    castId: done.broadcast.castId,
    ability: def.id,
    cellIds: done.broadcast.cellIds, // 打到的格子
    affected: done.affected, // 真的有塗到（或加到護盾）的格子
    ink: done.ink,
    readyAt: new Date(now.getTime() + def.cooldownSec * 1000),
  };
}

// 特效只送給「看得到起點或打到的範圍」的隊伍，所以躲在迷霧裡放技能，別隊是看不到的
async function publishCast(payload: CastBroadcast, cellIds: string[]): Promise<void> {
  const seers = await prisma.revealedCell.findMany({
    where: { cellId: { in: cellIds } },
    select: { teamId: true },
    distinct: ["teamId"],
  });
  const teams = new Set([payload.teamId, ...seers.map((s) => s.teamId)]);
  publish([...teams].map((team) => ({ to: { team }, event: "ability:cast", payload })));
}

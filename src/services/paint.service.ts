/**
 * 3D 畫布（規格書 v1.1）：噴漆彈、拿整張畫布、算分數
 *
 * 規則（5 發塗滿、不能連打、保護期、洗漆）在 domain/paint.ts，這裡負責讀寫資料庫、上鎖、通知大家
 *
 * 噴一發（paint:shoot）的流程，照規格書 6.1：
 * 1. 落點要在台大校界裡（不然 OUTSIDE_CAMPUS）
 * 2. allowDemoFreePaint 是 false 的時候，要 60 秒內有 GPS 位置、落點在 45 公尺內（LOCATION_STALE、TOO_FAR）
 * 3. 墨水夠不夠、這種噴法是不是還在冷卻（NOT_ENOUGH_INK、COOLDOWN）
 * 4. 地上留一個水花（就算打到的建築被擋下來，水花還是照留）
 * 5. 打到的建築照規則塗一層（單發只算點到的那棟，水彈算周圍 35 公尺內的每一棟，軌跡不算建築）
 *    這局的大魔王（boss.service.ts）要塗比較多層，塗滿的時候加的分也比較多
 * 6. 扣墨水、重算分數，然後通知所有人 canvas:painted
 * 7. 看有沒有解鎖成就、完成這局的任務、做到新手教學的哪一步（progress.service.ts），完成任務會補墨水
 * 上面任何一步不過，整發都不算：不扣墨水、不留水花
 *
 * 建築每被打中一下都會記一筆 BuildingHit（被擋下來的不算），縮時回放、成就、任務都靠這個
 *
 * 每一局有自己的 roundId，建築跟水花都是記在那一局底下，所以下一局自然是一張白的畫布
 */
import { randomInt } from "node:crypto";
import { Prisma, type BuildingState, type InkSplatter, type PaintMode } from "@prisma/client";
import { buildingById, buildings, buildingsWithin, distanceToBuilding, type Building } from "../buildings";
import { campusMap } from "../campus";
import { config } from "../config";
import { prisma, type Tx } from "../db";
import { bossOf } from "../domain/bosses";
import { insideRings } from "../domain/campus";
import { distanceMeters, type LatLng } from "../domain/geo";
import { avatarOf } from "../domain/names";
import { blockMessage, isCaptured, paintBuilding, scoreTeams, type BlockReason, type SplatterPoints } from "../domain/paint";
import { publish } from "../events";
import { AppError } from "../lib/errors";
import { bossView, bossesOf } from "./boss.service";
import { freshPosition, isJoinableTeam, lockPlayer, sortTeams } from "./player.service";
import { afterShot } from "./progress.service";

type Db = Tx | typeof prisma;

export interface ShootInput extends LatLng {
  mode: PaintMode;
  buildingId?: string; // 點到的建築（單發、水彈才有用）
}

const rules = () => config.canvas3d;
const splatterPoints = (): SplatterPoints => ({
  SINGLE: rules().modes.SINGLE.points,
  BOMB: rules().modes.BOMB.points,
  TRAIL: rules().modes.TRAIL.points,
});

// 給前端看的樣子
function splatterView(s: InkSplatter) {
  return { id: s.id, playerId: s.playerId, teamId: s.teamId, lat: s.lat, lng: s.lng, mode: s.mode, seed: s.seed, createdAt: s.createdAt };
}

function buildingView(s: BuildingState) {
  return {
    buildingId: s.buildingId,
    name: buildingById(s.buildingId)?.name ?? s.buildingId,
    ownerTeamId: s.ownerTeamId,
    lastPaintedById: s.lastPaintedById,
    hp: s.hp,
    maxHp: s.maxHp,
    capturedAt: s.capturedAt,
    shieldUntil: s.shieldUntil,
  };
}

/** 前端要用的規則（射程、冷卻、墨水），跟 GET /map/canvas 一起給 */
export function publicRules() {
  const r = rules();
  return {
    allowDemoFreePaint: r.allowDemoFreePaint,
    maxShootMeters: r.maxShootMeters,
    bombRadiusMeters: r.bombRadiusMeters,
    buildingCooldownSec: r.buildingCooldownSec,
    forbidConsecutiveBuildingHit: r.forbidConsecutiveBuildingHit,
    maxActiveSplatters: r.maxActiveSplatters,
    modes: r.modes,
  };
}

/** 現在正在玩的那一局 */
function currentRound(db: Db) {
  return db.round.findFirst({ where: { endedAt: null }, orderBy: { id: "desc" } });
}

/**
 * 這一局每隊的分數：佔領幾棟（只算塗滿的）、水花幾個、總分
 * 塗滿一棟加的分照建築清冊的 bonusScore，這局的大魔王照那局存的
 * 現在的隊伍都會列出來；以前留下來的隊伍（舊的紅隊、藍隊）有分數才列
 */
export async function canvasScore(db: Db, roundId: number | null) {
  const teams = sortTeams(await db.team.findMany({ select: { id: true, name: true, color: true } }));
  const counts =
    roundId === null ? [] : await db.inkSplatter.groupBy({ by: ["teamId", "mode"], where: { roundId }, _count: { _all: true } });
  const painted =
    roundId === null
      ? []
      : await db.buildingState.findMany({
          where: { roundId, ownerTeamId: { not: null } },
          select: { buildingId: true, ownerTeamId: true, hp: true, maxHp: true },
        });
  const bosses = roundId === null ? [] : bossesOf(await db.round.findUnique({ where: { id: roundId }, select: { bosses: true } }));
  const captured = painted.filter(isCaptured).map((b) => ({
    ownerTeamId: b.ownerTeamId!,
    bonusScore: bossOf(bosses, b.buildingId)?.bonusScore ?? buildingById(b.buildingId)?.bonusScore ?? 5,
  }));
  const scored = scoreTeams(
    teams,
    counts.map((c) => ({ teamId: c.teamId, mode: c.mode, count: c._count._all })),
    captured,
    splatterPoints(),
  );
  return {
    teams: scored.filter((t) => isJoinableTeam(t.id) || t.points > 0 || t.splatters > 0),
    totalBuildings: buildings.length,
  };
}

/** GET /map/canvas：這一局有漆的建築、最新的水花、分數、大魔王，還有前端要用的規則。不用登入 */
export async function getCanvas() {
  const round = await currentRound(prisma);
  const roundId = round?.id ?? null;
  if (roundId === null) {
    return { roundId, buildings: [], splatters: [], score: await canvasScore(prisma, null), bosses: [], rules: publicRules() };
  }
  const states = await prisma.buildingState.findMany({ where: { roundId }, orderBy: { buildingId: "asc" } });
  const recent = await prisma.inkSplatter.findMany({
    where: { roundId },
    orderBy: { createdAt: "desc" },
    take: rules().maxActiveSplatters,
  });
  return {
    roundId,
    buildings: states.map(buildingView),
    splatters: recent.reverse().map(splatterView), // 舊的在前面，前端照順序畫，新的會疊在上面
    score: await canvasScore(prisma, roundId),
    bosses: bossesOf(round).map(bossView),
    rules: publicRules(),
  };
}

// 這一發會打到哪幾棟建築（照 id 排好，大家上鎖的順序才一樣，不會互相卡死）
function targetBuildings(mode: PaintMode, target: LatLng, aimed: Building | undefined): Building[] {
  if (mode === "TRAIL") return [];
  if (mode === "SINGLE") return aimed ? [aimed] : [];
  const near = buildingsWithin(target, rules().bombRadiusMeters);
  if (aimed && !near.some((b) => b.id === aimed.id)) near.push(aimed);
  return near.sort((a, b) => a.id.localeCompare(b.id));
}

/** 噴一發（Socket.IO 的 paint:shoot，或 POST /paint/shoot） */
export async function paintShoot(playerId: string, input: ShootInput, now = new Date()) {
  const r = rules();
  const mode = r.modes[input.mode];
  const target: LatLng = { lat: input.lat, lng: input.lng };

  // 1. 落點要在校園裡；有說打到哪棟的話，那棟要存在、落點也要在它附近
  if (!insideRings(target, campusMap.rings)) {
    throw new AppError(409, "OUTSIDE_CAMPUS", "這裡在台大校總區外喔！請在校園範圍內噴墨");
  }
  const aimed = input.buildingId && input.mode !== "TRAIL" ? buildingById(input.buildingId) : undefined;
  if (input.buildingId && input.mode !== "TRAIL" && !aimed) throw new AppError(400, "UNKNOWN_BUILDING", "沒有這棟建築");
  if (aimed && distanceToBuilding(target, aimed) > r.buildingHitSlackMeters) {
    throw new AppError(400, "NOT_ON_BUILDING", `落點離「${aimed.name}」太遠了，要點在建築上或旁邊`);
  }
  const targets = targetBuildings(input.mode, target, aimed);

  const done = await prisma.$transaction(async (tx) => {
    // 先鎖住自己（順便等結算、補上自己回復的墨水），同一個人連按才不會扣兩次
    const player = await lockPlayer(tx, playerId, now);
    const round = await currentRound(tx);
    if (!round) throw new AppError(409, "ROUND_CLOSED", "這局剛結束，等下一局開始再噴");

    // 2. 射程（室內測試模式不檢查）
    if (!r.allowDemoFreePaint) {
      const here = freshPosition(player, now);
      if (distanceMeters(here, target) > r.maxShootMeters) {
        throw new AppError(409, "TOO_FAR", `目標太遠了！請走到 ${r.maxShootMeters} 公尺內再發射`);
      }
    }

    // 3. 墨水、冷卻
    if (player.ink < mode.ink) throw new AppError(409, "NOT_ENOUGH_INK", "墨水不夠了！多走幾步路或去補給點補墨吧");
    const last = await tx.inkSplatter.findFirst({
      where: { playerId, mode: input.mode },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    if (last) {
      const readyAt = new Date(last.createdAt.getTime() + mode.cooldownSec * 1000);
      if (readyAt > now) throw new AppError(409, "COOLDOWN", "武器冷卻中，請稍候再發射", { readyAt });
    }

    // 4. 地上的水花，seed 是亂數種子，大家照同一個 seed 畫出一樣的形狀
    const splatter = await tx.inkSplatter.create({
      data: { roundId: round.id, playerId, teamId: player.teamId, lat: target.lat, lng: target.lng, mode: input.mode, seed: randomInt(0, 1_000_000), createdAt: now },
    });

    // 5. 建築：先確定每棟都有這一局的紀錄（大魔王照這局存的層數），再照 id 順序鎖住，然後一棟一棟照規則塗
    const bosses = bossesOf(round);
    let bossCaptured = false; // 這一發有沒有剛好把大魔王塗滿（成就用）
    const updatedBuildings: ReturnType<typeof buildingView>[] = [];
    const blockedBuildings: { buildingId: string; name: string; reason: BlockReason; message: string }[] = [];
    const hits: Prisma.BuildingHitCreateManyInput[] = []; // 戰報紀錄，最後一次寫進去
    if (targets.length > 0) {
      const ids = targets.map((b) => b.id);
      await tx.buildingState.createMany({
        data: targets.map((b) => ({ roundId: round.id, buildingId: b.id, maxHp: bossOf(bosses, b.id)?.maxHp ?? b.maxHp })),
        skipDuplicates: true,
      });
      await tx.$queryRaw`SELECT "buildingId" FROM "BuildingState" WHERE "roundId" = ${round.id} AND "buildingId" IN (${Prisma.join(ids)}) ORDER BY "buildingId" FOR NO KEY UPDATE`;
      const states = await tx.buildingState.findMany({ where: { roundId: round.id, buildingId: { in: ids } } });
      for (const b of targets) {
        const state = states.find((s) => s.buildingId === b.id)!;
        const outcome = paintBuilding(state, { playerId, teamId: player.teamId }, now, r);
        if (!outcome.ok) {
          blockedBuildings.push({ buildingId: b.id, name: b.name, reason: outcome.reason, message: blockMessage(outcome.reason, b.name) });
          continue;
        }
        const saved = await tx.buildingState.update({
          where: { roundId_buildingId: { roundId: round.id, buildingId: b.id } },
          data: {
            ownerTeamId: outcome.next.ownerTeamId,
            hp: outcome.next.hp,
            lastPaintedById: outcome.next.lastPaintedById,
            capturedAt: outcome.next.capturedAt,
          },
        });
        updatedBuildings.push(buildingView(saved));
        if (outcome.captured && bossOf(bosses, b.id)) bossCaptured = true;
        hits.push({
          roundId: round.id,
          buildingId: b.id,
          playerId,
          teamId: player.teamId,
          effect: outcome.effect,
          ownerTeamId: saved.ownerTeamId,
          hp: saved.hp,
          maxHp: saved.maxHp,
          captured: outcome.captured,
          createdAt: now,
        });
      }
      // 這裡建築還鎖著，所以同一棟被很多人同時打的時候，紀錄的編號一定照真的塗上去的順序
      if (hits.length > 0) await tx.buildingHit.createMany({ data: hits });
    }

    // 6. 扣墨水、算分數
    let ink = player.ink;
    if (mode.ink > 0) ink = (await tx.player.update({ where: { id: playerId }, data: { ink: { decrement: mode.ink } } })).ink;
    const score = await canvasScore(tx, round.id);

    // 7. 成就、本局任務、新手教學（完成任務會補墨水，所以 ink 用它回傳的）
    const progress = await afterShot(tx, { player, roundId: round.id, mode: input.mode, buildingsHit: updatedBuildings.length, bossCaptured, ink, now });
    return {
      roundId: round.id,
      nickname: player.nickname,
      avatar: avatarOf(player),
      teamId: player.teamId,
      ink: progress.ink,
      progress,
      cooldownUntil: new Date(now.getTime() + mode.cooldownSec * 1000),
      splatter: splatterView(splatter),
      updatedBuildings,
      blockedBuildings,
      score,
    };
  });

  // 全部成功才通知大家（被擋下來的建築只有自己需要知道，不用廣播）
  publish([
    {
      to: "all",
      event: "canvas:painted",
      payload: {
        roundId: done.roundId,
        playerId,
        nickname: done.nickname,
        avatar: done.avatar, // 噴的人的角色，大螢幕的動態用
        teamId: done.teamId,
        splatter: done.splatter,
        updatedBuildings: done.updatedBuildings,
        score: done.score,
      },
    },
    ...done.progress.events, // 解鎖成就、完成任務、新手教學（achievement:unlocked、mission:completed、tutorial:updated）
  ]);
  const { ink, cooldownUntil, splatter, updatedBuildings, blockedBuildings, score } = done;
  const { achievements, missions, tutorial, bonusInk } = done.progress;
  // achievements：這發解鎖的成就；missions：這發完成的任務；tutorial：這發做到的新手教學步驟
  // bonusInk：任務獎勵真的補了多少墨水（ink 已經算進去了）
  return { ink, cooldownUntil, splatter, updatedBuildings, blockedBuildings, score, achievements, missions, tutorial, bonusInk };
}

/**
 * 一局結束的時候用：每隊的分數，加上這局噴最多分的前三個人（3D 畫布的 MVP）
 * 個人的分數只算自己噴的水花，塗滿建築的加分算隊伍的
 */
export async function canvasRoundResult(tx: Tx, roundId: number) {
  const score = await canvasScore(tx, roundId);
  const perPlayer = await tx.inkSplatter.groupBy({ by: ["playerId", "mode"], where: { roundId }, _count: { _all: true } });
  const points = splatterPoints();
  const totals = new Map<string, { points: number; splatters: number }>();
  for (const row of perPlayer) {
    const t = totals.get(row.playerId) ?? { points: 0, splatters: 0 };
    t.points += row._count._all * points[row.mode];
    t.splatters += row._count._all;
    totals.set(row.playerId, t);
  }
  const top = [...totals.entries()].sort((a, b) => b[1].points - a[1].points).slice(0, 3);
  const players = await tx.player.findMany({
    where: { id: { in: top.map(([id]) => id) } },
    select: { id: true, nickname: true, teamId: true },
  });
  const byId = new Map(players.map((p) => [p.id, p]));
  const mvp = top.flatMap(([id, t]) => {
    const p = byId.get(id);
    return p ? [{ playerId: p.id, nickname: p.nickname, teamId: p.teamId, points: t.points, splatters: t.splatters }] : [];
  });
  return { teams: score.teams, mvp };
}

/**
 * 成就、本局任務、新手教學：什麼時候檢查、做到了通知誰
 *
 * 會在四個地方檢查：
 * - 噴完一發（paint.service.ts）：噴漆相關的成就、這局的任務、新手教學噴漆的那幾步
 * - 標記給隊友看（ping.service.ts）：新手教學的「叫隊友過來」
 * - 找到神廟（location.service.ts）：一局之內全部找到就解鎖「神廟獵人」
 * - 一局結束（round.service.ts）：MVP 第一名、贏的那隊有出力的人
 *
 * 清單、門檻在 domain/achievements.ts、domain/missions.ts、domain/tutorial.ts，這裡負責讀寫資料庫、發獎勵
 *
 * 解鎖成就、完成任務都會通知所有人（achievement:unlocked、mission:completed），
 * 大螢幕的動態就是收這兩個；玩家自己的畫面看到 playerId 是自己的就跳通知
 * 新手教學做到一步只通知自己（tutorial:updated），全部做完解鎖「新手畢業」，那個才通知所有人
 * 這些都要等整包動作成功才送，所以函式只回傳「要送什麼」，由呼叫的人在最後送出去
 */
import type { Player } from "@prisma/client";
import { config } from "../config";
import { prisma, type Tx } from "../db";
import { ACHIEVEMENTS, achievementById, earnedByPainting, type Achievement, type AchievementId, type CareerStats } from "../domain/achievements";
import { missionProgress, missionsForRound, newlyCompleted, type Mission, type RoundStats } from "../domain/missions";
import { avatarOf } from "../domain/names";
import type { PaintMode } from "../domain/paint";
import type { RoundResult } from "../domain/round";
import { allDone, stepsDone, tutorialSteps, type ShotHistory, type TutorialStep, type TutorialStepId } from "../domain/tutorial";
import type { Outgoing } from "../events";
import { AppError } from "../lib/errors";

type Db = Tx | typeof prisma;
type Who = Pick<Player, "id" | "nickname" | "teamId" | "avatar">;

const missionRules = () => config.canvas3d.missions;
const walking = () => !config.canvas3d.allowDemoFreePaint; // 真的拿手機走路玩（不是在教室點地圖）

/** 第 roundId 局的任務（教室裡點地圖玩的時候不會抽到要走路的） */
export function roundMissions(roundId: number): Mission[] {
  return missionsForRound(roundId, { count: missionRules().perRound, walking: !config.canvas3d.allowDemoFreePaint });
}

// 給前端看的樣子
function achievementView(a: Achievement) {
  return { id: a.id, emoji: a.emoji, name: a.name, description: a.description };
}

function tutorialView(t: TutorialStep) {
  return { id: t.id, emoji: t.emoji, title: t.title, text: t.text };
}

function missionView(m: Mission) {
  return { id: m.id, text: m.text, target: m.target, rewardInk: missionRules().rewardInk };
}

function unlockedEvent(who: Who, a: Achievement, at: Date): Outgoing {
  return {
    to: "all",
    event: "achievement:unlocked",
    payload: { playerId: who.id, nickname: who.nickname, teamId: who.teamId, avatar: avatarOf(who), achievement: achievementView(a), unlockedAt: at },
  };
}

/**
 * 解鎖成就（可以一次給很多人）。已經有的會跳過，回傳真的是這次才解鎖的
 * grants：玩家 id → 要給他哪些成就
 */
async function unlock(tx: Tx, grants: Map<string, AchievementId[]>, now: Date) {
  const ids = [...grants.keys()];
  if (ids.length === 0) return [];
  const had = await tx.playerAchievement.findMany({ where: { playerId: { in: ids } }, select: { playerId: true, achievementId: true } });
  const have = new Set(had.map((h) => `${h.playerId}/${h.achievementId}`));
  const fresh = [...grants].flatMap(([playerId, list]) =>
    [...new Set(list)].filter((a) => !have.has(`${playerId}/${a}`)).map((achievementId) => ({ playerId, achievementId })),
  );
  if (fresh.length === 0) return [];
  await tx.playerAchievement.createMany({ data: fresh.map((f) => ({ ...f, unlockedAt: now })), skipDuplicates: true });
  return fresh.flatMap((f) => {
    const a = achievementById(f.achievementId);
    return a ? [{ playerId: f.playerId, achievement: a }] : [];
  });
}

/**
 * 這個人累計的數字（每一局加起來）跟這一局的數字，成就跟任務都看這些
 * 兩張表各數一次就好（FILTER 是「只數符合條件的」，一次可以數好幾種）
 */
async function playerStats(db: Db, playerId: string, roundId: number): Promise<{ career: CareerStats; round: RoundStats; history: ShotHistory }> {
  const [s] = await db.$queryRaw<{ splatters: number; trails: number; bombs: number; roundSplatters: number; roundBombs: number; roundTrails: number }[]>`
    SELECT count(*)::int AS "splatters",
           count(*) FILTER (WHERE "mode" = 'TRAIL')::int AS "trails",
           count(*) FILTER (WHERE "mode" = 'BOMB')::int AS "bombs",
           count(*) FILTER (WHERE "roundId" = ${roundId})::int AS "roundSplatters",
           count(*) FILTER (WHERE "roundId" = ${roundId} AND "mode" = 'BOMB')::int AS "roundBombs",
           count(*) FILTER (WHERE "roundId" = ${roundId} AND "mode" = 'TRAIL')::int AS "roundTrails"
    FROM "InkSplatter" WHERE "playerId" = ${playerId}`;
  const [h] = await db.$queryRaw<{ buildings: number; captures: number; clears: number; roundBuildings: number; roundCaptures: number; roundWashes: number }[]>`
    SELECT count(DISTINCT "buildingId")::int AS "buildings",
           count(*) FILTER (WHERE "captured")::int AS "captures",
           count(*) FILTER (WHERE "effect" = 'WASH' AND "ownerTeamId" IS NULL)::int AS "clears",
           count(DISTINCT "buildingId") FILTER (WHERE "roundId" = ${roundId})::int AS "roundBuildings",
           count(*) FILTER (WHERE "roundId" = ${roundId} AND "captured")::int AS "roundCaptures",
           count(*) FILTER (WHERE "roundId" = ${roundId} AND "effect" = 'WASH')::int AS "roundWashes"
    FROM "BuildingHit" WHERE "playerId" = ${playerId}`;
  return {
    career: { splatters: s.splatters, trails: s.trails, captures: h.captures, clears: h.clears, buildings: h.buildings },
    round: {
      splatters: s.roundSplatters,
      bombs: s.roundBombs,
      trails: s.roundTrails,
      buildings: h.roundBuildings,
      captures: h.roundCaptures,
      washes: h.roundWashes,
    },
    history: { buildings: h.buildings, bombs: s.bombs, trails: s.trails },
  };
}

/**
 * 新手教學：把 ids 這幾步記成做到了（已經做到的會跳過）
 * 這次有新做到的就通知自己（tutorial:updated）；要教的每一步都做到了，就解鎖「新手畢業」
 * 呼叫的人要先鎖住這個玩家（lockPlayer），同一個人同時噴漆又標記的時候，才不會兩邊都以為自己不是最後一步、漏發畢業
 */
async function markTutorial(tx: Tx, who: Who, ids: TutorialStepId[], now: Date) {
  const steps = tutorialSteps(walking());
  const had = await tx.tutorialStep.findMany({ where: { playerId: who.id }, select: { stepId: true } });
  const done = new Set(had.map((h) => h.stepId));
  const fresh = steps.filter((st) => ids.includes(st.id) && !done.has(st.id));
  if (fresh.length === 0) return { steps: [] as TutorialStep[], unlocked: [] as Achievement[], events: [] as Outgoing[] };
  await tx.tutorialStep.createMany({ data: fresh.map((st) => ({ playerId: who.id, stepId: st.id, doneAt: now })), skipDuplicates: true });
  for (const st of fresh) done.add(st.id);
  const finished = allDone(done, walking());
  const unlocked = finished ? (await unlock(tx, new Map<string, AchievementId[]>([[who.id, ["graduate"]]]), now)).map((u) => u.achievement) : [];
  const events: Outgoing[] = [
    {
      to: { player: who.id },
      event: "tutorial:updated",
      payload: { steps: fresh.map(tutorialView), done: steps.filter((st) => done.has(st.id)).length, total: steps.length, finished },
    },
    ...unlocked.map((a) => unlockedEvent(who, a, now)),
  ];
  return { steps: fresh, unlocked, events };
}

/**
 * 噴完一發之後（paint.service.ts 在同一包動作裡叫這個，水花跟建築紀錄都已經寫進去了）
 * 看有沒有新的成就、這局的任務有沒有完成。完成任務會補墨水，但不會超過上限
 * ink 是扣完這發之後的墨水，回傳的 ink 是補完獎勵之後的
 */
export async function afterShot(
  tx: Tx,
  input: { player: Who; roundId: number; mode: PaintMode; buildingsHit: number; bossCaptured: boolean; ink: number; now: Date },
) {
  const { player, roundId, now } = input;
  const stats = await playerStats(tx, player.id, roundId);

  const unlocked = await unlock(tx, new Map<string, AchievementId[]>([[player.id, earnedByPainting(stats.career, { mode: input.mode, buildingsHit: input.buildingsHit, bossCaptured: input.bossCaptured })]]), now);
  const tutorial = await markTutorial(tx, player, stepsDone(stats.history), now);

  const done = await tx.missionDone.findMany({ where: { roundId, playerId: player.id }, select: { missionId: true } });
  const completed = newlyCompleted(roundMissions(roundId), stats.round, new Set(done.map((d) => d.missionId)));
  let ink = input.ink;
  let bonusInk = 0;
  if (completed.length > 0) {
    await tx.missionDone.createMany({
      data: completed.map((m) => ({ roundId, playerId: player.id, missionId: m.id, completedAt: now })),
      skipDuplicates: true,
    });
    // 獎勵補到滿為止，滿了就補不到那麼多（bonusInk 是真的補了多少）
    bonusInk = Math.max(0, Math.min(config.game.maxInk - ink, completed.length * missionRules().rewardInk));
    if (bonusInk > 0) ink = (await tx.player.update({ where: { id: player.id }, data: { ink: { increment: bonusInk } } })).ink;
  }

  const events: Outgoing[] = [
    ...unlocked.map((u) => unlockedEvent(player, u.achievement, now)),
    ...tutorial.events,
    ...completed.map((m) => ({
      to: "all" as const,
      event: "mission:completed",
      payload: { roundId, playerId: player.id, nickname: player.nickname, teamId: player.teamId, avatar: avatarOf(player), mission: missionView(m) },
    })),
  ];
  return {
    achievements: [...unlocked.map((u) => u.achievement), ...tutorial.unlocked].map(achievementView),
    missions: completed.map(missionView),
    tutorial: tutorial.steps.map(tutorialView),
    bonusInk,
    ink,
    events,
  };
}

/** 標記給隊友看之後（ping.service.ts 鎖好這個玩家之後叫這個）：新手教學的「叫隊友過來」 */
export async function afterPing(tx: Tx, player: Who, now: Date): Promise<Outgoing[]> {
  return (await markTutorial(tx, player, ["ping"], now)).events;
}

/** 找到神廟之後（location.service.ts 在同一包動作裡叫這個）：這局全部的神廟都找到了，就解鎖「神廟獵人」 */
export async function afterShrines(tx: Tx, player: Who, now: Date): Promise<Outgoing[]> {
  const total = await tx.landmark.count({ where: { type: "SHRINE" } });
  if (total === 0) return [];
  // 神廟的紀錄每局結束都會清掉，所以數到的就是這一局找到的
  const found = await tx.landmarkVisit.count({ where: { playerId: player.id, landmark: { type: "SHRINE" } } });
  if (found < total) return [];
  const unlocked = await unlock(tx, new Map<string, AchievementId[]>([[player.id, ["shrine_hunter"]]]), now);
  return unlocked.map((u) => unlockedEvent(player, u.achievement, now));
}

/**
 * 一局結算的時候（round.service.ts 在結算的那包動作裡叫這個）
 * - MVP 第一名：「本局 MVP」
 * - 贏的那隊、這局有噴過漆的人：「勝利的滋味」
 * 只看 3D 畫布的局（decidedBy 是 points），只玩 2D 的局不算
 */
export async function afterRound(tx: Tx, roundId: number, result: RoundResult, now: Date): Promise<Outgoing[]> {
  if (result.decidedBy !== "points") return [];
  const grants = new Map<string, AchievementId[]>();
  const give = (playerId: string, id: AchievementId) => grants.set(playerId, [...(grants.get(playerId) ?? []), id]);

  const mvp = result.canvasMvp[0]?.playerId;
  if (mvp) give(mvp, "mvp");
  if (result.winnerTeamId) {
    const helped = await tx.inkSplatter.groupBy({ by: ["playerId"], where: { roundId, teamId: result.winnerTeamId } });
    for (const h of helped) give(h.playerId, "winner");
  }

  const unlocked = await unlock(tx, grants, now);
  if (unlocked.length === 0) return [];
  const players = await tx.player.findMany({
    where: { id: { in: [...new Set(unlocked.map((u) => u.playerId))] } },
    select: { id: true, nickname: true, teamId: true, avatar: true },
  });
  const byId = new Map(players.map((p) => [p.id, p]));
  return unlocked.flatMap((u) => {
    const who = byId.get(u.playerId);
    return who ? [unlockedEvent(who, u.achievement, now)] : [];
  });
}

/** GET /achievements：所有成就（不用登入） */
export function listAchievements() {
  return ACHIEVEMENTS.map(achievementView);
}

/** GET /missions：這一局的任務，還有每個任務有幾個人完成了（不用登入，大螢幕用） */
export async function getRoundMissions() {
  const round = await prisma.round.findFirst({ where: { endedAt: null }, orderBy: { id: "desc" } });
  if (!round) return { roundId: null, missions: [] };
  const counts = await prisma.missionDone.groupBy({ by: ["missionId"], where: { roundId: round.id }, _count: { _all: true } });
  const doneBy = new Map(counts.map((c) => [c.missionId, c._count._all]));
  return {
    roundId: round.id,
    missions: roundMissions(round.id).map((m) => ({ ...missionView(m), completedBy: doneBy.get(m.id) ?? 0 })),
  };
}

/**
 * GET /players/me/progress：自己的成就（全部列出來，沒解鎖的 unlockedAt 是 null）、這局任務的進度、新手教學做到哪
 * tutorial.hidden 是他有沒有把教學收起來（PATCH /players/me 送 tutorialHidden 改）
 * tutorial.finishedAt 是解鎖「新手畢業」的時間，還沒畢業是 null
 */
export async function getMyProgress(playerId: string) {
  const player = await prisma.player.findUnique({ where: { id: playerId }, select: { id: true, tutorialHidden: true } });
  if (!player) throw new AppError(401, "UNAUTHORIZED", "找不到這個玩家，請重新登入");
  const unlocked = await prisma.playerAchievement.findMany({ where: { playerId } });
  const when = new Map(unlocked.map((u) => [u.achievementId, u.unlockedAt]));
  const achievements = ACHIEVEMENTS.map((a) => ({ ...achievementView(a), unlockedAt: when.get(a.id) ?? null }));

  const stepRows = await prisma.tutorialStep.findMany({ where: { playerId } });
  const stepAt = new Map(stepRows.map((r) => [r.stepId, r.doneAt]));
  const steps = tutorialSteps(walking()).map((st) => ({ ...tutorialView(st), doneAt: stepAt.get(st.id) ?? null }));
  const tutorial = {
    hidden: player.tutorialHidden,
    steps,
    done: steps.filter((st) => st.doneAt).length,
    total: steps.length,
    finishedAt: when.get("graduate") ?? null,
  };

  const round = await prisma.round.findFirst({ where: { endedAt: null }, orderBy: { id: "desc" } });
  if (!round) return { achievements, tutorial, roundId: null, missions: [] };
  const stats = await playerStats(prisma, playerId, round.id);
  const done = await prisma.missionDone.findMany({ where: { roundId: round.id, playerId } });
  const doneAt = new Map(done.map((d) => [d.missionId, d.completedAt]));
  return {
    achievements,
    tutorial,
    roundId: round.id,
    missions: roundMissions(round.id).map((m) => ({
      ...missionView(m),
      progress: missionProgress(m, stats.round),
      completedAt: doneAt.get(m.id) ?? null,
    })),
  };
}

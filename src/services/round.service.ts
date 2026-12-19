/**
 * 一局的開始跟結束
 *
 * 後端開著的時候，每 2 秒會看一次這局時間到了沒（startRoundClock，server.ts 一開機就會叫它）
 * 時間到了、或是主持人按了「結束這一局」，就會跑 endRound，它會：
 *   1. 記下這局的結果：每隊幾格、3D 畫布的分數、誰贏、MVP 前三名
 *      （有人在 3D 畫布上得分就比 3D 的總分，不然照以前比格子數，見 domain/round.ts）
 *      順便發成就：MVP 第一名、贏的那隊有出力的人（見 progress.service.ts）
 *   2. 地圖清空：格子變回沒人的、迷霧回來、神廟重新藏起來、補給點的冷卻歸零
 *      3D 畫布不用清：建築跟水花都記在這一局的 roundId 底下，下一局自然是白的，舊的留著當戰報
 *   3. 每個人的墨水補滿、背包清空、還沒回覆的交易直接取消
 *   4. 馬上開下一局（順便挑好下一局的大魔王，見 boss.service.ts），隊伍標記全部清掉，然後通知所有人（Socket.IO 的 round:ended）
 * 帳號、技能冷卻、最後的位置不會動
 *
 * 一局多久在 config.ts 的 roundMinutes 改
 */
import { Prisma, type Round } from "@prisma/client";
import { config } from "../config";
import { prisma, type Tx } from "../db";
import type { BossPick } from "../domain/bosses";
import { decideRoundWinner, roundEndsAt, type RoundResult } from "../domain/round";
import { publish } from "../events";
import { bossStandings, bossView, bossesOf, checkBossIds, nextBosses } from "./boss.service";
import { canvasRoundResult } from "./paint.service";
import { clearAllPings } from "./ping.service";
import { isJoinableTeam } from "./player.service";
import { afterRound } from "./progress.service";

// 「回合鎖」的編號，隨便挑一個不會跟別的撞到的數字就好（這個是台大在 OSM 上的編號）
const ROUND_LOCK = 4007738;

/**
 * 結算的時候不能有人同時在塗色，不然可能清到一半又被塗上去
 * 所以每個會動到遊戲的動作，一開始都要先叫這個（lockPlayer 裡面有叫）
 *
 * 原理是 PostgreSQL 的 advisory lock，可以想成一扇門：
 * 平常大家拿「共用」的通行證，很多人可以同時進去，不會互相擋
 * 結算的時候拿「獨佔」的，要等裡面的人都出來才進得去，它在裡面的時候其他人都要在門口等
 * 通行證會在 transaction 結束的時候自己還回去，不用手動放
 */
export async function waitIfRoundEnding(tx: Tx): Promise<void> {
  await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock_shared(${ROUND_LOCK}::bigint)`;
}

// 給前端看的樣子（bosses 是這局的大魔王）
function roundView(r: Round) {
  return {
    id: r.id,
    startedAt: r.startedAt,
    endsAt: r.endsAt,
    endedAt: r.endedAt,
    result: r.result as RoundResult | null,
    bosses: bossesOf(r).map(bossView),
  };
}

/** 現在正在玩的那一局（還沒結束的） */
export function openRound() {
  return prisma.round.findFirst({ where: { endedAt: null }, orderBy: { id: "desc" } });
}

function newRoundData(now: Date, bosses: BossPick[]) {
  return { startedAt: now, endsAt: roundEndsAt(now, config.game.roundMinutes), bosses: bosses as unknown as Prisma.InputJsonValue };
}

/** GET /rounds：現在這局，加上最近 5 局的結果。now 是伺服器的時間，前端拿來校正倒數 */
export async function getRounds() {
  const [current, history] = await Promise.all([
    openRound(),
    prisma.round.findMany({ where: { endedAt: { not: null } }, orderBy: { id: "desc" }, take: 5 }),
  ]);
  return { current: current && roundView(current), history: history.map(roundView), now: new Date() };
}

/**
 * 結束這一局、開下一局
 * roundId 是「要結束第幾局」，不給的話就是現在這局。有給的話，按兩次也只會結束那一局，不會連下一局都結束掉
 * requestedBosses 是主持人指定的下一局大魔王（建築 id），給空陣列就是下一局沒有；不給就隨機挑
 * 回傳 null 代表那局已經結束了（例如時間到跟主持人按結束剛好同時，另一邊先結束了）
 */
export async function endRound(roundId?: number, now = new Date(), requestedBosses?: string[]) {
  const requested = requestedBosses && checkBossIds(requestedBosses); // 沒有這棟的話，什麼都還沒動就先回 400
  const done = await prisma.$transaction(
    async (tx) => {
      const round = roundId
        ? await tx.round.findUnique({ where: { id: roundId } })
        : await tx.round.findFirst({ where: { endedAt: null }, orderBy: { id: "desc" } });
      if (!round || round.endedAt) return null;

      // 1. 先把這局標成結束。兩邊同時要結束的話，後到的那個在這裡會發現已經結束了，就停下來
      const { count } = await tx.round.updateMany({ where: { id: round.id, endedAt: null }, data: { endedAt: now } });
      if (count === 0) return null;

      // 2. 拿「獨佔」的回合鎖：等正在做的動作做完，而且這段時間不准有新的動作（見上面的 waitIfRoundEnding）
      await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(${ROUND_LOCK}::bigint)`;

      // 3. 還沒回覆的交易取消。一定要在動玩家之前做，不然剛好有人在按接受的話，兩邊會互相等對方、卡死
      await tx.trade.updateMany({ where: { status: "PENDING" }, data: { status: "CANCELLED" } });

      // 4. 清之前先算分，順便發 MVP、勝利的成就
      const result = await tally(tx, round.id, bossesOf(round));
      const unlocked = await afterRound(tx, round.id, result, now);

      // 5. 全部清掉
      await tx.player.updateMany({ data: { ink: config.game.maxInk, inkUpdatedAt: now } });
      await tx.gridCell.updateMany({ data: { ownerTeamId: null, claimedById: null, claimedAt: null, shieldUntil: null } });
      await tx.revealedCell.deleteMany();
      await tx.landmarkVisit.deleteMany();
      await tx.inventoryItem.deleteMany();

      // 6. 存結果、開下一局
      const ended = await tx.round.update({
        where: { id: round.id },
        data: { result: result as unknown as Prisma.InputJsonValue },
      });
      const next = await tx.round.create({ data: newRoundData(now, nextBosses(bossesOf(round), requested)) });
      return { round: roundView(ended), next: roundView(next), unlocked };
    },
    // 要等別人的動作做完，給它多一點時間（預設只有 5 秒）
    { timeout: 20_000 },
  );
  if (!done) return null;

  const { unlocked, ...ended } = done;
  clearAllPings(); // 地圖清空了，上一局標的「一起打這裡」也沒意義了
  publish([{ to: "all", event: "round:ended", payload: ended }, ...unlocked]);
  return ended;
}

// 每隊幾格、3D 畫布幾分、誰贏、MVP（2D：手上格子最多的前三個人；3D：噴最多分的前三個人）、大魔王最後是誰的
async function tally(tx: Tx, roundId: number, bosses: BossPick[]): Promise<RoundResult> {
  const teams = await tx.team.findMany({ orderBy: { id: "asc" } });
  const owned = await tx.gridCell.groupBy({ by: ["ownerTeamId"], where: { ownerTeamId: { not: null } }, _count: { _all: true } });
  const cellsOf = new Map(owned.map((o) => [o.ownerTeamId, o._count._all]));
  const canvas = await canvasRoundResult(tx, roundId);
  const canvasOf = new Map(canvas.teams.map((t) => [t.id, t]));
  const { teams: ranked, winnerTeamId, decidedBy } = decideRoundWinner(
    teams
      .map((t) => ({
        id: t.id,
        name: t.name,
        color: t.color,
        cells: cellsOf.get(t.id) ?? 0,
        capturedBuildings: canvasOf.get(t.id)?.capturedBuildings ?? 0,
        splatters: canvasOf.get(t.id)?.splatters ?? 0,
        points: canvasOf.get(t.id)?.points ?? 0,
      }))
      // 以前留下來的隊伍（舊的紅隊、藍隊）這局沒有分數就不列出來
      .filter((t) => isJoinableTeam(t.id) || t.cells > 0 || t.points > 0),
  );

  const holders = await tx.gridCell.groupBy({
    by: ["claimedById"],
    where: { claimedById: { not: null }, ownerTeamId: { not: null } },
    _count: { _all: true },
  });
  const top = holders
    .flatMap((h) => (h.claimedById ? [{ id: h.claimedById, cells: h._count._all }] : []))
    .sort((a, b) => b.cells - a.cells)
    .slice(0, 3);
  const players = await tx.player.findMany({
    where: { id: { in: top.map((t) => t.id) } },
    select: { id: true, nickname: true, teamId: true },
  });
  const byId = new Map(players.map((p) => [p.id, p]));
  const mvp = top.flatMap((t) => {
    const p = byId.get(t.id);
    return p ? [{ nickname: p.nickname, teamId: p.teamId, cells: t.cells }] : [];
  });

  return { teams: ranked, winnerTeamId, decidedBy, mvp, canvasMvp: canvas.mvp, bosses: await bossStandings(tx, roundId, bosses) };
}

/**
 * 計時器：每 everyMs 毫秒看一次，時間到就結算
 * 一開機的時候如果資料庫裡還沒有任何一局，就先開第一局
 * 回傳一個函式，呼叫它就會停掉計時器（關後端的時候用）
 */
export function startRoundClock(everyMs = 2000): () => void {
  let busy = false;
  let stopped = false;
  const tick = async () => {
    if (busy || stopped) return; // 上一次還沒跑完就先跳過，不要疊在一起
    busy = true;
    try {
      const round = (await openRound()) ?? (await prisma.round.create({ data: newRoundData(new Date(), nextBosses([])) }));
      if (round.endsAt && round.endsAt.getTime() <= Date.now()) {
        const done = await endRound(round.id);
        if (done) console.log(`第 ${done.round.id} 局時間到，結算好了，開始第 ${done.next.id} 局`);
      }
    } catch (err) {
      // 按 Ctrl+C 的時候資料庫會先被關掉，剛好在檢查的話會出錯，那不是 bug，不用印
      // （57P01 就是 PostgreSQL 說「我被叫去關機了」）
      if (stopped || String(err).includes("57P01")) return;
      console.error("檢查這局有沒有結束的時候出錯了", err);
    } finally {
      busy = false;
    }
  };
  void tick();
  const timer = setInterval(tick, everyMs);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

/**
 * 玩家相關的：登入（第一次登入就等於註冊）、拿自己的資料
 *
 * 另外有兩個別的檔案很常用的東西也放這：
 * - lockPlayer：做事之前先把這個玩家「鎖」起來（下面有解釋）
 * - freshPosition：拿玩家最後回報的位置，太久沒更新就不給用
 */
import { Prisma, type Player } from "@prisma/client";
import { config } from "../config";
import { prisma, type Tx } from "../db";
import { FailedAttempts } from "../domain/attempts";
import { pickBalancedTeam } from "../domain/teams";
import type { LatLng } from "../domain/geo";
import { regenInk } from "../domain/ink";
import { AppError } from "../lib/errors";
import { hashPassword, verifyPassword } from "../lib/password";
import { signToken } from "../lib/token";
import { waitIfRoundEnding } from "./round.service";

const inkRule = () => ({ max: config.game.maxInk, ...config.game.inkRegen });

// 每個帳號最近密碼錯了幾次，錯太多次就先不給試（見 domain/attempts.ts）
const failedLogins = new FailedAttempts(config.loginLimit);

/** 要給前端看的玩家資料。密碼那些不會給，墨水是算進自己回復之後的 */
export function playerView(p: Player) {
  return {
    id: p.id,
    nickname: p.nickname,
    teamId: p.teamId,
    ink: regenInk(p.ink, p.inkUpdatedAt, new Date(), inkRule()).ink,
    maxInk: config.game.maxInk,
    inkRegen: config.game.inkRegen,
    lastLat: p.lastLat,
    lastLng: p.lastLng,
    lastLocatedAt: p.lastLocatedAt,
  };
}

/**
 * 登入。暱稱已經有人用了就檢查密碼；沒人用過就直接幫他註冊（這時候要選隊伍）
 * 成功的話會拿到一個 token，之後每次叫 API 都要帶著它，後端才知道你是誰
 */
export async function login(input: { nickname: string; password: string; teamId?: string }) {
  const existing = await prisma.player.findUnique({ where: { nickname: input.nickname } });
  if (existing) {
    // 這個帳號密碼錯太多次了，先不給試（連密碼都不用檢查，被亂試的時候後端也比較不累）
    const until = failedLogins.blockedUntil(existing.id, new Date());
    if (until) {
      const minutes = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60_000));
      throw new AppError(429, "TOO_MANY_ATTEMPTS", `密碼錯太多次了，${minutes} 分鐘後再試`, {
        retryAt: until.toISOString(),
      });
    }
    // 先當成錯一次記下來，密碼對的話下面再清掉
    // 不等檢查完才記，是因為有人一次同時送一大堆的話，檢查密碼要一點時間，大家都會先通過上面那關
    failedLogins.fail(existing.id, new Date());
    if (!(await verifyPassword(input.password, existing.passwordHash))) {
      throw new AppError(401, "WRONG_PASSWORD", "密碼不對");
    }
    failedLogins.clear(existing.id);
    return { created: false, token: signToken(existing.id), player: playerView(existing) };
  }

  if (!input.teamId) throw new AppError(400, "TEAM_REQUIRED", "第一次登入要選隊伍");
  // 隊伍選「隨機」（teamId: "random"）的話，幫他挑現在人最少的那隊
  const teamId = input.teamId === "random" ? await pickTeamForNewPlayer() : input.teamId;
  const team = await prisma.team.findUnique({ where: { id: teamId } });
  if (!team) throw new AppError(400, "TEAM_NOT_FOUND", "沒有這個隊伍");

  try {
    const player = await prisma.player.create({
      data: {
        nickname: input.nickname,
        passwordHash: await hashPassword(input.password),
        teamId: team.id,
        ink: config.game.maxInk, // 新玩家墨水是滿的
      },
    });
    return { created: true, token: signToken(player.id), player: playerView(player) };
  } catch (err) {
    // P2002 是「這個值已經有了」的錯誤，這裡就是兩個人剛好同時搶同一個暱稱註冊
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new AppError(409, "NICKNAME_TAKEN", "這個暱稱已經有人用了");
    }
    throw err;
  }
}

/** GET /players/me：自己的資料，再加上隊伍的名字跟顏色 */
export async function getMe(playerId: string) {
  const player = await prisma.player.findUnique({ where: { id: playerId }, include: { team: true } });
  if (!player) throw new AppError(404, "NOT_FOUND", "找不到這個玩家");
  return { ...playerView(player), team: player.team };
}

export async function listTeams() {
  return prisma.team.findMany({ orderBy: { id: "asc" } });
}

// 隨機分派：數一下 config.ts 裡每隊現在有幾個人，挑最少的（見 domain/teams.ts）
// 兩個人剛好同時按隨機，可能會分到同一隊，差一個人沒關係
async function pickTeamForNewPlayer(): Promise<string> {
  const counts = await prisma.player.groupBy({ by: ["teamId"], _count: { _all: true } });
  const playersOf = new Map(counts.map((c) => [c.teamId, c._count._all]));
  return pickBalancedTeam(config.teams.map((t) => ({ id: t.id, players: playersOf.get(t.id) ?? 0 })));
}

/**
 * 把這個玩家鎖住，一直到這次的 transaction 結束
 * （transaction 就是「一包動作」：裡面的東西要嘛全部成功，要嘛全部不算，不會只做一半）
 *
 * 為什麼要鎖：同一個人同時送兩個請求（例如手快連按兩次技能），
 * 不鎖的話兩個會同時看到「墨水夠、技能沒在冷卻」，結果扣兩次墨水
 * 鎖了之後第二個會乖乖排隊，等第一個做完才開始，這時候就會發現技能在冷卻了
 *
 * 用 FOR NO KEY UPDATE 而不是 FOR UPDATE，原因寫在 territory.service.ts 的 lockCells
 *
 * 順便做兩件事：
 * - 如果現在剛好在結算這一局，先等它結算完（waitIfRoundEnding）
 * - 把這段時間自己回復的墨水補上，所以後面拿到的 player.ink 就是現在真的有的量
 */
export async function lockPlayer(tx: Tx, playerId: string, now = new Date()): Promise<Player> {
  await waitIfRoundEnding(tx);
  await tx.$queryRaw`SELECT id FROM "Player" WHERE id = ${playerId} FOR NO KEY UPDATE`;
  const player = await tx.player.findUnique({ where: { id: playerId } });
  if (!player) throw new AppError(401, "UNAUTHORIZED", "找不到這個玩家，請重新登入");
  const regen = regenInk(player.ink, player.inkUpdatedAt, now, inkRule());
  if (regen.ink === player.ink && regen.since.getTime() === player.inkUpdatedAt.getTime()) return player;
  return tx.player.update({ where: { id: playerId }, data: { ink: regen.ink, inkUpdatedAt: regen.since } });
}

/** 一次鎖好幾個玩家（交易的時候兩邊都要鎖）。照 id 排好再鎖，兩筆交易才不會各鎖一半、互相等對方 */
export async function lockPlayers(tx: Tx, playerIds: string[]): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Player" WHERE id IN (${Prisma.join(playerIds)}) ORDER BY id FOR NO KEY UPDATE`;
}

/** 玩家最後回報的位置。超過 locationMaxAgeSec 秒沒更新就不算數，要他先打開定位 */
export function freshPosition(player: Player, now: Date): LatLng {
  const { lastLat, lastLng, lastLocatedAt } = player;
  const maxAgeMs = config.game.locationMaxAgeSec * 1000;
  if (lastLat == null || lastLng == null || !lastLocatedAt || now.getTime() - lastLocatedAt.getTime() > maxAgeMs) {
    throw new AppError(409, "LOCATION_STALE", "位置太久沒更新，先打開定位");
  }
  return { lat: lastLat, lng: lastLng };
}

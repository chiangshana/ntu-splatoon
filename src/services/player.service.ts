/**
 * 玩家相關的：登入（第一次登入就等於註冊）、免密碼進場、設定密碼、拿自己的資料
 *
 * 進遊戲有兩種方式：
 * - 免密碼進場（POST /auth/guest）：只要取個名字就能玩，後端會先幫你想好一個（匿名的浣熊之類的）
 *   前端把拿到的 token 存在手機裡，下次打開直接進遊戲，不用再輸入任何東西
 * - 名字 + 密碼（POST /auth/login）：以前的方式。訪客設了密碼之後，換手機也能用這個登回來
 *
 * 另外有兩個別的檔案很常用的東西也放這：
 * - lockPlayer：做事之前先把這個玩家「鎖」起來（下面有解釋）
 * - freshPosition：拿玩家最後回報的位置，太久沒更新就不給用
 */
import { Prisma, type Player } from "@prisma/client";
import { config } from "../config";
import { prisma, type Tx } from "../db";
import { FailedAttempts } from "../domain/attempts";
import type { LatLng } from "../domain/geo";
import { regenInk } from "../domain/ink";
import { avatarOf, randomName, withNumberIfTaken } from "../domain/names";
import { pickBalancedTeam } from "../domain/teams";
import { AppError } from "../lib/errors";
import { hashPassword, verifyPassword } from "../lib/password";
import { signToken } from "../lib/token";
import { waitIfRoundEnding } from "./round.service";
import { hideFromTeam, shareMove } from "./teammate.service";

const inkRule = () => ({ max: config.game.maxInk, ...config.game.inkRegen });

// 每個帳號最近密碼錯了幾次，錯太多次就先不給試（見 domain/attempts.ts）
const failedLogins = new FailedAttempts(config.loginLimit);

/** 要給前端看的玩家資料。密碼那些不會給，墨水是算進自己回復之後的 */
export function playerView(p: Player) {
  return {
    id: p.id,
    nickname: p.nickname,
    teamId: p.teamId,
    // 有沒有設密碼。沒有的話前端可以提醒他「設個密碼，換手機也能登入」
    hasPassword: p.passwordHash != null,
    // 角色（動物的 id，見 domain/names.ts 的 AVATARS），還有要不要把位置分享給隊友
    avatar: avatarOf(p),
    sharePosition: p.sharePosition,
    tutorialHidden: p.tutorialHidden, // 新手教學收起來了沒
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
    // 沒設密碼的訪客帳號只認手機裡存的 token，不能用密碼登入，不然隨便打個密碼就變成他了
    if (existing.passwordHash == null) {
      throw new AppError(409, "NICKNAME_TAKEN", "這個名字已經有人用了（是還沒設密碼的帳號，不能用密碼登入），換一個名字吧");
    }
    await checkPassword(existing.id, existing.passwordHash, input.password);
    return { created: false, token: signToken(existing.id), player: playerView(existing) };
  }

  if (!input.teamId) throw new AppError(400, "TEAM_REQUIRED", "第一次登入要選隊伍");
  const team = await teamForNewPlayer(input.teamId);
  const player = await createPlayer(input.nickname, await hashPassword(input.password), team.id);
  return { created: true, token: signToken(player.id), player: playerView(player) };
}

/**
 * POST /auth/guest：進場，取個名字就能玩，密碼可填可不填
 * 沒給名字就用後端取的預設名字；沒給隊伍就隨機分派（挑人最少的那隊）
 * 沒填密碼：每次叫都是開一個新帳號，所以前端要把 token 存好，下次直接用，不要每次都叫這個
 * 有填密碼：跟 /auth/login 一樣。名字沒人用就是註冊（順便設好密碼），已經設過密碼的名字就是登回去（隊伍不會變）
 */
export async function guestLogin(input: { nickname?: string; teamId?: string; password?: string }) {
  const chosen = input.nickname?.trim();
  const password = input.password || undefined; // 空字串當作沒填
  if (password && chosen) return login({ nickname: chosen, password, teamId: input.teamId ?? "random" });

  const team = await teamForNewPlayer(input.teamId);
  const hash = password ? await hashPassword(password) : null;
  if (chosen) {
    const player = await createPlayer(chosen, hash, team.id);
    return { created: true, token: signToken(player.id), player: playerView(player) };
  }
  // 後端幫忙取名字。兩個人剛好同時拿到同一個名字的話，後到的換一個再試
  for (let attempt = 1; ; attempt++) {
    try {
      const player = await createPlayer(await suggestNickname(), hash, team.id);
      return { created: true, token: signToken(player.id), player: playerView(player) };
    } catch (err) {
      if (attempt < 3 && err instanceof AppError && err.code === "NICKNAME_TAKEN") continue;
      throw err;
    }
  }
}

/**
 * GET /auth/name：名字畫面的預設名字，「形容詞 + 動物」，而且現在沒人用（見 domain/names.ts）
 * 只是建議，真的要用的時候（POST /auth/guest）還是可能剛好被別人搶走，那時候會回 NICKNAME_TAKEN
 */
export async function suggestNickname(): Promise<string> {
  const candidates = [...new Set(Array.from({ length: 8 }, () => randomName()))];
  const used = await prisma.player.findMany({ where: { nickname: { in: candidates } }, select: { nickname: true } });
  const taken = new Set(used.map((u) => u.nickname));
  const free = candidates.find((c) => !taken.has(c));
  if (free) return free;
  // 抽了 8 個都有人用了（人非常多的時候）：拿第一個，後面加數字
  const base = candidates[0];
  const same = await prisma.player.findMany({ where: { nickname: { startsWith: base } }, select: { nickname: true } });
  return withNumberIfTaken(base, new Set(same.map((s) => s.nickname)));
}

/**
 * POST /players/me/password：設定密碼（綁定帳號）。設好之後，換手機也能用「名字 + 密碼」登入
 * 還沒設過的直接設；已經設過的是改密碼，要一起給舊的密碼
 */
export async function setPassword(playerId: string, input: { password: string; oldPassword?: string }) {
  const player = await prisma.player.findUnique({ where: { id: playerId } });
  if (!player) throw new AppError(401, "UNAUTHORIZED", "找不到這個玩家，請重新登入"); // 通常是資料庫清空過，舊的通行證不能用了
  if (player.passwordHash != null) {
    if (!input.oldPassword) {
      throw new AppError(400, "OLD_PASSWORD_REQUIRED", "已經設過密碼了，要改密碼的話請一起輸入舊的密碼");
    }
    await checkPassword(player.id, player.passwordHash, input.oldPassword);
  }
  await prisma.player.update({ where: { id: playerId }, data: { passwordHash: await hashPassword(input.password) } });
  return { hasPassword: true };
}

/** 檢查密碼對不對。同一個帳號錯太多次就先不給試（login 跟改密碼都用這個） */
async function checkPassword(playerId: string, passwordHash: string, password: string): Promise<void> {
  // 這個帳號密碼錯太多次了，先不給試（連密碼都不用檢查，被亂試的時候後端也比較不累）
  const until = failedLogins.blockedUntil(playerId, new Date());
  if (until) {
    const minutes = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60_000));
    throw new AppError(429, "TOO_MANY_ATTEMPTS", `密碼錯太多次了，${minutes} 分鐘後再試`, {
      retryAt: until.toISOString(),
    });
  }
  // 先當成錯一次記下來，密碼對的話下面再清掉
  // 不等檢查完才記，是因為有人一次同時送一大堆的話，檢查密碼要一點時間，大家都會先通過上面那關
  failedLogins.fail(playerId, new Date());
  if (!(await verifyPassword(password, passwordHash))) {
    throw new AppError(401, "WRONG_PASSWORD", "密碼不對");
  }
  failedLogins.clear(playerId);
}

/**
 * 新玩家要加入哪一隊：沒給、或是 "random"，就挑現在人最少的那隊（見 domain/teams.ts）
 * 指定的話只能選 config.ts 裡現在的隊伍（以前的紅隊、藍隊還在資料庫裡給舊帳號用，但不能再加入）
 */
async function teamForNewPlayer(teamId: string | undefined) {
  const id = !teamId || teamId === "random" ? await pickTeamForNewPlayer() : teamId;
  const team = isJoinableTeam(id) ? await prisma.team.findUnique({ where: { id } }) : null;
  if (!team) throw new AppError(400, "TEAM_NOT_FOUND", "沒有這個隊伍");
  return team;
}

// 隨機分派：數一下 config.ts 裡每隊現在有幾個人，挑最少的
// 兩個人剛好同時按隨機，可能會分到同一隊，差一個人沒關係
async function pickTeamForNewPlayer(): Promise<string> {
  const counts = await prisma.player.groupBy({
    by: ["teamId"],
    where: { teamId: { in: config.teams.map((t) => t.id) } },
    _count: { _all: true },
  });
  const playersOf = new Map(counts.map((c) => [c.teamId, c._count._all]));
  return pickBalancedTeam(config.teams.map((t) => ({ id: t.id, players: playersOf.get(t.id) ?? 0 })));
}

/** 建一個新玩家。passwordHash 是 null 就是沒設密碼的訪客 */
async function createPlayer(nickname: string, passwordHash: string | null, teamId: string): Promise<Player> {
  try {
    return await prisma.player.create({
      data: { nickname, passwordHash, teamId, ink: config.game.maxInk }, // 新玩家墨水是滿的
    });
  } catch (err) {
    // P2002 是「這個值已經有了」的錯誤，這裡就是暱稱已經有人用了（或是兩個人剛好同時搶同一個）
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new AppError(409, "NICKNAME_TAKEN", "這個名字已經有人用了，換一個吧");
    }
    throw err;
  }
}

/** GET /players/me：自己的資料，再加上隊伍的名字跟顏色 */
export async function getMe(playerId: string) {
  const player = await prisma.player.findUnique({ where: { id: playerId }, include: { team: true } });
  if (!player) throw new AppError(401, "UNAUTHORIZED", "找不到這個玩家，請重新登入"); // 通常是資料庫清空過，舊的通行證不能用了
  return { ...playerView(player), team: player.team };
}

/**
 * PATCH /players/me：改自己的設定，現在有角色（avatar）、要不要分享位置給隊友（sharePosition）、
 * 新手教學要不要收起來（tutorialHidden）。只給要改的那幾個就好，沒給的不會動
 */
export async function updateMe(playerId: string, input: { avatar?: string; sharePosition?: boolean; tutorialHidden?: boolean }) {
  const before = await prisma.player.findUnique({ where: { id: playerId } });
  if (!before) throw new AppError(401, "UNAUTHORIZED", "找不到這個玩家，請重新登入");
  const player = await prisma.player.update({
    where: { id: playerId },
    data: { avatar: input.avatar, sharePosition: input.sharePosition, tutorialHidden: input.tutorialHidden },
    include: { team: true },
  });
  if (before.sharePosition && !player.sharePosition) {
    hideFromTeam(player); // 剛關掉：叫隊友把他拿掉
  } else if (player.sharePosition && (before.avatar !== player.avatar || !before.sharePosition)) {
    shareMove(player); // 換了角色、或剛打開分享：馬上讓隊友看到新的樣子
  }
  return { ...playerView(player), team: player.team };
}

/** 新註冊的人可以選的隊伍（就是 config.ts 裡的那幾隊） */
export function isJoinableTeam(teamId: string): boolean {
  return config.teams.some((t) => t.id === teamId);
}

/**
 * 所有隊伍：config.ts 裡的照那邊的順序排在前面，以前留下來的（例如舊的紅隊、藍隊）排在後面
 * joinable 是「新註冊的人能不能選」，前端的隊伍選單只要列 joinable 的
 */
export async function listTeams() {
  const teams = await prisma.team.findMany({ orderBy: { id: "asc" } });
  return sortTeams(teams).map((t) => ({ ...t, joinable: isJoinableTeam(t.id) }));
}

/** 隊伍照 config.ts 的順序排，不在 config 裡的（舊的隊伍）排最後 */
export function sortTeams<T extends { id: string }>(teams: T[]): T[] {
  const order = (id: string) => {
    const i = config.teams.findIndex((t) => t.id === id);
    return i === -1 ? config.teams.length : i;
  };
  return [...teams].sort((a, b) => order(a.id) - order(b.id) || a.id.localeCompare(b.id));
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

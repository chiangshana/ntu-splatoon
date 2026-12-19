/**
 * 隊伍標記：長按地圖跟隊友說「來這裡」「一起打這裡」「守住這裡」「小心，別隊在這」
 *
 * 規則在 domain/pings.ts（只給同隊、幾十秒就不見、一個人同時只有一個、標太快會擋）
 * 這裡負責：檢查標的地方、帶上館名、記起來、通知同隊的人
 *
 * 怎麼用：
 * - 標：Socket.IO 送 ping:send { lat, lng, kind, buildingId? }（或 POST /players/team/pings）
 *   成功的話同隊每個人（包含自己）都會收到 ping:placed
 * - 收回自己的：ping:clear（或 DELETE /players/team/pings/mine），同隊收到 ping:removed
 * - 剛進遊戲：GET /players/team/pings 拿一次現在還在的標記
 * - 時間到自己不見：後端不會另外通知，前端照 expiresAt 自己拿掉
 * - 一局結束：全部清掉（round.service.ts 會叫 clearAllPings），前端收到 round:ended 也自己清掉
 *
 * 標記只放在記憶體裡，不存資料庫。只有新手教學的「叫隊友過來」這一步會記進資料庫（progress.service.ts）
 */
import { buildingById, distanceToBuilding, nearestBuilding, type Building } from "../buildings";
import { campusMap } from "../campus";
import { config } from "../config";
import { prisma } from "../db";
import { insideRings } from "../domain/campus";
import type { LatLng } from "../domain/geo";
import { avatarOf } from "../domain/names";
import { PING_KINDS, PingBoard, pingKindById, type Ping, type PingKind } from "../domain/pings";
import { publish } from "../events";
import { AppError } from "../lib/errors";
import { lockPlayer } from "./player.service";
import { afterPing } from "./progress.service";

export interface PingInput extends LatLng {
  kind: PingKind;
  buildingId?: string; // 3D 地圖上點到的建築
}

const board = new PingBoard();
const rules = () => config.game.pings;

/** 給前端看的樣子：多帶 emoji 跟中文，前端不用自己對 */
function pingView(p: Ping) {
  const kind = pingKindById(p.kind);
  return { ...p, emoji: kind.emoji, label: kind.label };
}

/** 標在哪棟建築：前端有說點到哪棟就照它的（要在那棟附近），沒說就找旁邊最近的 */
function pickBuilding(target: LatLng, buildingId: string | undefined): Building | undefined {
  if (!buildingId) return nearestBuilding(target, rules().snapMeters);
  const b = buildingById(buildingId);
  if (!b) throw new AppError(400, "UNKNOWN_BUILDING", "沒有這棟建築");
  // 3D 地圖斜著看，點到高樓的時候地面位置會在建築後面一段距離，所以跟噴漆一樣放寬
  if (distanceToBuilding(target, b) > config.canvas3d.buildingHitSlackMeters) {
    throw new AppError(400, "NOT_ON_BUILDING", `標的地方離「${b.name}」太遠了`);
  }
  return b;
}

/** 標一個地方給隊友看（Socket.IO 的 ping:send，或 POST /players/team/pings） */
export async function sendPing(playerId: string, input: PingInput, now = new Date()) {
  const target: LatLng = { lat: input.lat, lng: input.lng };
  if (!insideRings(target, campusMap.rings)) {
    throw new AppError(409, "OUTSIDE_CAMPUS", "這裡在台大校總區外，隊友過不去喔");
  }
  const building = pickBuilding(target, input.buildingId);
  const player = await prisma.player.findUnique({
    where: { id: playerId },
    select: { id: true, nickname: true, teamId: true, avatar: true },
  });
  if (!player) throw new AppError(401, "UNAUTHORIZED", "找不到這個玩家，請重新登入");

  // 上面有 await，下面這段沒有：同一個人同時送兩個也只會有一個放得進去
  const placed = board.place(
    {
      playerId,
      nickname: player.nickname,
      avatar: avatarOf(player),
      teamId: player.teamId,
      kind: input.kind,
      ...target,
      building: building ? { id: building.id, name: building.name } : null,
    },
    { lifeMs: rules().lifeSec * 1000, cooldownMs: rules().cooldownSec * 1000 },
    now,
  );
  if (!placed.ok) throw new AppError(409, "COOLDOWN", "標太快了，等一下再標", { readyAt: placed.readyAt });

  const view = pingView(placed.ping);
  publish([{ to: { team: player.teamId }, event: "ping:placed", payload: view }]);

  // 新手教學「叫隊友過來」。標記本身已經送出去了，這裡出錯也不要讓標記變成失敗，印出來就好
  try {
    const events = await prisma.$transaction(async (tx) => afterPing(tx, await lockPlayer(tx, playerId, now), now));
    publish(events);
  } catch (err) {
    console.error("記新手教學的時候出錯了", err);
  }
  return view;
}

/** 收回自己的標記（ping:clear，或 DELETE /players/team/pings/mine）。本來就沒有的話 removed 是 false */
export function clearPing(playerId: string, now = new Date()) {
  const removed = board.remove(playerId, now);
  if (removed) publish([{ to: { team: removed.teamId }, event: "ping:removed", payload: { id: removed.id, playerId } }]);
  return { removed: removed !== null };
}

/** GET /players/team/pings：自己這隊現在還在的標記（包含自己的），還有可以選的種類 */
export async function listPings(playerId: string, now = new Date()) {
  const me = await prisma.player.findUnique({ where: { id: playerId }, select: { teamId: true } });
  if (!me) throw new AppError(401, "UNAUTHORIZED", "找不到這個玩家，請重新登入");
  return {
    pings: board.forTeam(me.teamId, now).map(pingView),
    kinds: PING_KINDS.map((k) => ({ ...k })),
    lifeSec: rules().lifeSec,
    cooldownSec: rules().cooldownSec,
  };
}

/** 一局結束：所有隊的標記都清掉（round.service.ts 的 endRound 叫的） */
export function clearAllPings(): void {
  board.clear();
}

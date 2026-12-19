/**
 * 角色跟隊友位置：地圖上看得到自己隊友站在哪（像寶可夢那樣，每個人頭上有自己的角色）
 *
 * 為了隱私，有幾個規則：
 * - 只給同隊的人看，別隊完全拿不到
 * - 只有在校園範圍裡才分享，人在校外（例如在家）的位置不會給任何人
 * - 太久沒更新（config.ts 的 teammates.freshSec）就當成不在線上，不給了
 * - 自己可以關掉（PATCH /players/me 送 sharePosition: false），關掉之後隊友那邊會馬上拿掉你
 *
 * 位置怎麼送：
 * - 剛進遊戲：GET /players/team 拿一次現在線上的隊友
 * - 之後：隊友一移動，後端就推 teammate:moved 給同隊（同一個人最多每秒一次）
 * - 有人關掉分享：推 teammate:hidden，前端把他拿掉
 */
import type { Player } from "@prisma/client";
import { campusMap } from "../campus";
import { config } from "../config";
import { prisma } from "../db";
import { campusCellAt } from "../domain/campus";
import { toLocal, type LatLng } from "../domain/geo";
import { AVATARS, avatarOf } from "../domain/names";
import { publish } from "../events";
import { LatestThrottle } from "../lib/throttle";

/** 隊友位置要給前端的樣子（teammate:moved 跟 GET /players/team 都是這個） */
export interface TeammateView {
  playerId: string;
  nickname: string;
  teamId: string;
  avatar: string;
  lat: number;
  lng: number;
  at: Date; // 這個位置是什麼時候的
}

const outbox = new LatestThrottle<TeammateView>(config.game.teammates.sendEverySec * 1000, (_playerId, view) => {
  publish([{ to: { team: view.teamId }, event: "teammate:moved", payload: view }]);
});

/** 在不在校園的遊戲範圍裡。校外的位置一律不分享 */
function insideCampus(p: LatLng): boolean {
  return campusCellAt(toLocal(p, config.campus), campusMap) !== null;
}

/** 有人回報了新的位置（location.service.ts 在位置有採用之後叫這個）。符合規則才轉給隊友 */
export function shareMove(player: Player): void {
  if (!player.sharePosition || player.lastLat == null || player.lastLng == null || !player.lastLocatedAt) return;
  // 很久以前的位置不轉（例如他昨天玩過，今天只是打開設定換角色）
  if (Date.now() - player.lastLocatedAt.getTime() > config.game.teammates.freshSec * 1000) return;
  const at = { lat: player.lastLat, lng: player.lastLng };
  if (!insideCampus(at)) return;
  outbox.push(player.id, {
    playerId: player.id,
    nickname: player.nickname,
    teamId: player.teamId,
    avatar: avatarOf(player),
    ...at,
    at: player.lastLocatedAt,
  });
}

/** GET /players/team：現在線上、有分享位置、在校園裡的隊友（不包含自己） */
export async function listTeammates(playerId: string, now = new Date()): Promise<TeammateView[]> {
  const me = await prisma.player.findUniqueOrThrow({ where: { id: playerId }, select: { teamId: true } });
  const since = new Date(now.getTime() - config.game.teammates.freshSec * 1000);
  const mates = await prisma.player.findMany({
    where: { teamId: me.teamId, id: { not: playerId }, sharePosition: true, lastLocatedAt: { gte: since } },
    orderBy: { lastLocatedAt: "desc" },
  });
  return mates
    .filter((m) => m.lastLat != null && m.lastLng != null && insideCampus({ lat: m.lastLat, lng: m.lastLng }))
    .map((m) => ({
      playerId: m.id,
      nickname: m.nickname,
      teamId: m.teamId,
      avatar: avatarOf(m),
      lat: m.lastLat!,
      lng: m.lastLng!,
      at: m.lastLocatedAt!,
    }));
}

/** 有人關掉分享位置：還沒送出去的位置不送了，叫隊友把他拿掉 */
export function hideFromTeam(player: Pick<Player, "id" | "teamId">): void {
  outbox.cancel(player.id);
  publish([{ to: { team: player.teamId }, event: "teammate:hidden", payload: { playerId: player.id } }]);
}

/** GET /avatars：可以選的角色 */
export function listAvatars() {
  return AVATARS.map((a) => ({ ...a }));
}

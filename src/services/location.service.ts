/**
 * 玩家回報位置之後要做的事，整個遊戲最主要的就是這裡
 *
 * 手機每幾秒會送一次位置過來，這裡照順序處理：
 * GPS 準不準 → 是不是亂跳 → 在哪一格 → 塗色、開視野 → 附近有沒有神廟 → 通知大家 → 把位置轉給隊友
 */
import type { Player } from "@prisma/client";
import { campusMap } from "../campus";
import { config } from "../config";
import { campusCellAt } from "../domain/campus";
import { distanceMeters, toLocal, type LatLng } from "../domain/geo";
import { walkInk } from "../domain/paint";
import { revealAround } from "../domain/visibility";
import { publish, type Outgoing } from "../events";
import { discoverShrines } from "./landmark.service";
import { lockPlayer } from "./player.service";
import { afterShrines } from "./progress.service";
import { shareMove } from "./teammate.service";
import { claimCells, withMapChanges } from "./territory.service";

export interface LocationInput extends LatLng {
  accuracy: number; // GPS 說它大概會差幾公尺
  claimGrid?: boolean; // false 的話不塗 2D 的格子（3D 畫布走路用），沒帶就是要塗
}

export async function reportLocation(playerId: string, input: LocationInput, now = new Date()) {
  const { campus, game, canvas3d } = config;
  const messages: Outgoing[] = [];
  let mover = null as Player | null; // 位置有採用的話，存最新的玩家資料，最後轉給隊友用

  const result = await withMapChanges(async (tx, changes) => {
    const player = await lockPlayer(tx, playerId, now);

    // 1. GPS 誤差太大：這次的位置不採用，只記一下這個人還在線上
    if (input.accuracy > game.gps.maxAccuracyMeters) {
      await tx.player.update({ where: { id: playerId }, data: { lastSeenAt: now } });
      return { accepted: false as const, reason: "INACCURATE" as const };
    }

    // 2. 一下子移動太遠（比騎腳踏車還快），多半是 GPS 亂跳：這次什麼都不觸發
    //    但還是把位置記下來，下一次從這裡開始算，不然人會一直被卡在原地
    const jumped = movedTooFast(player, input, now);
    // 3D 畫布的走路回墨水（規格書 6.3）：跟上一個位置比走了多遠，每走滿 10 公尺回幾點
    // 只有戶外真的玩（allowDemoFreePaint 是 false）才算，在教室點地圖走路不算；GPS 亂跳的那次也不算
    const walk = jumped || canvas3d.allowDemoFreePaint ? null : walkedInk(player, input);
    const moved = await tx.player.update({
      where: { id: playerId },
      data: {
        lastLat: input.lat,
        lastLng: input.lng,
        lastLocatedAt: now,
        lastSeenAt: now,
        ...(walk && { walkCarryMeters: walk.carryMeters, ink: Math.min(game.maxInk, player.ink + walk.gained) }),
      },
    });
    if (jumped) return { accepted: false as const, reason: "TOO_FAST" as const };
    mover = moved;

    // 3. 現在在哪一格。不在遊戲範圍裡（在校外，或在網格裡但在校園邊界外）就到這裡結束
    const here = toLocal(input, campus);
    const cell = campusCellAt(here, campusMap);
    if (!cell) return { accepted: true as const, cellId: null, claimed: false, ink: moved.ink, shrines: [] };

    // 4. 墨水夠的話就把這格塗成自己隊的（如果這格有高塔，claimCells 會順便開高塔的視野）
    //    3D 畫布走路的時候前端會帶 claimGrid: false，就不塗格子、不扣這 5 墨水
    let ink = moved.ink;
    let claimed = false;
    if (input.claimGrid !== false && ink >= game.walkClaimInk) {
      const got = await claimCells(tx, changes, { playerId, teamId: player.teamId, cellIds: [cell.id], now });
      if (got.length > 0) {
        claimed = true;
        const updated = await tx.player.update({ where: { id: playerId }, data: { ink: { decrement: game.walkClaimInk } } });
        ink = updated.ink;
      }
    }
    // 5. 開自己周圍的視野
    changes.reveal(player.teamId, revealAround(here, game.walkRevealMeters, campus));

    // 6. 附近有沒有還沒找到的神廟
    const shrines = await discoverShrines(tx, playerId, input, now);
    for (const s of shrines) messages.push({ to: { player: playerId }, event: "shrine:found", payload: s });
    // 這局的神廟全部找到了的話，解鎖「神廟獵人」
    if (shrines.length > 0) messages.push(...(await afterShrines(tx, moved, now)));

    return { accepted: true as const, cellId: cell.id, claimed, ink, shrines };
  });

  // 7. 全部成功之後才通知找到神廟、解鎖成就（地圖變色的通知 withMapChanges 已經送了）
  publish(messages);
  // 8. 把新位置轉給隊友（有開分享、在校園裡才會轉，見 teammate.service.ts）
  if (mover) shareMove(mover);
  return result;
}

// 走路回墨水：從上一個位置走到這裡，回幾點墨水、還剩多少公尺沒滿 10 公尺（第一次回報位置沒有上一個位置，不算）
function walkedInk(player: Player, to: LatLng) {
  if (player.lastLat == null || player.lastLng == null) return null;
  const meters = distanceMeters({ lat: player.lastLat, lng: player.lastLng }, to);
  return walkInk(player.walkCarryMeters, meters, config.canvas3d.walkInkRegenPer10m);
}

// 跟上一次的位置比，速度是不是快得不合理
function movedTooFast(player: Player, to: LatLng, now: Date): boolean {
  if (player.lastLat == null || player.lastLng == null || !player.lastLocatedAt) return false;
  const meters = distanceMeters({ lat: player.lastLat, lng: player.lastLng }, to);
  // GPS 本來就會飄個幾十公尺，這種小跳動不算
  if (meters <= config.game.gps.maxAccuracyMeters) return false;
  const seconds = (now.getTime() - player.lastLocatedAt.getTime()) / 1000;
  return seconds <= 0 || meters / seconds > config.game.gps.maxSpeedMps;
}

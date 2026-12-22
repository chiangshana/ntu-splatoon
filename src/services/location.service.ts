/**
 * 玩家回報位置之後要做的事，整個遊戲最主要的就是這裡
 *
 * 手機每幾秒會送一次位置過來，這裡照順序處理：
 * （正式模式只收 GPS）→ GPS 準不準 → 是不是亂跳 → 在哪一格 → 塗色（塗成功才開視野）→ 附近有沒有神廟 → 通知大家
 */
import type { Player } from "@prisma/client";
import { campusMap } from "../campus";
import { config } from "../config";
import { campusCellAt } from "../domain/campus";
import { distanceMeters, toLocal, type LatLng } from "../domain/geo";
import { revealAround } from "../domain/visibility";
import { publish, type Outgoing } from "../events";
import { AppError } from "../lib/errors";
import { discoverShrines } from "./landmark.service";
import { lockPlayer } from "./player.service";
import { claimCells, withMapChanges } from "./territory.service";

export interface LocationInput extends LatLng {
  accuracy: number; // GPS 說它大概會差幾公尺
  source?: "gps" | "manual"; // 位置是手機 GPS 給的，還是測試的時候點地圖走路的
}

export async function reportLocation(playerId: string, input: LocationInput, now = new Date()) {
  const { campus, game } = config;
  const messages: Outgoing[] = [];

  // 0. 正式模式（PLAY_MODE=gps）只收 GPS 的位置，點地圖走路送來的（或是沒說從哪來的）一律不收
  if (config.playMode === "gps" && input.source !== "gps") {
    throw new AppError(409, "GPS_ONLY", "現在是正式模式，只能用 GPS 定位，不能點地圖走路");
  }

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
    await tx.player.update({
      where: { id: playerId },
      data: { lastLat: input.lat, lastLng: input.lng, lastLocatedAt: now, lastSeenAt: now },
    });
    if (jumped) return { accepted: false as const, reason: "TOO_FAST" as const };

    // 3. 現在在哪一格。不在遊戲範圍裡（在校外，或在網格裡但在校園邊界外）就到這裡結束
    const here = toLocal(input, campus);
    const cell = campusCellAt(here, campusMap);
    if (!cell) return { accepted: true as const, cellId: null, claimed: false, ink: player.ink, shrines: [] };

    // 4. 墨水夠的話就把這格塗成自己隊的（如果這格有高塔，claimCells 會順便開高塔的視野）
    let ink = player.ink;
    let claimed = false;
    if (ink >= game.walkClaimInk) {
      const got = await claimCells(tx, changes, { playerId, teamId: player.teamId, cellIds: [cell.id], now });
      if (got.length > 0) {
        claimed = true;
        const updated = await tx.player.update({ where: { id: playerId }, data: { ink: { decrement: game.walkClaimInk } } });
        ink = updated.ink;
        // 5. 塗成功了，才開自己周圍的視野
        //    以前是不管有沒有塗到都開，墨水用完了也一直開（MS3 報告裡的「墨水耗盡仍開視野」），現在跟塗色綁在一起
        changes.reveal(player.teamId, revealAround(here, game.walkRevealMeters, campus));
      }
    }

    // 6. 附近有沒有還沒找到的神廟
    const shrines = await discoverShrines(tx, playerId, input, now);
    for (const s of shrines) messages.push({ to: { player: playerId }, event: "shrine:found", payload: s });

    return { accepted: true as const, cellId: cell.id, claimed, ink, shrines };
  });

  // 7. 全部成功之後才通知找到神廟（地圖變色的通知 withMapChanges 已經送了）
  publish(messages);
  return result;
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

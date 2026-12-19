/**
 * 縮時回放：GET /rounds/:id/replay，把一局的水花跟建築被打中的每一下給大螢幕快轉重播
 *
 * 每一局的水花（InkSplatter）跟建築紀錄（BuildingHit）一局結束也不會刪，所以以前的局都可以重播
 * 怎麼壓小、太多的時候怎麼挑，在 domain/replay.ts
 */
import { config } from "../config";
import { prisma } from "../db";
import { packReplay } from "../domain/replay";
import type { RoundResult } from "../domain/round";
import { AppError } from "../lib/errors";
import { bossView, bossesOf } from "./boss.service";
import { sortTeams } from "./player.service";

export async function getReplay(roundId: number, now = new Date()) {
  const round = await prisma.round.findUnique({ where: { id: roundId } });
  if (!round) throw new AppError(404, "NOT_FOUND", "沒有這一局");

  const teams = sortTeams(await prisma.team.findMany({ select: { id: true, name: true, color: true } }));
  const [splatters, hits] = await Promise.all([
    prisma.inkSplatter.findMany({
      where: { roundId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { createdAt: true, lat: true, lng: true, teamId: true, mode: true },
    }),
    // 建築紀錄照寫進去的順序（id），不是照時間，原因寫在 domain/replay.ts
    prisma.buildingHit.findMany({
      where: { roundId },
      orderBy: { id: "asc" },
      select: { createdAt: true, buildingId: true, ownerTeamId: true, hp: true, maxHp: true, captured: true },
    }),
  ]);

  const packed = packReplay({
    startedAt: round.startedAt,
    endedAt: round.endedAt ?? now, // 還在玩的那局就播到現在
    teamOrder: teams.map((t) => t.id),
    splatters,
    hits,
    maxEvents: config.canvas3d.replayMaxEvents,
  });
  const teamOf = new Map(teams.map((t) => [t.id, t]));
  return {
    roundId: round.id,
    startedAt: round.startedAt,
    endedAt: round.endedAt, // null 就是這局還在玩
    result: round.result as RoundResult | null,
    bosses: bossesOf(round).map(bossView), // 那局的大魔王（回放的時候算分、畫圖示用）
    ...packed,
    teams: packed.teams.map((id) => teamOf.get(id) ?? { id, name: id, color: "#94a3b8" }),
  };
}

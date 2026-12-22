/**
 * 戰爭迷霧：每隊只看得到自己開過視野的格子，看過一次就一直看得到（直到這局結束）
 * 會開視野的時候：走過去、塗到、佔到高塔、用望遠鏡、技能打到的地方
 */
import { cellsAlongSegment, type CampusGrid, type LocalPoint } from "./geo";

/** pos 周圍 radius 公尺內的所有格子 */
export function revealAround(pos: LocalPoint, radius: number, g: CampusGrid): string[] {
  return cellsAlongSegment(pos, pos, radius, g).map((c) => c.id);
}

/** 還沒開視野的格子只給位置，把「是哪隊的」「有沒有護盾」藏起來 */
export function cellView<T extends { ownerTeamId: string | null; shieldUntil: Date | null }>(cell: T, visible: boolean) {
  return visible ? { ...cell, visible } : { ...cell, ownerTeamId: null, shieldUntil: null, visible };
}

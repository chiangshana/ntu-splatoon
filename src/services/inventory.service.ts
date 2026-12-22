/**
 * 背包：看自己有什麼道具、用道具
 * 還有給別的檔案用的「加道具」（神廟、交易會用）跟「扣道具」
 *
 * 道具有哪些、效果是什麼，在 domain/catalog.ts 改
 */
import type { GridCell } from "@prisma/client";
import { config } from "../config";
import { prisma, type Tx } from "../db";
import { findItem, ITEM_CATALOG } from "../domain/catalog";
import { toLocal } from "../domain/geo";
import { planItemUse, type ItemUseRefusal } from "../domain/items";
import { revealAround } from "../domain/visibility";
import { AppError } from "../lib/errors";
import { freshPosition, lockPlayer } from "./player.service";
import { lockCells, shieldCells, withMapChanges } from "./territory.service";

// 不能用的時候要回給玩家看的話
const REFUSAL_TEXT: Record<ItemUseRefusal, string> = {
  NEED_TARGET: "這個道具要指定格子（cellId）",
  NOT_OUR_CELL: "只能用在自己隊的格子",
  ALREADY_SHIELDED: "這格的護盾還比較久，不用再加",
  INK_FULL: "墨水已經是滿的",
};

/** GET /items：所有道具的清單（交易時選「想要什麼」用） */
export function listCatalog() {
  return ITEM_CATALOG.map(({ code, name, description, tradable }) => ({ code, name, description, tradable: tradable ?? true }));
}

/** GET /inventory：自己背包裡有什麼，數量是 0 的不會出現 */
export async function getInventory(playerId: string) {
  const rows = await prisma.inventoryItem.findMany({
    where: { playerId, quantity: { gt: 0 } },
    include: { item: true },
    orderBy: { itemCode: "asc" },
  });
  return rows.map((r) => ({
    code: r.itemCode,
    name: r.item.name,
    description: r.item.description,
    tradable: r.item.tradable,
    quantity: r.quantity,
  }));
}

/** 給玩家道具（本來沒有就新增一筆，有的話就加上去） */
export async function grantItem(tx: Tx, playerId: string, itemCode: string, quantity: number): Promise<void> {
  await tx.inventoryItem.upsert({
    where: { playerId_itemCode: { playerId, itemCode } },
    create: { playerId, itemCode, quantity },
    update: { quantity: { increment: quantity } },
  });
}

/**
 * 扣玩家的道具，不夠的話就丟錯誤
 * 寫法是「數量夠的話才扣」一步做完，不是先查再扣，這樣兩個人同時扣也不會扣成負的
 */
export async function takeItem(tx: Tx, playerId: string, itemCode: string, quantity: number): Promise<void> {
  const { count } = await tx.inventoryItem.updateMany({
    where: { playerId, itemCode, quantity: { gte: quantity } },
    data: { quantity: { decrement: quantity } },
  });
  if (count === 0) throw new AppError(409, "NOT_ENOUGH_ITEMS", `${itemCode} 不夠`);
}

/** POST /inventory/:code/use：用一個道具。護盾要指定格子（cellId） */
export async function useItem(playerId: string, code: string, opts: { cellId?: string }, now = new Date()) {
  const def = findItem(code);
  if (!def) throw new AppError(404, "NOT_FOUND", "沒有這個道具");

  return withMapChanges(async (tx, changes) => {
    const player = await lockPlayer(tx, playerId, now);
    let target: GridCell | null = null;
    if (opts.cellId) {
      await lockCells(tx, [opts.cellId]);
      target = await tx.gridCell.findUnique({ where: { id: opts.cellId } });
      if (!target) throw new AppError(404, "NOT_FOUND", "沒有這一格");
    }

    // 先問 domain/items.ts「這個道具現在用下去要做什麼」，不能用的話它會說原因
    const plan = planItemUse(def.effect, {
      teamId: player.teamId,
      ink: player.ink,
      maxInk: config.game.maxInk,
      now,
      target,
    });
    if (!plan.ok) throw new AppError(409, plan.reason, REFUSAL_TEXT[plan.reason]);

    const { action } = plan;
    switch (action.kind) {
      case "SHIELD_CELL":
        await shieldCells(tx, changes, player.teamId, [action.cellId], action.until);
        break;
      case "ADD_INK":
        await tx.player.update({ where: { id: playerId }, data: { ink: { increment: action.amount } } });
        break;
      case "REVEAL": {
        const here = toLocal(freshPosition(player, now), config.campus);
        changes.reveal(player.teamId, revealAround(here, action.radiusMeters, config.campus));
        break;
      }
    }
    // 道具最後才扣：萬一道具其實不夠，會在這裡丟錯，整包動作取消，上面做的都不算
    await takeItem(tx, playerId, code, 1);
    return { used: code, action };
  });
}

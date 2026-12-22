/**
 * 玩家之間交換道具
 *
 * 發起交易的時候只先看一下你有沒有那些道具，不會先扣
 * 真的扣跟給是在對方按「接受」的那一刻，兩邊一起換，任何一邊不夠就整筆不算
 */
import type { Prisma, Trade, TradeStatus } from "@prisma/client";
import { prisma, type Tx } from "../db";
import { findItem } from "../domain/catalog";
import { publish } from "../events";
import { AppError } from "../lib/errors";
import { grantItem, takeItem } from "./inventory.service";
import { lockPlayers } from "./player.service";

interface ItemLine {
  code: string; // 道具代號，例如 SHIELD
  quantity: number;
}

export interface TradeOffer {
  give: ItemLine[]; // 發起的人要給出去的
  want: ItemLine[]; // 發起的人想拿到的
}

/** GET /trades：跟自己有關的交易（自己發的、別人發給自己的），最新的在前面 */
export async function listTrades(playerId: string) {
  return prisma.trade.findMany({
    where: { OR: [{ fromId: playerId }, { toId: playerId }] },
    include: { from: { select: { id: true, nickname: true } }, to: { select: { id: true, nickname: true } } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}

/** POST /trades：發起交易，對方會收到 trade:incoming */
export async function createTrade(fromId: string, input: { toNickname: string } & TradeOffer) {
  const to = await prisma.player.findUnique({ where: { nickname: input.toNickname } });
  if (!to) throw new AppError(404, "NOT_FOUND", "找不到這個玩家");
  if (to.id === fromId) throw new AppError(400, "SELF_TRADE", "不能跟自己交易");

  for (const line of [...input.give, ...input.want]) {
    const def = findItem(line.code);
    if (!def) throw new AppError(400, "UNKNOWN_ITEM", `沒有 ${line.code} 這個道具`);
    if (def.tradable === false) throw new AppError(400, "NOT_TRADABLE", `${def.name} 不能交易`);
  }
  // 先看一下自己有沒有，免得對方按了接受才發現不夠；真的扣是在對方接受的時候
  for (const line of input.give) {
    const owned = await prisma.inventoryItem.findUnique({
      where: { playerId_itemCode: { playerId: fromId, itemCode: line.code } },
    });
    if (!owned || owned.quantity < line.quantity) throw new AppError(409, "NOT_ENOUGH_ITEMS", `${line.code} 不夠`);
  }

  const offer: TradeOffer = { give: input.give, want: input.want };
  const trade = await prisma.trade.create({
    data: { fromId, toId: to.id, offer: offer as unknown as Prisma.InputJsonValue },
  });
  publish([{ to: { player: to.id }, event: "trade:incoming", payload: { tradeId: trade.id, fromId, offer } }]);
  return trade;
}

/** POST /trades/:id/accept：被邀請的人按接受，兩邊的道具在這裡真的交換 */
export async function acceptTrade(playerId: string, tradeId: string) {
  const trade = await prisma.$transaction(async (tx) => {
    const trade = await closeTrade(tx, tradeId, { toId: playerId }, "ACCEPTED");
    await lockPlayers(tx, [trade.fromId, trade.toId]);
    const offer = trade.offer as unknown as TradeOffer;
    // 任何一邊道具不夠，takeItem 會丟錯誤，整包取消，這筆交易也會維持「等對方回覆」
    for (const l of offer.give) {
      await takeItem(tx, trade.fromId, l.code, l.quantity);
      await grantItem(tx, trade.toId, l.code, l.quantity);
    }
    for (const l of offer.want) {
      await takeItem(tx, trade.toId, l.code, l.quantity);
      await grantItem(tx, trade.fromId, l.code, l.quantity);
    }
    return trade;
  });
  notifyTrade(trade);
  return trade;
}

/** POST /trades/:id/reject：被邀請的人按拒絕 */
export async function rejectTrade(playerId: string, tradeId: string) {
  const trade = await closeTrade(prisma, tradeId, { toId: playerId }, "REJECTED");
  notifyTrade(trade);
  return trade;
}

/** POST /trades/:id/cancel：發起的人自己取消 */
export async function cancelTrade(playerId: string, tradeId: string) {
  const trade = await closeTrade(prisma, tradeId, { fromId: playerId }, "CANCELLED");
  notifyTrade(trade);
  return trade;
}

/**
 * 把還在「等對方回覆」的交易改成 status
 * 寫法是「還在等回覆、而且是你可以按的，才改」一步做完，
 * 所以同時按兩次接受，只有一次會成功，另一次會拿到 TRADE_CLOSED
 */
async function closeTrade(
  db: Tx,
  tradeId: string,
  who: { fromId: string } | { toId: string },
  status: TradeStatus,
): Promise<Trade> {
  const { count } = await db.trade.updateMany({ where: { id: tradeId, status: "PENDING", ...who }, data: { status } });
  if (count === 0) throw new AppError(409, "TRADE_CLOSED", "這筆交易不存在、已經結束了，或不是你可以操作的");
  return db.trade.findUniqueOrThrow({ where: { id: tradeId } });
}

// 交易有結果了，兩邊都通知一下
function notifyTrade(trade: Trade): void {
  const payload = { tradeId: trade.id, status: trade.status };
  publish([
    { to: { player: trade.fromId }, event: "trade:updated", payload },
    { to: { player: trade.toId }, event: "trade:updated", payload },
  ]);
}

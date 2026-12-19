/**
 * 道具用下去會發生什麼
 * 這裡只決定「要做什麼」或「為什麼不能用」，真的去改資料庫是 inventory.service.ts 的事
 */
import type { ItemEffect } from "./catalog";
import { canShield, type CellState } from "./territory";

/** 判斷能不能用需要知道的東西 */
export interface ItemUseContext {
  teamId: string;
  ink: number;
  maxInk: number;
  now: Date;
  target: (CellState & { id: string }) | null; // 護盾要加在哪一格
}

// 決定好要做的事：幫某格加護盾、加墨水、開視野
export type ItemAction =
  | { kind: "SHIELD_CELL"; cellId: string; until: Date }
  | { kind: "ADD_INK"; amount: number }
  | { kind: "REVEAL"; radiusMeters: number };

// 不能用的原因：沒指定格子、不是自己隊的格子、那格護盾已經比較久了、墨水已經滿了
export type ItemUseRefusal = "NEED_TARGET" | "NOT_OUR_CELL" | "ALREADY_SHIELDED" | "INK_FULL";

export type ItemUsePlan = { ok: true; action: ItemAction } | { ok: false; reason: ItemUseRefusal };

export function planItemUse(effect: ItemEffect, ctx: ItemUseContext): ItemUsePlan {
  switch (effect.kind) {
    case "SHIELD": {
      const { target } = ctx;
      if (!target) return { ok: false, reason: "NEED_TARGET" };
      if (target.ownerTeamId !== ctx.teamId) return { ok: false, reason: "NOT_OUR_CELL" };
      const until = new Date(ctx.now.getTime() + effect.durationSec * 1000);
      if (!canShield(target, ctx.teamId, until)) return { ok: false, reason: "ALREADY_SHIELDED" };
      return { ok: true, action: { kind: "SHIELD_CELL", cellId: target.id, until } };
    }
    case "INK_REFILL": {
      // 補到滿為止，不會超過上限
      const amount = Math.min(effect.amount, ctx.maxInk - ctx.ink);
      if (amount <= 0) return { ok: false, reason: "INK_FULL" };
      return { ok: true, action: { kind: "ADD_INK", amount } };
    }
    case "REVEAL":
      return { ok: true, action: { kind: "REVEAL", radiusMeters: effect.radiusMeters } };
  }
}

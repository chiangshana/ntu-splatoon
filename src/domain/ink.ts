/**
 * 墨水會慢慢自己回：每 everySec 秒回 amount，最多回到 max
 *
 * 做法不是真的每 10 秒去改一次資料庫（人一多會很累），
 * 而是記一個「從什麼時候開始算回復」的時間（since），
 * 等到玩家要用墨水的時候，再一次算出這段時間應該回多少
 */

export interface InkRegenRule {
  max: number; // 上限
  amount: number; // 每次回多少
  everySec: number; // 幾秒回一次
}

/**
 * 回傳補完之後的墨水，跟新的 since
 * 例如過了 25 秒，會回 2 次（20 秒的份），剩下的 5 秒留著，下次接著算，不會因為中間有動作就不見
 * 已經滿了的話，since 就一直跟著現在走，這樣之後用掉墨水才不會一口氣補回來
 */
export function regenInk(ink: number, since: Date, now: Date, rule: InkRegenRule): { ink: number; since: Date } {
  if (ink >= rule.max || rule.amount <= 0) return { ink, since: now };
  const stepMs = rule.everySec * 1000;
  const steps = Math.floor((now.getTime() - since.getTime()) / stepMs); // 這段時間可以回幾次
  if (steps <= 0) return { ink, since };
  const next = Math.min(rule.max, ink + steps * rule.amount);
  return next >= rule.max ? { ink: next, since: now } : { ink: next, since: new Date(since.getTime() + steps * stepMs) };
}

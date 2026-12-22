/**
 * 擋別人一直亂試密碼
 *
 * 手機版（npm run demo:online）的網址是公開的，拿到網址的人都連得進來
 * 如果有人一直猜同學的密碼：同一個帳號在 windowSec 秒內錯了 maxFails 次，就先不給試，
 * 要等到這段時間過了才能再試。登入成功就重新算
 *
 * 只記在記憶體裡，後端重開就歸零（只是要擋亂試，不用存進資料庫）
 * 這裡只做計算、不碰資料庫，測試在 test/attempts.test.ts
 */
export interface AttemptRule {
  maxFails: number; // 錯幾次就擋
  windowSec: number; // 從第一次錯開始算，幾秒內
}

export class FailedAttempts {
  private readonly rule: AttemptRule;
  // 帳號 → { 錯幾次了, 第一次錯是什麼時候 }
  private readonly records = new Map<string, { count: number; since: number }>();

  constructor(rule: AttemptRule) {
    this.rule = rule;
  }

  /** 這個帳號現在被擋住的話，回傳幾點可以再試；沒被擋就回傳 null */
  blockedUntil(key: string, now: Date): Date | null {
    const r = this.current(key, now);
    if (!r || r.count < this.rule.maxFails) return null;
    return new Date(r.since + this.rule.windowSec * 1000);
  }

  /** 記一次密碼錯 */
  fail(key: string, now: Date): void {
    const r = this.current(key, now);
    if (r) r.count += 1;
    else this.records.set(key, { count: 1, since: now.getTime() });
    // 紀錄太多的話順便把過期的清掉，不然記憶體會一直長
    if (this.records.size > 1000) for (const k of [...this.records.keys()]) this.current(k, now);
  }

  /** 登入成功就重新算 */
  clear(key: string): void {
    this.records.delete(key);
  }

  // 拿這個帳號的紀錄，已經過了 windowSec 的就當作沒有
  private current(key: string, now: Date) {
    const r = this.records.get(key);
    if (!r) return null;
    if (now.getTime() - r.since >= this.rule.windowSec * 1000) {
      this.records.delete(key);
      return null;
    }
    return r;
  }
}

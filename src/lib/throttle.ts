/**
 * 「同一個人太常送就少送一點，但最後一次一定要送到」的小工具
 *
 * 用在隊友位置：手機或 demo 頁可能一秒送好幾次位置，每次都轉給全隊太浪費，
 * 所以同一個人每 everyMs 最多轉一次。中間來的先記著最新的那個，時間到再送出去，
 * 這樣人停下來的時候，隊友看到的一定是他最後停的位置，不會卡在半路
 */
export class LatestThrottle<T> {
  private lastSent = new Map<string, number>();
  private pending = new Map<string, { value: T; timer: ReturnType<typeof setTimeout> }>();

  constructor(
    private readonly everyMs: number,
    private readonly send: (key: string, value: T) => void,
  ) {}

  /** 有新的值。可以送就馬上送，還不能送就記著，等時間到送最新的那個 */
  push(key: string, value: T): void {
    const waiting = this.pending.get(key);
    if (waiting) {
      waiting.value = value;
      return;
    }
    const wait = (this.lastSent.get(key) ?? -Infinity) + this.everyMs - Date.now();
    if (wait <= 0) {
      this.fire(key, value);
      return;
    }
    const timer = setTimeout(() => {
      const latest = this.pending.get(key);
      this.pending.delete(key);
      if (latest) this.fire(key, latest.value);
    }, wait);
    timer.unref?.(); // 後端要關的時候不用等它
    this.pending.set(key, { value, timer });
  }

  /** 還沒送出去的就不要送了（例如他剛關掉分享位置） */
  cancel(key: string): void {
    const waiting = this.pending.get(key);
    if (!waiting) return;
    clearTimeout(waiting.timer);
    this.pending.delete(key);
  }

  private fire(key: string, value: T): void {
    this.lastSent.set(key, Date.now());
    this.send(key, value);
  }
}

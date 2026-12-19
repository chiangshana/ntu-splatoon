/**
 * 隊伍標記：在地圖上長按一個地方，跟隊友說「來這裡」「一起打這裡」
 *
 * 規則：
 * - 只能選下面這幾種，不能自己打字。這樣不怕有人在上面亂罵人，手機上也比較好按
 * - 只給同隊看（別隊、大螢幕都看不到），過 lifeSec 秒自己不見
 * - 每個人同時只會有一個標記，再標一次就換到新的地方，舊的直接拿掉
 * - 同一個人標完要等 cooldownSec 秒才能再標，免得有人一直狂按洗版
 *
 * 這個檔案是純規則，不碰資料庫：標記放在記憶體裡就好，反正幾十秒就沒了
 * 後端重開的話標記會全部不見，沒關係
 */

/** 可以標的種類，前端選單照這個順序排 */
export const PING_KINDS = [
  { id: "here", emoji: "📍", label: "來這裡" },
  { id: "attack", emoji: "🎯", label: "一起打這裡" },
  { id: "defend", emoji: "🛡️", label: "守住這裡" },
  { id: "danger", emoji: "⚠️", label: "小心，別隊在這" },
] as const;

export type PingKind = (typeof PING_KINDS)[number]["id"];
export const PING_KIND_IDS = PING_KINDS.map((k) => k.id) as [PingKind, ...PingKind[]];

export function pingKindById(id: PingKind) {
  return PING_KINDS.find((k) => k.id === id)!;
}

/** 一個標記。building 是標在哪棟建築上（標在空地就是 null） */
export interface Ping {
  id: number; // 越新的越大
  playerId: string;
  nickname: string;
  avatar: string;
  teamId: string;
  kind: PingKind;
  lat: number;
  lng: number;
  building: { id: string; name: string } | null;
  at: Date;
  expiresAt: Date;
}

export type NewPing = Omit<Ping, "id" | "at" | "expiresAt">;

export type PlaceResult = { ok: true; ping: Ping; replaced: Ping | null } | { ok: false; readyAt: Date };

/** 記著現在每個人的標記。一個後端只有一份（見 services/ping.service.ts） */
export class PingBoard {
  private byPlayer = new Map<string, Ping>();
  private readyAt = new Map<string, number>(); // 每個人什麼時候可以再標（毫秒）
  private nextId = 1;

  /** 標一個新的。還在冷卻就不放，回傳什麼時候可以再標 */
  place(input: NewPing, rules: { lifeMs: number; cooldownMs: number }, now: Date): PlaceResult {
    const t = now.getTime();
    const ready = this.readyAt.get(input.playerId) ?? 0;
    if (ready > t) return { ok: false, readyAt: new Date(ready) };
    const replaced = this.alive(this.byPlayer.get(input.playerId), t);
    const ping: Ping = { ...input, id: this.nextId++, at: now, expiresAt: new Date(t + rules.lifeMs) };
    this.byPlayer.set(input.playerId, ping);
    this.readyAt.set(input.playerId, t + rules.cooldownMs);
    return { ok: true, ping, replaced };
  }

  /** 收回自己的標記。本來就沒有（或已經過期）回 null */
  remove(playerId: string, now: Date): Ping | null {
    const ping = this.alive(this.byPlayer.get(playerId), now.getTime());
    this.byPlayer.delete(playerId);
    return ping;
  }

  /** 某一隊現在還在的標記，舊的在前面。順便把過期的清掉 */
  forTeam(teamId: string, now: Date): Ping[] {
    this.prune(now);
    return [...this.byPlayer.values()].filter((p) => p.teamId === teamId).sort((a, b) => a.id - b.id);
  }

  /** 一局結束：全部清掉（冷卻也歸零） */
  clear(): void {
    this.byPlayer.clear();
    this.readyAt.clear();
  }

  /** 過期的標記、冷卻已經過了的紀錄都丟掉，記憶體才不會一直長 */
  prune(now: Date): void {
    const t = now.getTime();
    for (const [id, p] of this.byPlayer) if (p.expiresAt.getTime() <= t) this.byPlayer.delete(id);
    for (const [id, ready] of this.readyAt) if (ready <= t) this.readyAt.delete(id);
  }

  private alive(ping: Ping | undefined, t: number): Ping | null {
    return ping && ping.expiresAt.getTime() > t ? ping : null;
  }
}

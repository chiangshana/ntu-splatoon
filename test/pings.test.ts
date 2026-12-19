// 測隊伍標記的規則：冷卻、一個人只有一個、過期、只給同一隊
import { describe, expect, it } from "vitest";
import { PING_KIND_IDS, PING_KINDS, PingBoard, pingKindById, type NewPing } from "../src/domain/pings";

const rules = { lifeMs: 30_000, cooldownMs: 3_000 };
const at = (sec: number) => new Date(Date.UTC(2026, 11, 19, 12, 0, sec));

function ping(playerId: string, teamId: string, extra: Partial<NewPing> = {}): NewPing {
  return { playerId, nickname: playerId, avatar: "raccoon", teamId, kind: "here", lat: 25.017, lng: 121.54, building: null, ...extra };
}

function placed(board: PingBoard, p: NewPing, now: Date) {
  const r = board.place(p, rules, now);
  if (!r.ok) throw new Error(`應該要放得進去，結果要等到 ${r.readyAt.toISOString()}`);
  return r;
}

describe("標記的種類", () => {
  it("每種都有 id、emoji、中文，id 不重複", () => {
    expect(PING_KINDS.length).toBeGreaterThanOrEqual(3);
    expect(new Set(PING_KIND_IDS).size).toBe(PING_KINDS.length);
    for (const k of PING_KINDS) {
      expect(k.emoji).not.toBe("");
      expect(k.label).not.toBe("");
      expect(pingKindById(k.id)).toBe(k);
    }
  });
});

describe("放標記", () => {
  it("放好之後有編號、時間、過期時間，同隊拿得到", () => {
    const board = new PingBoard();
    const r = placed(board, ping("a", "pink"), at(0));
    expect(r.ping.id).toBeGreaterThan(0);
    expect(r.ping.at).toEqual(at(0));
    expect(r.ping.expiresAt).toEqual(at(30));
    expect(r.replaced).toBeNull();
    expect(board.forTeam("pink", at(1)).map((p) => p.playerId)).toEqual(["a"]);
  });

  it("別隊拿不到", () => {
    const board = new PingBoard();
    placed(board, ping("a", "pink"), at(0));
    expect(board.forTeam("cyan", at(1))).toEqual([]);
  });

  it("標太快會被擋，回傳什麼時候可以再標；時間到就可以", () => {
    const board = new PingBoard();
    placed(board, ping("a", "pink"), at(0));
    const again = board.place(ping("a", "pink"), rules, at(2));
    expect(again).toEqual({ ok: false, readyAt: at(3) });
    expect(board.place(ping("a", "pink"), rules, at(3)).ok).toBe(true);
  });

  it("冷卻是每個人自己的，別人不受影響", () => {
    const board = new PingBoard();
    placed(board, ping("a", "pink"), at(0));
    expect(board.place(ping("b", "pink"), rules, at(0)).ok).toBe(true);
  });

  it("一個人同時只有一個：再標一次，舊的被換掉，編號變大", () => {
    const board = new PingBoard();
    const first = placed(board, ping("a", "pink", { kind: "here" }), at(0));
    const second = placed(board, ping("a", "pink", { kind: "attack" }), at(5));
    expect(second.replaced?.id).toBe(first.ping.id);
    expect(second.ping.id).toBeGreaterThan(first.ping.id);
    expect(board.forTeam("pink", at(6)).map((p) => p.kind)).toEqual(["attack"]);
  });

  it("舊的已經過期了，就不算被換掉", () => {
    const board = new PingBoard();
    placed(board, ping("a", "pink"), at(0));
    expect(placed(board, ping("a", "pink"), at(40)).replaced).toBeNull();
  });

  it("舊的在前面", () => {
    const board = new PingBoard();
    placed(board, ping("b", "pink"), at(0));
    placed(board, ping("a", "pink"), at(1));
    expect(board.forTeam("pink", at(2)).map((p) => p.playerId)).toEqual(["b", "a"]);
  });
});

describe("過期、收回、清掉", () => {
  it("過了 30 秒就不見", () => {
    const board = new PingBoard();
    placed(board, ping("a", "pink"), at(0));
    expect(board.forTeam("pink", at(29))).toHaveLength(1);
    expect(board.forTeam("pink", at(30))).toEqual([]);
  });

  it("收回自己的：回傳收掉的那個，再收一次是 null", () => {
    const board = new PingBoard();
    const r = placed(board, ping("a", "pink"), at(0));
    expect(board.remove("a", at(1))?.id).toBe(r.ping.id);
    expect(board.remove("a", at(1))).toBeNull();
    expect(board.forTeam("pink", at(1))).toEqual([]);
  });

  it("已經過期的收回也是 null（不用再通知隊友）", () => {
    const board = new PingBoard();
    placed(board, ping("a", "pink"), at(0));
    expect(board.remove("a", at(31))).toBeNull();
  });

  it("收回不會讓冷卻歸零", () => {
    const board = new PingBoard();
    placed(board, ping("a", "pink"), at(0));
    board.remove("a", at(1));
    expect(board.place(ping("a", "pink"), rules, at(2)).ok).toBe(false);
  });

  it("一局結束全部清掉，冷卻也歸零", () => {
    const board = new PingBoard();
    placed(board, ping("a", "pink"), at(0));
    placed(board, ping("b", "cyan"), at(0));
    board.clear();
    expect(board.forTeam("pink", at(1))).toEqual([]);
    expect(board.forTeam("cyan", at(1))).toEqual([]);
    expect(board.place(ping("a", "pink"), rules, at(1)).ok).toBe(true);
  });
});

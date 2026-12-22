// 測擋亂試密碼：錯太多次會被擋、時間過了可以再試、登入成功重新算
import { describe, expect, it } from "vitest";
import { FailedAttempts } from "../src/domain/attempts";

const at = (sec: number) => new Date(Date.UTC(2026, 10, 11, 12, 0, sec));
const rule = { maxFails: 3, windowSec: 60 };

describe("FailedAttempts", () => {
  it("還沒錯到上限就不擋", () => {
    const f = new FailedAttempts(rule);
    f.fail("alice", at(0));
    f.fail("alice", at(1));
    expect(f.blockedUntil("alice", at(2))).toBeNull();
  });

  it("錯到上限就擋，擋到第一次錯之後的 windowSec 秒", () => {
    const f = new FailedAttempts(rule);
    for (const s of [0, 10, 20]) f.fail("alice", at(s));
    expect(f.blockedUntil("alice", at(21))).toEqual(at(60));
  });

  it("時間過了就可以再試，而且重新算", () => {
    const f = new FailedAttempts(rule);
    for (const s of [0, 10, 20]) f.fail("alice", at(s));
    expect(f.blockedUntil("alice", at(60))).toBeNull();
    f.fail("alice", at(61));
    expect(f.blockedUntil("alice", at(62))).toBeNull();
  });

  it("每個帳號分開算", () => {
    const f = new FailedAttempts(rule);
    for (const s of [0, 1, 2]) f.fail("alice", at(s));
    expect(f.blockedUntil("bob", at(3))).toBeNull();
  });

  it("登入成功就重新算", () => {
    const f = new FailedAttempts(rule);
    f.fail("alice", at(0));
    f.fail("alice", at(1));
    f.clear("alice");
    f.fail("alice", at(2));
    expect(f.blockedUntil("alice", at(3))).toBeNull();
  });
});

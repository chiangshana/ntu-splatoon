// 測「太常送就少送一點，但最後一次一定送到」（隊友位置用的）
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LatestThrottle } from "../src/lib/throttle";

describe("LatestThrottle", () => {
  let sent: [string, number][];
  let t: LatestThrottle<number>;

  beforeEach(() => {
    vi.useFakeTimers();
    sent = [];
    t = new LatestThrottle<number>(1000, (key, value) => sent.push([key, value]));
  });
  afterEach(() => vi.useRealTimers());

  it("第一次馬上送", () => {
    t.push("a", 1);
    expect(sent).toEqual([["a", 1]]);
  });

  it("一秒內來好幾次，先記著，時間到只送最新的那個", () => {
    t.push("a", 1);
    t.push("a", 2);
    t.push("a", 3);
    expect(sent).toEqual([["a", 1]]);
    vi.advanceTimersByTime(1000);
    expect(sent).toEqual([["a", 1], ["a", 3]]);
  });

  it("不同人分開算，不會互相擋", () => {
    t.push("a", 1);
    t.push("b", 9);
    expect(sent).toEqual([["a", 1], ["b", 9]]);
  });

  it("隔夠久就又可以馬上送", () => {
    t.push("a", 1);
    vi.advanceTimersByTime(1500);
    t.push("a", 2);
    expect(sent).toEqual([["a", 1], ["a", 2]]);
  });

  it("cancel 之後，還沒送的就不送了", () => {
    t.push("a", 1);
    t.push("a", 2);
    t.cancel("a");
    vi.advanceTimersByTime(5000);
    expect(sent).toEqual([["a", 1]]);
  });
});

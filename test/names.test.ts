// 測免密碼進場的預設名字：「形容詞 + 動物」，不能太長、不能重複，被用了就加數字；還有從名字找角色
import { describe, expect, it } from "vitest";
import { AVATARS, NAME_ADJECTIVES, NAME_ANIMALS, avatarOf, randomName, withNumberIfTaken } from "../src/domain/names";

describe("avatarOf", () => {
  const p = (nickname: string, avatar: string | null = null, id = "player-1") => ({ id, nickname, avatar });

  it("自己選過角色就用選的", () => {
    expect(avatarOf(p("匿名的浣熊", "octopus"))).toBe("octopus");
  });

  it("沒選過就用名字裡的動物", () => {
    expect(avatarOf(p("匿名的浣熊"))).toBe("raccoon");
    expect(avatarOf(p("喝珍奶的烏賊3"))).toBe("squid");
  });

  it("名字長的動物先比：企鵝不會被當成鵝、鵝還是鵝", () => {
    expect(avatarOf(p("害羞的企鵝"))).toBe("penguin");
    expect(avatarOf(p("醉月湖的鵝"))).toBe("goose");
  });

  it("名字裡沒有動物：用玩家 id 算一隻，同一個人每次都一樣，而且是清單裡有的", () => {
    const a = avatarOf(p("alice", null, "cm123"));
    expect(avatarOf(p("alice", null, "cm123"))).toBe(a);
    expect(AVATARS.some((x) => x.id === a)).toBe(true);
  });

  it("資料庫裡存了已經不存在的角色，就當成沒選過", () => {
    expect(avatarOf(p("匿名的浣熊", "dragon"))).toBe("raccoon");
  });

  it("角色的 id 跟中文名字都沒有重複", () => {
    expect(new Set(AVATARS.map((a) => a.id)).size).toBe(AVATARS.length);
    expect(new Set(AVATARS.map((a) => a.name)).size).toBe(AVATARS.length);
  });
});

describe("randomName", () => {
  it("亂數是 0 的時候是第一個形容詞 + 第一個動物，就是「匿名的浣熊」", () => {
    expect(randomName(() => 0)).toBe("匿名的浣熊");
  });

  it("亂數剛好是 1 也不會超出清單", () => {
    expect(randomName(() => 1)).toBe(`${NAME_ADJECTIVES.at(-1)}${NAME_ANIMALS.at(-1)}`);
  });

  it("每一種組合都不超過 20 個字（暱稱的上限）", () => {
    for (const a of NAME_ADJECTIVES) for (const b of NAME_ANIMALS) expect(`${a}${b}`.length).toBeLessThanOrEqual(20);
  });

  it("清單裡沒有重複的，組合至少有 400 種，人多也不太會撞名", () => {
    expect(new Set(NAME_ADJECTIVES).size).toBe(NAME_ADJECTIVES.length);
    expect(new Set(NAME_ANIMALS).size).toBe(NAME_ANIMALS.length);
    expect(NAME_ADJECTIVES.length * NAME_ANIMALS.length).toBeGreaterThanOrEqual(400);
  });
});

describe("withNumberIfTaken", () => {
  it("沒人用就直接用", () => {
    expect(withNumberIfTaken("匿名的浣熊", new Set())).toBe("匿名的浣熊");
  });

  it("有人用了就從 2 開始加數字，跳過也被用掉的", () => {
    expect(withNumberIfTaken("匿名的浣熊", new Set(["匿名的浣熊"]))).toBe("匿名的浣熊2");
    expect(withNumberIfTaken("匿名的浣熊", new Set(["匿名的浣熊", "匿名的浣熊2", "匿名的浣熊3"]))).toBe("匿名的浣熊4");
  });
});

/**
 * 免密碼進場的預設名字：「形容詞 + 動物」，像 Google 文件共編會出現的「匿名的浣熊」
 * 名字裡的動物同時也是這個人的角色（地圖上站在你位置的那隻）
 *
 * 一打開名字畫面就先幫你填好一個，不喜歡可以按「換一個」，或自己改
 * 這裡只負責「組名字」跟「從名字找角色」，挑一個還沒人用的是 services/player.service.ts 的 suggestNickname
 * 想加名字直接加在下面兩個清單就好（組起來最多 20 個字，test/names.test.ts 會檢查）
 */

// 形容詞，最後都是「的」
export const NAME_ADJECTIVES = [
  "匿名的",
  "迷路的",
  "趕上課的",
  "熬夜的",
  "愛睡覺的",
  "剛下課的",
  "吃飽的",
  "害羞的",
  "好奇的",
  "勇敢的",
  "開心的",
  "淋到雨的",
  "排隊的",
  "騎腳踏車的",
  "找教室的",
  "喝珍奶的",
  "躲太陽的",
  "散步的",
  "認真的",
  "忙碌的",
] as const;

/**
 * 角色（動物）。有幾種是台大校園裡真的看得到的（松鼠、白鷺鷥、五色鳥、藍鵲、醉月湖的鵝），還有漆彈遊戲的烏賊、章魚
 * - id：給程式用的英文代號，前端用它對應 3D 模型（例如 models/raccoon.glb），改了前端會找不到
 * - name：中文名字，組預設名字用
 * - emoji：還沒有 3D 模型的時候先用這個顯示（2D demo 頁就是用這個）。沒有剛好的 emoji 的就找個像的
 */
export const AVATARS = [
  { id: "raccoon", name: "浣熊", emoji: "🦝" },
  { id: "capybara", name: "水豚", emoji: "🐹" },
  { id: "squirrel", name: "松鼠", emoji: "🐿️" },
  { id: "egret", name: "白鷺鷥", emoji: "🕊️" },
  { id: "barbet", name: "五色鳥", emoji: "🦜" },
  { id: "magpie", name: "藍鵲", emoji: "🐦" },
  { id: "leopard-cat", name: "石虎", emoji: "🐆" },
  { id: "black-bear", name: "黑熊", emoji: "🐻" },
  { id: "pangolin", name: "穿山甲", emoji: "🐾" },
  { id: "penguin", name: "企鵝", emoji: "🐧" },
  { id: "shiba", name: "柴犬", emoji: "🐕" },
  { id: "orange-cat", name: "橘貓", emoji: "🐈" },
  { id: "duck", name: "鴨子", emoji: "🦆" },
  { id: "goose", name: "鵝", emoji: "🪿" },
  { id: "otter", name: "海獺", emoji: "🦦" },
  { id: "fox", name: "狐狸", emoji: "🦊" },
  { id: "owl", name: "貓頭鷹", emoji: "🦉" },
  { id: "hedgehog", name: "刺蝟", emoji: "🦔" },
  { id: "sloth", name: "樹懶", emoji: "🦥" },
  { id: "koala", name: "無尾熊", emoji: "🐨" },
  { id: "red-panda", name: "小熊貓", emoji: "🐼" },
  { id: "squid", name: "烏賊", emoji: "🦑" },
  { id: "octopus", name: "章魚", emoji: "🐙" },
  { id: "jellyfish", name: "水母", emoji: "🪼" },
] as const;

export type AvatarId = (typeof AVATARS)[number]["id"];

export const NAME_ANIMALS = AVATARS.map((a) => a.name);

const AVATAR_IDS = new Set<string>(AVATARS.map((a) => a.id));

export function isAvatarId(id: string): id is AvatarId {
  return AVATAR_IDS.has(id);
}

/** 隨便組一個名字。random 是 0～1 之間的亂數，測試的時候可以固定 */
export function randomName(random: () => number = Math.random): string {
  const pick = <T>(list: readonly T[]) => list[Math.min(list.length - 1, Math.floor(random() * list.length))];
  return `${pick(NAME_ADJECTIVES)}${pick(NAME_ANIMALS)}`;
}

/**
 * base 這個名字沒人用就用它；有人用了就在後面加數字：匿名的浣熊2、匿名的浣熊3…
 * taken 是已經有人用的名字
 */
export function withNumberIfTaken(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const name = `${base}${n}`;
    if (!taken.has(name)) return name;
  }
}

// 名字比較長的先比，不然「企鵝」會被當成「鵝」
const BY_NAME_LENGTH = [...AVATARS].sort((a, b) => b.name.length - a.name.length);

/**
 * 這個人的角色：自己選過就用選的；沒選過的話，名字裡有動物就用那隻（「匿名的浣熊」就是浣熊），
 * 都沒有（自己取的名字、以前的帳號）就用玩家 id 算一隻，同一個人每次算出來都一樣
 */
export function avatarOf(player: { id: string; nickname: string; avatar: string | null }): AvatarId {
  if (player.avatar && isAvatarId(player.avatar)) return player.avatar;
  const fromName = BY_NAME_LENGTH.find((a) => player.nickname.includes(a.name));
  if (fromName) return fromName.id;
  let hash = 0;
  for (const ch of player.id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATARS[hash % AVATARS.length].id;
}

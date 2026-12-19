/**
 * 前端送進來的資料應該長什麼樣子（用 zod 這個套件檢查）
 * 格式不對的話會直接回 400 BAD_REQUEST，不會跑進後面的程式
 * REST 跟 Socket.IO 都用這裡的規則，要對 API 格式的話看這個檔案最快
 */
import { z } from "zod";
import { ABILITY_IDS } from "./domain/abilities";
import { AVATARS } from "./domain/names";
import { PING_KIND_IDS } from "./domain/pings";

// 登入：暱稱 1～20 個字、密碼至少 4 個字
export const loginSchema = z.object({
  nickname: z.string().trim().min(1).max(20),
  password: z.string().min(4).max(100),
  teamId: z.string().optional(), // 第一次登入（等於註冊）才需要；填 "random" 就是隨機分派（挑人最少的那隊）
});

// 進場：名字可以不給（後端幫你取一個），密碼可填可不填
export const guestSchema = z.object({
  nickname: z.string().trim().max(20).optional(), // 沒給、或是空白，就用後端取的預設名字
  teamId: z.string().optional(), // 沒給、或是 "random"，就是隨機分派
  // 有填的話至少 4 個字；空字串當作沒填（表單的密碼欄空著送出來就是空字串）
  password: z.union([z.literal(""), z.string().min(4).max(100)]).optional(),
});

// 設定密碼（綁定帳號），之後換手機也能用「名字 + 密碼」登入
export const setPasswordSchema = z.object({
  password: z.string().min(4).max(100), // 新的密碼，至少 4 個字
  oldPassword: z.string().max(100).optional(), // 已經設過密碼、要改密碼的時候才要帶
});

// 回報位置
export const locationSchema = z.object({
  lat: z.number().min(-90).max(90), // 緯度
  lng: z.number().min(-180).max(180), // 經度
  accuracy: z.number().min(0), // GPS 誤差，單位公尺
  // 要不要順便塗 2D 的格子（每格花 5 墨水）。沒帶就是要（2D 頁面）；3D 畫布走路的時候傳 false，墨水才不會被格子吃掉
  claimGrid: z.boolean().optional(),
});

// 3D 畫布噴一發（規格書 v1.1 6.1）
export const paintShootSchema = z.object({
  lat: z.number().min(-90).max(90), // 落點
  lng: z.number().min(-180).max(180),
  mode: z.enum(["SINGLE", "BOMB", "TRAIL"]), // 單發、超大水彈、走路軌跡
  buildingId: z.string().max(64).optional(), // 點到的建築，例如 "way_123456"
});

// 隊伍標記：在地圖上標一個地方給隊友看（種類在 domain/pings.ts）
export const pingSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  kind: z.enum(PING_KIND_IDS), // here 來這裡、attack 一起打這裡、defend 守住這裡、danger 小心別隊
  buildingId: z.string().max(64).optional(), // 3D 地圖上點到的建築，沒給的話後端自己找最近的
});

// 放技能。對應前端那個 repo 的 cast(origin, direction, distance)；origin 不用傳，傳了也不會用
export const castSchema = z.object({
  ability: z.enum(ABILITY_IDS),
  direction: z.object({ x: z.number(), z: z.number() }), // 方向：x 往東、z 往南
  distance: z.number().min(0), // 多遠，公尺
});

// 用道具：護盾要指定格子
export const useItemSchema = z.object({
  cellId: z.string().optional(),
});

// 交易裡的一行：哪個道具、幾個。一次最多 10 行
const itemLines = z.array(z.object({ code: z.string(), quantity: z.number().int().min(1) })).max(10);

export const tradeSchema = z
  .object({
    toNickname: z.string(), // 要跟誰交易
    give: itemLines.default([]), // 我給對方的
    want: itemLines.default([]), // 我想要對方給我的
  })
  .refine((t) => t.give.length + t.want.length > 0, "give 跟 want 至少要有一個");

// 網址裡的局數，例如 /rounds/3/replay 的 3
export const roundIdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

// 主持人結束這一局：roundId 是要結束第幾局，不給就是現在這局
// nextBosses 是指定下一局的大魔王（建築 id，最多 5 棟），給空陣列就是下一局沒有，不給就隨機挑
export const endRoundSchema = z.object({
  roundId: z.number().int().positive().optional(),
  nextBosses: z.array(z.string().min(1).max(40)).max(5).optional(),
});

// PATCH /players/me：改自己的設定，只給要改的就好
export const updateMeSchema = z.object({
  avatar: z.enum(AVATARS.map((a) => a.id)).optional(), // 角色，要是 domain/names.ts 的 AVATARS 裡有的
  sharePosition: z.boolean().optional(), // 要不要把位置分享給隊友
  tutorialHidden: z.boolean().optional(), // 新手教學要不要收起來（true 收起來、false 重新打開）
});

// GET /qr.svg?text=...：要變成 QR code 的網址，只收英文、數字、符號，最多 300 個字
export const qrSchema = z.object({
  text: z.string().min(1).max(300).regex(/^[\x20-\x7e]+$/),
});

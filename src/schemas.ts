/**
 * 前端送進來的資料應該長什麼樣子（用 zod 這個套件檢查）
 * 格式不對的話會直接回 400 BAD_REQUEST，不會跑進後面的程式
 * REST 跟 Socket.IO 都用這裡的規則，要對 API 格式的話看這個檔案最快
 */
import { z } from "zod";
import { ABILITY_IDS } from "./domain/abilities";

// 登入：暱稱 1～20 個字、密碼至少 4 個字
export const loginSchema = z.object({
  nickname: z.string().trim().min(1).max(20),
  password: z.string().min(4).max(100),
  teamId: z.string().optional(), // 第一次登入（等於註冊）才需要；填 "random" 就是隨機分派（挑人最少的那隊）
});

// 回報位置
export const locationSchema = z.object({
  lat: z.number().min(-90).max(90), // 緯度
  lng: z.number().min(-180).max(180), // 經度
  accuracy: z.number().min(0), // GPS 誤差，單位公尺
  // 位置是從哪來的：手機 GPS（gps）還是測試的時候點地圖走路（manual）
  // 測試模式兩種都收；正式模式（PLAY_MODE=gps）只收 gps，沒帶也不收
  source: z.enum(["gps", "manual"]).optional(),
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

// 主持人結束這一局：roundId 是要結束第幾局，不給就是現在這局
export const endRoundSchema = z.object({
  roundId: z.number().int().positive().optional(),
});

// 玩家自己的 API（實際的事情在 services/player.service.ts、location.service.ts、teammate.service.ts、ping.service.ts）
import { Router } from "express";
import { config } from "../config";
import { playerIdOf } from "../middleware/auth";
import { locationSchema, pingSchema, setPasswordSchema, updateMeSchema } from "../schemas";
import { reportLocation } from "../services/location.service";
import { clearPing, listPings, sendPing } from "../services/ping.service";
import { getMe, setPassword, updateMe } from "../services/player.service";
import { getMyProgress } from "../services/progress.service";
import { listTeammates } from "../services/teammate.service";

export const playerRoutes = Router();

// GET /players/me：自己的資料（隊伍、墨水、有沒有設密碼、角色、有沒有分享位置）
playerRoutes.get("/me", async (req, res) => {
  res.json(await getMe(playerIdOf(req)));
});

// PATCH /players/me：改自己的設定 { avatar?, sharePosition?, tutorialHidden? }，只給要改的就好
playerRoutes.patch("/me", async (req, res) => {
  res.json(await updateMe(playerIdOf(req), updateMeSchema.parse(req.body ?? {})));
});

// GET /players/team：現在線上的隊友在哪（只有同隊、有分享位置、人在校園裡的）。之後隊友移動會推 teammate:moved
// freshSec：隊友超過這麼多秒沒動，前端就把他從地圖上拿掉
playerRoutes.get("/team", async (req, res) => {
  res.json({ teammates: await listTeammates(playerIdOf(req)), freshSec: config.game.teammates.freshSec });
});

// GET /players/team/pings：自己這隊現在還在的標記，還有可以選的種類。之後有人標會推 ping:placed
playerRoutes.get("/team/pings", async (req, res) => {
  res.json(await listPings(playerIdOf(req)));
});

// POST /players/team/pings：標一個地方給隊友看。平常走 Socket.IO 的 ping:send，即時連線斷掉的時候才用這個
playerRoutes.post("/team/pings", async (req, res) => {
  res.json(await sendPing(playerIdOf(req), pingSchema.parse(req.body)));
});

// DELETE /players/team/pings/mine：收回自己的標記
playerRoutes.delete("/team/pings/mine", (req, res) => {
  res.json(clearPing(playerIdOf(req)));
});

// GET /players/me/progress：自己的成就（全部列出來，沒解鎖的 unlockedAt 是 null）、這局任務的進度、新手教學做到哪
playerRoutes.get("/me/progress", async (req, res) => {
  res.json(await getMyProgress(playerIdOf(req)));
});

// POST /players/me/location：回報位置。平常是走 Socket.IO 的 location:update，即時連線斷掉的時候才用這個
playerRoutes.post("/me/location", async (req, res) => {
  res.json(await reportLocation(playerIdOf(req), locationSchema.parse(req.body)));
});

// POST /players/me/password：設定密碼（綁定帳號），設了之後換手機也能用名字 + 密碼登入
// 已經設過的話是改密碼，要一起給 oldPassword
playerRoutes.post("/me/password", async (req, res) => {
  res.json(await setPassword(playerIdOf(req), setPasswordSchema.parse(req.body)));
});

// 玩家自己的 API（實際的事情在 services/player.service.ts 跟 location.service.ts）
import { Router } from "express";
import { playerIdOf } from "../middleware/auth";
import { locationSchema } from "../schemas";
import { reportLocation } from "../services/location.service";
import { getMe } from "../services/player.service";

export const playerRoutes = Router();

// GET /players/me：自己的資料（隊伍、墨水）
playerRoutes.get("/me", async (req, res) => {
  res.json(await getMe(playerIdOf(req)));
});

// POST /players/me/location：回報位置。平常是走 Socket.IO 的 location:update，即時連線斷掉的時候才用這個
playerRoutes.post("/me/location", async (req, res) => {
  res.json(await reportLocation(playerIdOf(req), locationSchema.parse(req.body)));
});

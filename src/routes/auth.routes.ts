// 登入的 API（實際的事情在 services/player.service.ts）
import { Router } from "express";
import { guestSchema, loginSchema } from "../schemas";
import { guestLogin, login, suggestNickname } from "../services/player.service";

export const authRoutes = Router();

// GET /auth/name：名字畫面一打開先叫這個，拿一個預設名字（像「匿名的浣熊」），玩家可以直接用或自己改
authRoutes.get("/name", async (_req, res) => {
  res.json({ nickname: await suggestNickname() });
});

// POST /auth/guest：免密碼進場，給名字（可以不給）跟隊伍（可以不給），回 201 跟 token
authRoutes.post("/guest", async (req, res) => {
  res.status(201).json(await guestLogin(guestSchema.parse(req.body ?? {})));
});

// POST /auth/login：名字 + 密碼登入，第一次登入就是註冊。註冊回 201、登入回 200
authRoutes.post("/login", async (req, res) => {
  const result = await login(loginSchema.parse(req.body));
  res.status(result.created ? 201 : 200).json(result);
});

// 登入的 API（實際的事情在 services/player.service.ts）
import { Router } from "express";
import { loginSchema } from "../schemas";
import { login } from "../services/player.service";

export const authRoutes = Router();

// POST /auth/login：登入，第一次登入就是註冊。註冊回 201、登入回 200
authRoutes.post("/login", async (req, res) => {
  const result = await login(loginSchema.parse(req.body));
  res.status(result.created ? 201 : 200).json(result);
});

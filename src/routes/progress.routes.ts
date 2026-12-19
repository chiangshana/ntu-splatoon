// 成就跟本局任務的 API（實際的事情在 services/progress.service.ts）
// 自己的進度（GET /players/me/progress）要登入，放在 player.routes.ts
import { Router } from "express";
import { getRoundMissions, listAchievements } from "../services/progress.service";

// 這兩個不用登入，app.ts 直接掛在最外層
export const progressRoutes = Router();

// GET /achievements：所有成就（id、emoji、名字、說明）
progressRoutes.get("/achievements", (_req, res) => {
  res.json({ achievements: listAchievements() });
});

// GET /missions：這一局的任務，每個任務有幾個人完成了（大螢幕用）
progressRoutes.get("/missions", async (_req, res) => {
  res.json(await getRoundMissions());
});

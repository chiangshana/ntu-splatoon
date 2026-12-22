// 一局一局玩的 API（實際的事情在 services/round.service.ts）
import { Router } from "express";
import { AppError } from "../lib/errors";
import { endRoundSchema } from "../schemas";
import { endRound, getRounds } from "../services/round.service";

// GET /rounds：現在第幾局、幾點結束，還有最近幾局的結果。不用登入
export const roundRoutes = Router();

roundRoutes.get("/", async (_req, res) => {
  res.json(await getRounds());
});

// 主持人用的，app.ts 掛在 /admin 底下，而且要先過 requireAdmin（要帶主持人密碼）
export const adminRoutes = Router();

// POST /admin/round/end：現在就結束這一局、開下一局。可以帶 { roundId } 指定要結束第幾局
adminRoutes.post("/round/end", async (req, res) => {
  const { roundId } = endRoundSchema.parse(req.body ?? {});
  const done = await endRound(roundId);
  if (!done) throw new AppError(409, "ROUND_CLOSED", "這局剛剛已經結束了");
  res.json(done);
});

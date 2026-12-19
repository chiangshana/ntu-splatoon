// 交易的 API（實際的事情在 services/trade.service.ts）
import { Router } from "express";
import { playerIdOf } from "../middleware/auth";
import { tradeSchema } from "../schemas";
import { acceptTrade, cancelTrade, createTrade, listTrades, rejectTrade } from "../services/trade.service";

export const tradeRoutes = Router();

// GET /trades：跟自己有關的交易
tradeRoutes.get("/", async (req, res) => {
  res.json({ trades: await listTrades(playerIdOf(req)) });
});

// POST /trades：發起交易
tradeRoutes.post("/", async (req, res) => {
  res.status(201).json(await createTrade(playerIdOf(req), tradeSchema.parse(req.body)));
});

// POST /trades/:id/accept：接受（被邀請的人才能按）
tradeRoutes.post("/:id/accept", async (req, res) => {
  res.json(await acceptTrade(playerIdOf(req), req.params.id));
});

// POST /trades/:id/reject：拒絕（被邀請的人才能按）
tradeRoutes.post("/:id/reject", async (req, res) => {
  res.json(await rejectTrade(playerIdOf(req), req.params.id));
});

// POST /trades/:id/cancel：取消（發起的人才能按）
tradeRoutes.post("/:id/cancel", async (req, res) => {
  res.json(await cancelTrade(playerIdOf(req), req.params.id));
});

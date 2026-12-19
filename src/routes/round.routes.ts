// 一局一局玩的 API（實際的事情在 services/round.service.ts）
import { Router } from "express";
import { AppError } from "../lib/errors";
import { endRoundSchema, roundIdParamSchema } from "../schemas";
import { getReplay } from "../services/replay.service";
import { endRound, getRounds } from "../services/round.service";

// GET /rounds：現在第幾局、幾點結束，還有最近幾局的結果。不用登入
export const roundRoutes = Router();

roundRoutes.get("/", async (_req, res) => {
  res.json(await getRounds());
});

// GET /rounds/:id/replay：第幾局的縮時回放（每個水花、建築被打中的每一下），大螢幕一局結束的時候播。不用登入
// 結束的局不會再變，叫瀏覽器記 5 分鐘；還在玩的那局每次都重新拿
roundRoutes.get("/:id/replay", async (req, res) => {
  const replay = await getReplay(roundIdParamSchema.parse(req.params).id);
  res.set("Cache-Control", replay.endedAt ? "public, max-age=300" : "no-store");
  res.json(replay);
});

// 主持人用的，app.ts 掛在 /admin 底下，而且要先過 requireAdmin（要帶主持人密碼）
export const adminRoutes = Router();

// POST /admin/round/end：現在就結束這一局、開下一局。可以帶 { roundId } 指定要結束第幾局，
// 帶 { nextBosses: [建築 id] } 指定下一局的大魔王（例如 demo 的時候想讓大家打總圖）
adminRoutes.post("/round/end", async (req, res) => {
  const { roundId, nextBosses } = endRoundSchema.parse(req.body ?? {});
  const done = await endRound(roundId, new Date(), nextBosses);
  if (!done) throw new AppError(409, "ROUND_CLOSED", "這局剛剛已經結束了");
  res.json(done);
});

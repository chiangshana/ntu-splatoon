// 技能的 API（實際的事情在 services/ability.service.ts）
// routes 資料夾裡的檔案都只做三件事：收請求 → 檢查格式 → 丟給 service，然後把結果回傳
import { Router } from "express";
import { playerIdOf } from "../middleware/auth";
import { castSchema } from "../schemas";
import { castAbility, listAbilities } from "../services/ability.service";

export const abilityRoutes = Router();

// GET /abilities：技能表，加上每招什麼時候可以再放
abilityRoutes.get("/", async (req, res) => {
  res.json({ abilities: await listAbilities(playerIdOf(req)) });
});

// POST /abilities/:id/cast：放技能。平常是走 Socket.IO 的 ability:cast，即時連線斷掉的時候才用這個
abilityRoutes.post("/:id/cast", async (req, res) => {
  res.json(await castAbility(playerIdOf(req), castSchema.parse({ ...req.body, ability: req.params.id })));
});

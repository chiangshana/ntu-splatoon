// 地標的 API（實際的事情在 services/landmark.service.ts）
// 地標列表在 map.routes.ts 的 /map/landmarks
import { Router } from "express";
import { playerIdOf } from "../middleware/auth";
import { useSupply } from "../services/landmark.service";

export const landmarkRoutes = Router();

// POST /landmarks/:id/supply：在補給點補墨水
landmarkRoutes.post("/:id/supply", async (req, res) => {
  res.json(await useSupply(playerIdOf(req), req.params.id));
});

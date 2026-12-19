// 3D 畫布的 API（實際的事情在 services/paint.service.ts，規格書 v1.1 第 5 節）
import { Router } from "express";
import { buildingData } from "../buildings";
import { config } from "../config";
import { playerIdOf } from "../middleware/auth";
import { paintShootSchema } from "../schemas";
import { bossChoices } from "../services/boss.service";
import { getCanvas, paintShoot } from "../services/paint.service";

// 掛在 /map 底下，不用登入
export const canvasRoutes = Router();

// GET /map/buildings：全校建築的形狀、樓高、館名（src/data/ntu-buildings.json）
// 檔案不會變，叫瀏覽器記一小時，進遊戲拿一次就好
canvasRoutes.get("/buildings", (_req, res) => {
  res.set("Cache-Control", "public, max-age=3600");
  res.json(buildingData);
});

// GET /map/canvas：這一局有漆的建築、最新的水花、各隊分數，還有前端要用的規則
canvasRoutes.get("/canvas", async (_req, res) => {
  res.json(await getCanvas());
});

// GET /map/boss-candidates：能當大魔王的建築，還有一局預設幾隻。2D 頁主持人挑下一局大魔王的選單用
// 主持人真的要指定的時候是打 POST /admin/round/end 帶 nextBosses（要主持人密碼），這裡只是列出來
canvasRoutes.get("/boss-candidates", (_req, res) => {
  res.json({ perRound: config.canvas3d.bosses.perRound, candidates: bossChoices() });
});

// 掛在 /paint 底下，要登入
export const paintRoutes = Router();

// POST /paint/shoot：噴一發。平常走 Socket.IO 的 paint:shoot，即時連線斷掉的時候才用這個
paintRoutes.post("/shoot", async (req, res) => {
  res.json(await paintShoot(playerIdOf(req), paintShootSchema.parse(req.body)));
});

// 地圖相關的 API：地圖大小、校園邊界、記分板、排行榜、格子、地標
import { Router } from "express";
import { campusBoundary } from "../campus";
import { config } from "../config";
import { playerIdOf, requireAuth } from "../middleware/auth";
import { listLandmarks } from "../services/landmark.service";
import { listTeams } from "../services/player.service";
import { getLeaderboard, getMapCellsFor, getScore } from "../services/territory.service";

export const mapRoutes = Router();

// GET /map/grid：地圖大小、有哪些隊伍、地圖資料的出處，還有現在是測試模式還是正式模式（playMode）。登入前就能拿
// 前端看到 playMode 是 "gps" 的話，就把「點地圖走路」藏起來
mapRoutes.get("/grid", async (_req, res) => {
  res.json({
    campus: config.campus,
    teams: await listTeams(),
    attribution: campusBoundary.properties.attribution,
    playMode: config.playMode,
  });
});

// GET /map/boundary：校園邊界（GeoJSON 格式），前端拿來畫地圖的外框。這是 OSM 的資料，畫面上要標出處
mapRoutes.get("/boundary", (_req, res) => {
  res.json(campusBoundary);
});

// GET /map/score：每隊佔了幾格，記分板用，不用登入
mapRoutes.get("/score", async (_req, res) => {
  res.json(await getScore());
});

// GET /map/leaderboard：排行榜前 10 名，不用登入
mapRoutes.get("/leaderboard", async (_req, res) => {
  res.json({ players: await getLeaderboard() });
});

// GET /map/cells：所有格子，從你們隊看出去的樣子（要登入，因為每隊看到的不一樣）
mapRoutes.get("/cells", requireAuth, async (req, res) => {
  res.json({ cells: await getMapCellsFor(playerIdOf(req)) });
});

// GET /map/landmarks：地標列表，神廟只會給你已經找到的（要登入）
mapRoutes.get("/landmarks", requireAuth, async (req, res) => {
  res.json({ landmarks: await listLandmarks(playerIdOf(req)) });
});

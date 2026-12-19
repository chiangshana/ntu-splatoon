// 背包跟道具的 API（實際的事情在 services/inventory.service.ts）
import { Router } from "express";
import { playerIdOf } from "../middleware/auth";
import { useItemSchema } from "../schemas";
import { getInventory, listCatalog, useItem } from "../services/inventory.service";

// 這組要登入，app.ts 掛在 /inventory
export const inventoryRoutes = Router();

// GET /inventory：看自己的背包
inventoryRoutes.get("/", async (req, res) => {
  res.json({ items: await getInventory(playerIdOf(req)) });
});

// POST /inventory/:code/use：用道具，護盾要帶 { cellId }
inventoryRoutes.post("/:code/use", async (req, res) => {
  res.json(await useItem(playerIdOf(req), req.params.code, useItemSchema.parse(req.body ?? {})));
});

// 這組不用登入，app.ts 掛在 /items
export const itemRoutes = Router();

// GET /items：所有道具的清單（交易時選「想要什麼」用）
itemRoutes.get("/", (_req, res) => {
  res.json({ items: listCatalog() });
});

/**
 * 把後端組起來：哪個網址交給哪個檔案處理
 *
 * 例如 app.use("/map", mapRoutes) 就是說「/map 開頭的網址都交給 routes/map.routes.ts」
 * 中間有 requireAuth 的，就是要先登入才能用
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import express, { type RequestHandler } from "express";
import { config } from "./config";
import { AppError } from "./lib/errors";
import { webManifest } from "./lib/manifest";
import { qrSvg } from "./lib/qr";
import { requireAdmin, requireAuth } from "./middleware/auth";
import { errorHandler, notFound } from "./middleware/error";
import { abilityRoutes } from "./routes/ability.routes";
import { authRoutes } from "./routes/auth.routes";
import { inventoryRoutes, itemRoutes } from "./routes/inventory.routes";
import { landmarkRoutes } from "./routes/landmark.routes";
import { mapRoutes } from "./routes/map.routes";
import { canvasRoutes, paintRoutes } from "./routes/paint.routes";
import { playerRoutes } from "./routes/player.routes";
import { progressRoutes } from "./routes/progress.routes";
import { adminRoutes, roundRoutes } from "./routes/round.routes";
import { tradeRoutes } from "./routes/trade.routes";
import { qrSchema } from "./schemas";
import { listAvatars } from "./services/teammate.service";

// 瀏覽器預設不讓 A 網址的網頁去叫 B 網址的 API（這叫 CORS）
// 前端開發的時候通常跑在別的 port（例如 Vite 的 5173），所以這裡要說「可以」
const cors: RequestHandler = (req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", config.corsOrigin);
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Admin-Key");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
};

// demo 頁面（public/ 資料夾）跟它用到的地圖套件 Leaflet
// 不管是從 src/ 還是編譯好的 dist/ 跑，往上一層都是專案資料夾
const PUBLIC_DIR = join(__dirname, "../public");
const LEAFLET_DIR = dirname(require.resolve("leaflet/dist/leaflet.js"));

export function createApp() {
  const app = express();
  app.use(cors);
  app.use(express.static(PUBLIC_DIR));
  app.use("/vendor/leaflet", express.static(LEAFLET_DIR));
  app.use(express.json());

  // 看後端有沒有活著
  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  // 不用登入的
  app.use("/auth", authRoutes);
  app.use("/map", mapRoutes); // 裡面有幾個要登入，在 map.routes.ts 個別設
  app.use("/map", canvasRoutes); // 3D 畫布的 /map/buildings、/map/canvas，在 paint.routes.ts
  app.use("/items", itemRoutes);
  app.use("/rounds", roundRoutes); // 也有 /rounds/:id/replay（縮時回放）
  app.use(progressRoutes); // /achievements（所有成就）、/missions（這局的任務）
  // 可以選的角色（動物），名字畫面跟換角色的地方用
  app.get("/avatars", (_req, res) => {
    res.json({ avatars: listAvatars() });
  });
  // 加到手機主畫面要用的說明書（見 lib/manifest.ts）。有 3D 版（public/play/）的話，從主畫面打開就直接進 3D 版
  app.get("/manifest.webmanifest", (_req, res) => {
    const startUrl = existsSync(join(PUBLIC_DIR, "play/index.html")) ? "/play/" : "/";
    res.set("Cache-Control", "no-cache").type("application/manifest+json").json(webManifest({ startUrl }));
  });
  // 把網址變成 QR code 的圖，大螢幕頁的「掃我加入」用：/qr.svg?text=https://...
  app.get("/qr.svg", (req, res) => {
    const svg = qrSvg(qrSchema.parse(req.query).text);
    if (!svg) throw new AppError(503, "QR_UNAVAILABLE", "這台主機產生不了 QR code，直接給網址吧");
    res.set("Cache-Control", "public, max-age=3600").type("image/svg+xml").send(svg);
  });

  // 要登入的
  app.use("/players", requireAuth, playerRoutes);
  app.use("/landmarks", requireAuth, landmarkRoutes);
  app.use("/inventory", requireAuth, inventoryRoutes);
  app.use("/abilities", requireAuth, abilityRoutes);
  app.use("/trades", requireAuth, tradeRoutes);
  app.use("/paint", requireAuth, paintRoutes); // 3D 畫布噴一發

  // 主持人才能用的
  app.use("/admin", requireAdmin, adminRoutes);

  // 上面都沒對到就是 404，出錯的話統一在 errorHandler 處理
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

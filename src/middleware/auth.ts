/**
 * 檢查「你是誰」的地方
 *
 * - requireAuth：一般玩家。登入之後前端拿到一個 token（像通行證），之後每次叫 API 都要在 header 帶
 *   Authorization: Bearer <token>，這裡檢查通行證是真的，再把玩家 id 記在 req.playerId
 * - requireAdmin：主持人。header 要帶 X-Admin-Key: <主持人密碼>，跟 config.adminKey 一樣才給過
 */
import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { config } from "../config";
import { AppError } from "../lib/errors";
import { verifyToken } from "../lib/token";

// 跟 TypeScript 說 req 上面會多一個 playerId 欄位
declare global {
  namespace Express {
    interface Request {
      playerId?: string;
    }
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization ?? "";
  const playerId = header.startsWith("Bearer ") ? verifyToken(header.slice(7)) : null;
  if (!playerId) return next(new AppError(401, "UNAUTHORIZED", "請先登入"));
  req.playerId = playerId;
  next();
}

/** 在有 requireAuth 的路由裡，拿現在是哪個玩家 */
export function playerIdOf(req: Request): string {
  if (!req.playerId) throw new AppError(401, "UNAUTHORIZED", "請先登入");
  return req.playerId;
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  const given = Buffer.from(String(req.headers["x-admin-key"] ?? ""));
  const expected = Buffer.from(config.adminKey);
  // timingSafeEqual 是「比對花的時間都一樣」的比法，別人沒辦法靠計時一個字一個字猜密碼
  const ok = given.length === expected.length && timingSafeEqual(given, expected);
  if (!ok) return next(new AppError(401, "NOT_ADMIN", "主持人密碼不對"));
  next();
}

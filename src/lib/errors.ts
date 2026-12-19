/**
 * 統一的錯誤格式
 *
 * 遇到不合規則的請求（墨水不夠、技能在冷卻……），services 就 throw new AppError(...)
 * 不管是 REST 還是 Socket.IO，最後都會變成 { error: { code, message } } 回給前端
 * code 是給程式看的（例如 NOT_ENOUGH_INK），message 是給人看的中文
 */
import { ZodError } from "zod";

export class AppError extends Error {
  readonly status: number; // HTTP 狀態碼，例如 400 格式不對、401 沒登入、404 找不到、409 現在不行
  readonly code: string;
  readonly details?: Record<string, unknown>; // 額外的資訊，例如冷卻的時候會帶 readyAt

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ErrorBody {
  error: { code: string; message: string; details?: unknown };
}

/** 不管丟出來的是什麼錯誤，都轉成要回給前端的樣子 */
export function toErrorResponse(err: unknown): { status: number; body: ErrorBody } {
  if (err instanceof AppError) {
    return { status: err.status, body: { error: { code: err.code, message: err.message, details: err.details } } };
  }
  // ZodError 就是前端送來的資料格式不對（見 schemas.ts）
  if (err instanceof ZodError) {
    return { status: 400, body: { error: { code: "BAD_REQUEST", message: "參數格式不對", details: err.issues } } };
  }
  if (isJsonParseError(err)) {
    return { status: 400, body: { error: { code: "BAD_JSON", message: "JSON 格式不對" } } };
  }
  // 其他的都是沒想到的錯誤，也就是 bug，印出來方便查
  console.error(err);
  return { status: 500, body: { error: { code: "INTERNAL", message: "伺服器出錯了" } } };
}

// 前端送來的東西根本不是 JSON 的時候，express.json() 會丟這種錯誤
function isJsonParseError(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { type?: unknown }).type === "entity.parse.failed";
}

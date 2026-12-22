// 出錯的時候回給前端的樣子，所有 API 都一樣：{ error: { code, message } }
import type { ErrorRequestHandler, RequestHandler } from "express";
import { toErrorResponse } from "../lib/errors";

// 網址打錯、沒有這個 API 的時候
export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { code: "NOT_FOUND", message: "沒有這個 API" } });
};

// 任何地方丟出錯誤，最後都會跑到這裡
// Express 是看「有 4 個參數」才知道這是處理錯誤用的，所以沒用到的 _next 也不能拿掉
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const { status, body } = toErrorResponse(err);
  res.status(status).json(body);
};

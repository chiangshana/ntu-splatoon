/**
 * 登入之後發給前端的 token（JWT），可以想成一張有簽名的通行證，上面寫著「這是哪個玩家」
 * 簽名用的密鑰只有後端知道（config.jwtSecret），所以別人沒辦法自己偽造一張
 * 通行證 30 天後過期，過期就要重新登入
 */
import jwt from "jsonwebtoken";
import { config } from "../config";

export function signToken(playerId: string): string {
  return jwt.sign({ sub: playerId }, config.jwtSecret, { algorithm: "HS256", expiresIn: "30d" });
}

/** 檢查通行證。是真的就回傳玩家 id，假的或過期就回傳 null */
export function verifyToken(token: string): string | null {
  try {
    const payload = jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"] });
    return typeof payload === "object" && typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

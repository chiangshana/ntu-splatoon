/**
 * Socket.IO：前端跟後端之間一直開著的那條線，有事情後端可以馬上推給前端，不用前端一直問
 *
 * 這個檔案做三件事：
 * 1. 有人連進來的時候，檢查他的登入 token
 * 2. 收前端送來的位置（location:update）跟技能（ability:cast），丟給 services 處理
 * 3. services 用 events.ts 說「要通知誰什麼事」，這裡負責真的送到那些人手上
 *
 * 每個連線會被放進兩個「房間」：player:<玩家id>（只有自己）跟 team:<隊伍id>（同隊的人）
 * 要通知某一隊，就是對那一隊的房間廣播
 *
 * 前端送事件的時候可以帶一個 callback（Socket.IO 叫它 ack），
 * 處理完會回 { ok: true, data } 或 { ok: false, error }，跟 REST 的回傳一樣
 */
import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { config } from "../config";
import { prisma } from "../db";
import { onPublish } from "../events";
import { toErrorResponse } from "../lib/errors";
import { verifyToken } from "../lib/token";
import { castSchema, locationSchema } from "../schemas";
import { castAbility } from "../services/ability.service";
import { reportLocation } from "../services/location.service";

type Ack = (response: unknown) => void;

export function attachSocket(http: HttpServer): Server {
  const io = new Server(http, { cors: { origin: config.corsOrigin } });

  // 1. 連線的時候要帶 token，前端這樣寫：io(後端網址, { auth: { token } })
  io.use(async (socket, next) => {
    try {
      const token: unknown = socket.handshake.auth?.token;
      const playerId = typeof token === "string" ? verifyToken(token) : null;
      const player = playerId
        ? await prisma.player.findUnique({ where: { id: playerId }, select: { id: true, teamId: true } })
        : null;
      if (!player) return next(new Error("UNAUTHORIZED"));
      socket.data.playerId = player.id;
      socket.data.teamId = player.teamId;
      next();
    } catch (err) {
      next(err as Error);
    }
  });

  // 2. 連上之後：進房間、開始收事件
  io.on("connection", (socket) => {
    const playerId: string = socket.data.playerId;
    const teamId: string = socket.data.teamId;
    socket.join([`player:${playerId}`, `team:${teamId}`]);

    on(socket, "location:update", (body) => reportLocation(playerId, locationSchema.parse(body)));
    on(socket, "ability:cast", (body) => castAbility(playerId, castSchema.parse(body)));
  });

  // 3. services 要通知的東西，照「送給誰」送出去
  onPublish((m) => {
    if (m.to === "all") io.emit(m.event, m.payload);
    else if ("team" in m.to) io.to(`team:${m.to.team}`).emit(m.event, m.payload);
    else io.to(`player:${m.to.player}`).emit(m.event, m.payload);
  });

  return io;
}

// 收到事件就丟給 service 處理，結果或錯誤用 ack 回給前端
function on(socket: Socket, event: string, handler: (body: unknown) => Promise<unknown>): void {
  socket.on(event, async (body: unknown, ack?: Ack) => {
    try {
      const data = await handler(body);
      if (typeof ack === "function") ack({ ok: true, data });
    } catch (err) {
      if (typeof ack === "function") ack({ ok: false, ...toErrorResponse(err).body });
    }
  });
}

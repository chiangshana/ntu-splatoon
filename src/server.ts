/**
 * 後端從這裡開始跑（npm run dev、npm start、npm run demo 最後都是跑這個檔案）
 *
 * 做三件事：開 HTTP 伺服器（REST API）、接上 Socket.IO（即時通知）、開始幫每一局計時
 */
import { createServer } from "node:http";
import { createApp } from "./app";
import { config } from "./config";
import { prisma } from "./db";
import { attachSocket } from "./realtime/socket";
import { startRoundClock } from "./services/round.service";

const server = createServer(createApp());
const io = attachSocket(server);
let stopRoundClock = () => {};

server.listen(config.port, () => {
  console.log(`後端跑起來了：http://localhost:${config.port}`);
  stopRoundClock = startRoundClock();
});

// 按 Ctrl+C 的時候把東西關乾淨再結束（io.close 會順便把 HTTP 伺服器也關掉）
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    stopRoundClock();
    io.close();
    await prisma.$disconnect();
    process.exit(0);
  });
}

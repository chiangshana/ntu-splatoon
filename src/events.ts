/**
 * 要「通知玩家」的事情都丟到這裡，realtime/socket.ts 會負責真的送出去
 *
 * 為什麼不直接在 services 裡面用 Socket.IO 送：
 * 這樣 services 不用管通知是怎麼送的，之後要換方式只要改 socket.ts，
 * 而且不管請求是從 REST 還是 Socket.IO 進來的，通知都走同一條路
 */
import { EventEmitter } from "node:events";

// 送給誰：所有人、某一隊、或某一個玩家
export type Audience = "all" | { team: string } | { player: string };

export interface Outgoing {
  to: Audience;
  event: string; // 事件名稱，例如 cells:updated
  payload: unknown; // 要送的內容
}

const bus = new EventEmitter();

export function publish(messages: Outgoing[]): void {
  for (const m of messages) bus.emit("message", m);
}

export function onPublish(listener: (m: Outgoing) => void): void {
  bus.on("message", listener);
}

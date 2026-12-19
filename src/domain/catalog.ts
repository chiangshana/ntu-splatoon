/**
 * 所有道具都寫在這裡。要加新道具或改效果就改這個檔案，不要直接去資料庫改
 * 改完跑 npm run db:seed，code 一樣的道具會被換成新的內容
 *
 * 加新的「效果種類」的話（不是只改數字），還要去 domain/items.ts 寫它用下去要做什麼
 */

// 效果有三種：護盾、補墨水、開視野
export type ItemEffect =
  | { kind: "SHIELD"; durationSec: number } // 指定一格自己隊的格子，這段時間內不會被塗掉
  | { kind: "INK_REFILL"; amount: number } // 馬上補這麼多墨水
  | { kind: "REVEAL"; radiusMeters: number }; // 開身邊這麼多公尺內的視野

export interface ItemDef {
  code: string; // 道具代號，程式裡都用這個，不要跟別的重複
  name: string; // 給玩家看的名字
  description: string;
  effect: ItemEffect;
  tradable?: boolean; // 能不能交易，沒寫就是可以
}

export const ITEM_CATALOG: readonly ItemDef[] = [
  {
    code: "SHIELD",
    name: "護盾",
    description: "指定一格自己隊的格子，10 分鐘內不會被塗掉",
    effect: { kind: "SHIELD", durationSec: 600 },
  },
  {
    code: "INK_REFILL",
    name: "墨水罐",
    description: "馬上補 50 墨水",
    effect: { kind: "INK_REFILL", amount: 50 },
  },
  {
    code: "REVEAL",
    name: "望遠鏡",
    description: "看到身邊 150 公尺內所有格子",
    effect: { kind: "REVEAL", radiusMeters: 150 },
  },
];

/** 用代號找道具，找不到回傳 undefined */
export function findItem(code: string): ItemDef | undefined {
  return ITEM_CATALOG.find((it) => it.code === code);
}

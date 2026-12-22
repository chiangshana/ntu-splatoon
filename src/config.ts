/**
 * 設定都集中在這裡：環境變數、地圖大小、隊伍、遊戲數值
 *
 * 想調遊戲平衡（墨水、冷卻、一局多久…）改下面的 game 就好，不用動別的檔案
 * 數字都是先隨便填的，玩起來覺得不對再調
 */
try {
  // 讀專案資料夾裡的 .env 檔（裡面放資料庫網址、密鑰那些，不會交上去）
  process.loadEnvFile();
} catch {
  // 沒有 .env 就直接用系統的環境變數
}

// 真的上線的時候，密鑰一定要自己設，不能用下面那些開發用的預設值
if (process.env.NODE_ENV === "production" && (!process.env.JWT_SECRET || !process.env.ADMIN_KEY)) {
  throw new Error("正式環境一定要設定 JWT_SECRET 跟 ADMIN_KEY");
}

export const config = {
  port: Number(process.env.PORT ?? 3000), // 後端開在哪個 port
  jwtSecret: process.env.JWT_SECRET ?? "dev-secret", // 簽登入 token 用的密鑰，見 lib/token.ts
  adminKey: process.env.ADMIN_KEY ?? "dev-admin", // 主持人密碼，可以手動結束這一局
  corsOrigin: process.env.CORS_ORIGIN ?? "*", // 哪些網址的前端可以連進來，* 就是都可以
  // 擋亂試密碼：同一個帳號 5 分鐘內密碼錯 5 次，就要等到這 5 分鐘過了才能再試（見 domain/attempts.ts）
  loginLimit: { maxFails: 5, windowSec: 5 * 60 },
  // 遊戲模式，用環境變數 PLAY_MODE 切換（npm run demo 可以加 --gps-only）：
  //   test（預設）：測試模式，點地圖走路、手機 GPS 都可以
  //   gps：正式模式，只收手機 GPS 的位置（location:update 要帶 source: "gps"），點地圖走路會被擋下來
  playMode: (process.env.PLAY_MODE === "gps" ? "gps" : "test") as "gps" | "test",

  /**
   * 地圖：從西北角開始，往南一格 row 就 +1、往東一格 col 就 +1
   * 這個長方形剛好蓋住 OSM 上的台大校總區（四周多留 20 公尺），
   * 但只有中心點在校園邊界裡面的格子才算遊戲範圍，見 src/campus.ts
   * 改了這裡所有格子都會變，要 npm run db:reset
   */
  campus: {
    originLat: 25.0224, // 西北角的緯度
    originLng: 121.5327, // 西北角的經度
    cellSizeMeters: 40, // 一格幾公尺
    rows: 33, // 往南有幾格
    cols: 41, // 往東有幾格
  },

  /** 隊伍。改了要重跑 npm run db:seed */
  teams: [
    { id: "red", name: "紅隊", color: "#e5484d" },
    { id: "blue", name: "藍隊", color: "#3e63dd" },
  ],

  game: {
    roundMinutes: 15, // 一局幾分鐘，時間到就結算、地圖清空開下一局；填 0 就是不限時間（要主持人自己按結束）。改了從下一局開始算
    maxInk: 100, // 墨水上限，新玩家一開始是滿的
    inkRegen: { amount: 1, everySec: 10 }, // 墨水每 10 秒自己回 1，滿了就不回；amount 改成 0 就關掉
    walkClaimInk: 5, // 走進一格塗色要花的墨水
    cellCooldownSec: 60, // 一格被塗之後，多久內別隊不能再搶回去
    walkRevealMeters: 60, // 走路塗色成功的時候，周圍幾公尺內會開視野（墨水不夠、沒塗到就不開）
    locationMaxAgeSec: 60, // 放技能、補給的時候，位置最舊可以是幾秒前回報的
    gps: {
      maxAccuracyMeters: 50, // GPS 誤差比這個大就不採用
      maxSpeedMps: 10, // 每秒移動超過這麼多公尺（大概是騎腳踏車）就當成 GPS 亂跳
    },
    supplyReachMeters: 30, // 離補給點多近才能補
    // 每種補給點補多少墨水、補完要等多久才能再補（秒）
    supply: {
      CONVENIENCE_STORE: { ink: 60, cooldownSec: 15 * 60 },
      RESTAURANT: { ink: 100, cooldownSec: 30 * 60 },
      WATER_FOUNTAIN: { ink: 25, cooldownSec: 5 * 60 },
    },
  },
};

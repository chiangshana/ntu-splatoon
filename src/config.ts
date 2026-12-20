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

  /**
   * 隊伍（規格書 v1.1 定案的 4 隊螢光色）。改了要重跑 npm run db:seed（demo 重開就會跑）
   * 新註冊的人只能選這裡的隊伍。以前的紅隊、藍隊不會從資料庫刪掉，舊帳號照樣能登入、還是在原本的隊
   */
  teams: [
    { id: "pink", name: "螢光粉", color: "#ff2a85" },
    { id: "cyan", name: "螢光青", color: "#00d4ff" },
    { id: "lime", name: "螢光綠", color: "#84cc16" },
    { id: "orange", name: "螢光橘", color: "#ff6b00" },
  ],

  /**
   * 3D 畫布（規格書 v1.1 第 2 節）：漆彈打建築、地上留水花
   * 標 [暫定] 的都是先填的，玩起來不對再調
   */
  canvas3d: {
    maxShootMeters: 45, // [暫定] 射程：落點離自己最後的位置要在幾公尺內（allowDemoFreePaint 是 true 的時候不檢查）
    // true：在教室裡點地圖測試、簡報用，不檢查 GPS 跟射程，走路也不回墨水；去戶外真的玩改成 false
    allowDemoFreePaint: true,
    walkInkRegenPer10m: 5, // [暫定] 真的用 GPS 走路，每走 10 公尺回幾點墨水（allowDemoFreePaint 是 false 才有）
    buildingCooldownSec: 10, // [暫定] 建築塗滿之後的保護期，這段時間別隊洗不掉
    forbidConsecutiveBuildingHit: true, // 同一個人不能連續兩發打同一棟（一個人測 5 層動畫的時候可以先改 false）
    maxActiveSplatters: 600, // [暫定] 進遊戲的時候最多給最新的幾個水花，太多手機會卡
    bombRadiusMeters: 35, // 超大水彈：落點周圍幾公尺內的建築都會被塗一層
    // 落點離建築多遠以內才算打到那棟（3D 地圖斜著看，點到高樓的時候，點下去的地面位置會在建築後面一段距離）
    buildingHitSlackMeters: 60,
    // 三種噴法：花多少墨水、冷卻幾秒、地上的水花算幾分
    modes: {
      SINGLE: { ink: 5, cooldownSec: 0.3, points: 1 }, // 單發漆彈 [暫定]
      BOMB: { ink: 25, cooldownSec: 8, points: 3 }, // 超大水彈 [暫定]
      TRAIL: { ink: 0, cooldownSec: 1.5, points: 1 }, // 走路軌跡 [暫定]
    },
    // 本局任務（任務清單在 src/domain/missions.ts）：一局抽幾個、完成一個補多少墨水 [暫定]
    missions: { perRound: 3, rewardInk: 30 },
    // 本局大魔王（見 src/domain/bosses.ts）：每局挑幾棟有名的大建築，要塗比較多層、塗滿加很多分 [暫定]
    // 開新的一局的時候照這裡挑好、存起來，所以改了是從下一局開始算
    // 12/20 組員說先不要攻克目標，所以預設 0 隻；主持人結束一局的時候還是可以「我來選」指定下一局的
    bosses: {
      perRound: 0, // 一局幾隻，填 0 就沒有大魔王（以前是 2）
      maxHp: 15, // 要塗幾層才塗滿（一般的建築是 5）
      bonusScore: 50, // 塗滿的時候那隊加幾分（一般的建築是 5）
      minAreaSqm: 1500, // 多大的建築才能當（平方公尺），太小的在地圖上看不到
      minGapMeters: 250, // 兩隻至少隔多遠，大家才會分頭打
    },
    replayMaxEvents: 6000, // 縮時回放最多給幾個水花（建築紀錄也是），再多就平均挑，不然大螢幕會卡
  },

  game: {
    roundMinutes: 15, // 一局幾分鐘，時間到就結算、地圖清空開下一局；填 0 就是不限時間（要主持人自己按結束）。改了從下一局開始算
    maxInk: 100, // 墨水上限，新玩家一開始是滿的
    inkRegen: { amount: 1, everySec: 10 }, // 墨水每 10 秒自己回 1，滿了就不回；amount 改成 0 就關掉
    walkClaimInk: 5, // 走進一格塗色要花的墨水
    cellCooldownSec: 60, // 一格被塗之後，多久內別隊不能再搶回去
    walkRevealMeters: 60, // 走到哪裡，周圍幾公尺內會開視野
    locationMaxAgeSec: 60, // 放技能、補給的時候，位置最舊可以是幾秒前回報的
    gps: {
      maxAccuracyMeters: 50, // GPS 誤差比這個大就不採用
      maxSpeedMps: 10, // 每秒移動超過這麼多公尺（大概是騎腳踏車）就當成 GPS 亂跳
    },
    // 隊友位置：只給同隊看、只有在校園裡才給，自己可以關掉（見 services/teammate.service.ts）
    teammates: {
      sendEverySec: 1, // 同一個人的位置最多幾秒轉給隊友一次
      freshSec: 120, // 多久沒更新位置就當成不在線上，不顯示了（前端也照這個把太久沒動的隊友拿掉）
    },
    // 隊伍標記：長按地圖跟隊友說「來這裡」「一起打這裡」（見 services/ping.service.ts）
    pings: {
      lifeSec: 30, // 標記幾秒後自己不見
      cooldownSec: 3, // 同一個人標完要等幾秒才能再標，免得狂按洗版
      snapMeters: 15, // 標在建築旁邊幾公尺內，就當成標那棟（會帶上館名）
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

/**
 * 地標清單，seed 會照這裡建。想加地標、改位置、改名字都改這個檔案
 *
 * 每一行是一個地標：
 * - type：TOWER 高塔、BUILDING 建築、SUPPLY 補給點、SHRINE 神廟
 * - lat、lng：緯度、經度，是 OpenStreetMap 上的真實位置（© OpenStreetMap contributors）
 * - 高塔要填 revealRadius（佔到之後周圍幾公尺看得到）
 * - 補給點要填 supplyKind（CONVENIENCE_STORE 便利商店、RESTAURANT 餐廳、WATER_FOUNTAIN 飲水機）
 * - 神廟要填 radiusMeters（走到多近算找到）跟 rewardItemCode（送什麼道具，代號看 src/domain/catalog.ts）
 *
 * 每行上面的註解是 OSM 上對應的東西，可以到 https://www.openstreetmap.org/<類型>/<編號> 對照
 * 名字跟玩法是我們自己定的。想找新的地點，用 npm run osm:places -- 關鍵字 查座標
 * 每個地標都要在校園的格子裡，npm test 會幫你檢查
 */
export const LANDMARKS = [
  // 總圖書館（relation/14045849）
  { name: "圖書館高塔", type: "TOWER", lat: 25.017549, lng: 121.540946, revealRadius: 300 },
  // 綜合體育館（way/39240218）
  { name: "體育館高塔", type: "TOWER", lat: 25.021608, lng: 121.535175, revealRadius: 250 },
  // 霖澤館，法律學院在這（way/191354849）
  { name: "法學院", type: "BUILDING", lat: 25.020551, lng: 121.543818 },
  // 工學院綜合大樓（relation/18154984）
  { name: "工學院", type: "BUILDING", lat: 25.018969, lng: 121.540563 },
  // 小福旁邊的全家（node/311449107）
  { name: "小福全家便利商店", type: "SUPPLY", supplyKind: "CONVENIENCE_STORE", lat: 25.018023, lng: 121.537435 },
  // 第一學生活動中心（relation/14045855）
  { name: "第一學生活動中心餐廳", type: "SUPPLY", supplyKind: "RESTAURANT", lat: 25.018024, lng: 121.54011 },
  // 舊體育館旁邊的飲水機（node/3426796835）
  { name: "舊體育館飲水機", type: "SUPPLY", supplyKind: "WATER_FOUNTAIN", lat: 25.019831, lng: 121.536343 },
  // OSM 上標「化學系」的位置（node/13185839309）
  { name: "舊化學館地下室神廟", type: "SHRINE", lat: 25.019373, lng: 121.537993, radiusMeters: 15, rewardItemCode: "SHIELD" },
  // 傅鐘（node/472493077）
  { name: "傅鐘底下的神廟", type: "SHRINE", lat: 25.017128, lng: 121.536774, radiusMeters: 15, rewardItemCode: "REVEAL" },
  // 舊總圖書館（relation/2586500）
  { name: "舊總圖地下室神廟", type: "SHRINE", lat: 25.017695, lng: 121.535302, radiusMeters: 15, rewardItemCode: "INK_REFILL" },
] as const;

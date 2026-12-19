/**
 * 加到手機主畫面（PWA）要用的「說明書」：遊戲叫什麼、圖示是哪張、從主畫面打開要開哪一頁
 *
 * 手機瀏覽器看到網頁裡有 <link rel="manifest" href="/manifest.webmanifest">，就會來拿這個，
 * 有了它，「加到主畫面」之後就會像一個 App：有自己的圖示、打開沒有網址列、全螢幕
 *
 * 圖示在 public/icons/（npm run icons 畫的，見 scripts/make-icons.ts）
 */

export const APP_ICONS = [
  { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
  { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
  { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }, // Android 會自己裁成圓的那張
  { src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
] as const;

/** startUrl：從主畫面打開的時候開哪一頁（有 3D 版就是 /play/，沒有就是 2D 的 /） */
export function webManifest(opts: { startUrl: string }) {
  return {
    id: "/", // 不管 startUrl 換成什麼，手機都把它當成同一個 App，不會裝出兩個
    name: "NTU Splatoon",
    short_name: "NTU Splatoon", // 主畫面圖示下面的字，太長會被切掉
    description: "台大校園塗地遊戲：拿手機在校園裡走、噴漆、佔建築",
    lang: "zh-Hant",
    start_url: opts.startUrl,
    scope: "/",
    display: "standalone", // 打開的時候沒有網址列，看起來像 App
    background_color: "#f8fafc", // 打開時還在載入的那一下，背景是什麼顏色
    theme_color: "#ffffff", // 手機最上面那條（時間、電量）的顏色，跟遊戲最上面那條一樣是白的
    categories: ["games"],
    icons: APP_ICONS.map((i) => ({ ...i })),
  };
}

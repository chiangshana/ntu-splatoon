// 加到手機主畫面（PWA）要用的：裝好 Service Worker（public/sw.js），記住「現在可以安裝」的那個時機
//
// 2D demo 頁有載入這個。前端同學的 /play/ 也想要的話，在 index.html 的 <head> 加這兩行就好：
//   <link rel="manifest" href="/manifest.webmanifest" />
//   <script src="/pwa.js"></script>
// 然後自己放一顆「加到主畫面」的按鈕，用法照 demo.js 的 setupInstall
//
// 載入之後有一個 window.pwa 可以用：
//   pwa.standalone：是不是已經從主畫面打開的（是的話就不用再叫他安裝了）
//   pwa.isIOS：是不是 iPhone、iPad（它們沒有安裝的按鈕可以叫，要教他按「分享 → 加入主畫面」）
//   pwa.canPrompt()：現在能不能直接跳出安裝的視窗（Android、電腦版 Chrome 才有）
//   pwa.install()：跳出安裝的視窗，回傳 "accepted"（裝了）、"dismissed"（取消）或 "unavailable"（現在不能）
// 還有兩個事件：可以安裝的時候會發 pwa:ready，裝好了會發 pwa:installed（用 addEventListener 收）
//
// 注意：要 https（或是在自己電腦上用 localhost 開）手機才肯安裝。
// 用同一個 Wi-Fi 的 http://192.168... 開的話，這個檔案什麼都不會做，網頁照常可以玩
"use strict";

(() => {
  const ua = navigator.userAgent;
  // iPad 的 Safari 會假裝自己是 Mac，所以多看一下有沒有觸控螢幕
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  let deferred = null; // 瀏覽器說「可以安裝了」的那個事件，先留著，等玩家按按鈕再用

  window.pwa = {
    isIOS,
    standalone,
    canPrompt: () => deferred !== null,
    async install() {
      if (!deferred) return "unavailable";
      const e = deferred;
      deferred = null; // 每個只能用一次
      e.prompt();
      const { outcome } = await e.userChoice;
      return outcome;
    },
  };

  addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // 不要讓瀏覽器自己跳，等玩家按我們的按鈕
    deferred = e;
    dispatchEvent(new Event("pwa:ready"));
  });
  addEventListener("appinstalled", () => {
    deferred = null;
    dispatchEvent(new Event("pwa:installed"));
  });

  // http 的網址（不是 localhost）瀏覽器不給裝，會失敗，沒關係
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
})();

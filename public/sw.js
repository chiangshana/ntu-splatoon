// 加到手機主畫面（PWA）要用的小幫手，叫 Service Worker：手機會把它裝起來，在背後幫網頁處理「打開頁面」這件事
//
// 遊戲一定要連網才能玩，所以這裡不存任何遊戲的東西，只做一件事：
// 沒網路的時候打開遊戲，給一頁「連不上伺服器」（offline.html），而不是瀏覽器自己的錯誤畫面
//
// 其他的（API、地圖圖片、即時連線、demo.js 這些）一律照常走網路，不會用到舊的檔案，
// 所以後端更新之後大家重新整理就是新的，不會卡在舊版
//
// 改了這個檔案或 offline.html 的話，把下面 CACHE 後面的數字 +1，手機才會換掉存著的舊版
"use strict";

const CACHE = "ntu-splatoon-v1";
const OFFLINE_FILES = ["/offline.html"];

// 裝起來的時候，先把「連不上」那頁存好
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(OFFLINE_FILES))
      .then(() => self.skipWaiting()),
  );
});

// 換新版的時候，把舊版存的東西刪掉
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// 只管「打開一個頁面」：先照常跟後端拿，拿不到（沒網路、後端關了）才給「連不上」那頁
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(fetch(event.request).catch(async () => (await caches.match("/offline.html")) ?? Response.error()));
});

'use strict';
/* 典典财经 PWA service worker：
   - 应用壳与静态资源缓存，离线也能打开壳；
   - /api/ 行情数据网络优先、绝不缓存，避免拿旧数据冒充实时；
   - 导航网络优先，离线回退缓存首页。 */
const CACHE = 'diandian-caijing-shell-v6'; // 发版 bump，避免旧 app.js 缓存导致本站K线等问题修了不生效
const SHELL = [
  '/',
  '/index.html',
  '/style.css?v=6',
  '/app.js?v=6',
  '/manifest.webmanifest',
  '/vendor/lightweight-charts.standalone.production.js',
  '/vendor/anime.min.js',
  '/vendor/auto-animate.min.js',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;

  // 行情等 API：只走网络，不缓存；离线如实报错，不给旧数据
  if (url.pathname.startsWith('/api/')) {
    e.respondWith(
      fetch(e.request).catch(() => new Response(
        JSON.stringify({ error: '当前离线，行情数据需要联网加载，请检查网络后刷新。' }),
        { status: 503, headers: { 'content-type': 'application/json; charset=utf-8' } }
      ))
    );
    return;
  }

  // 页面导航：网络优先（拿最新版），离线回退缓存壳
  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request)
        .then((r) => {
          const copy = r.clone();
          caches.open(CACHE).then((c) => c.put('/index.html', copy));
          return r;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  // 静态资源：网络优先拿最新版（避免新旧文件混搭），离线回退缓存
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok) {
          const copy = r.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return r;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});

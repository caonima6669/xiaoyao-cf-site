/* 逍遥 XIAOYAO — 纯静态 Service Worker（浏览器本地缓存，零 Worker / 零后端）
 *
 * 目的：把「重复访问」产生的 Cloudflare 请求降到 0。
 *   - 首次打开：正常请求并顺手存进浏览器 Cache Storage
 *   - 之后翻页 / 重开 / 再搜同一个词：直接本地命中，不发网络请求
 *   - 发新版：sw.js 的 SW_V 与 app.html 注册参数一起 bump → 新 SW 激活 → 清旧缓存重新拉新数据
 *
 * 只处理 GET；只缓存：
 *   1) 同源（tv8.us.ci 等本站域名）的静态资源与 data/ JSON
 *   2) 详情桶仓 / 片库索引仓（固定 pages.dev 域名）
 * 其它跨域请求（海报图、视频流等）一律放行不拦截。
 */
'use strict';

const SW_V = '202612230558';
const CACHE = 'xy-static-' + SW_V;
const CROSS_HOSTS = {
  'xiaoyao-detail.pages.dev': 1,
  'xiaoyao-detail-jl.pages.dev': 1,
  'xiaoyao-detail-mj.pages.dev': 1,
  'xiaoyao-detail-yh.pages.dev': 1,
  'xiaoyao-detail-wj.pages.dev': 1,
  'xiaoyao-detail-uk.pages.dev': 1,
  'xiaoyao-list2.pages.dev': 1,
  'xiaoyao-list3.pages.dev': 1,
  'xiaoyao-list4.pages.dev': 1,
  'xiaoyao-list5.pages.dev': 1,
  'xiaoyao-list6.pages.dev': 1,
  'xiaoyao-list8.pages.dev': 1,
  'xiaoyao-list9.pages.dev': 1,
  'xiaoyao-list10.pages.dev': 1,
  'xiaoyao-list11.pages.dev': 1,
  'xiaoyao-list12.pages.dev': 1,
  'xiaoyao-list13.pages.dev': 1,
  'xiaoyao-list14.pages.dev': 1,
  'xiaoyao-list15.pages.dev': 1,
  'xiaoyao-list16.pages.dev': 1,
  'xiaoyao-list17.pages.dev': 1,
  'xiaoyao-list18.pages.dev': 1,
  'xiaoyao-list19.pages.dev': 1,
  'xiaoyao-list20.pages.dev': 1,
  'xiaoyao-list21.pages.dev': 1,
  'xiaoyao-list22.pages.dev': 1,
  'xiaoyao-list23.pages.dev': 1,
  'xiaoyao-list24.pages.dev': 1,
  'xiaoyao-list25.pages.dev': 1,
  'xiaoyao-list26.pages.dev': 1,
  'xiaoyao-list27.pages.dev': 1,
  'xiaoyao-list28.pages.dev': 1,
  'xiaoyao-list29.pages.dev': 1,
  'xiaoyao-list30.pages.dev': 1,
  'xiaoyao-list31.pages.dev': 1,
  'xiaoyao-list32.pages.dev': 1,
  'xiaoyao-list33.pages.dev': 1,
  'xiaoyao-list34.pages.dev': 1,
  'xiaoyao-list35.pages.dev': 1,
  'xiaoyao-list36.pages.dev': 1,
  'xiaoyao-list37.pages.dev': 1,
  'xiaoyao-list38.pages.dev': 1,
  'xiaoyao-list39.pages.dev': 1,
  'xiaoyao-list40.pages.dev': 1,
  'xiaoyao-list41.pages.dev': 1,
  'xiaoyao-list42.pages.dev': 1,
  'xiaoyao-list43.pages.dev': 1,
  'xiaoyao-list44.pages.dev': 1,
  'xiaoyao-list45.pages.dev': 1,
  'xiaoyao-list46.pages.dev': 1,
  'xiaoyao-list47.pages.dev': 1,
  'xiaoyao-list48.pages.dev': 1,
  'xiaoyao-list49.pages.dev': 1,
  'xiaoyao-list50.pages.dev': 1,
};
/* 永不缓存：SW 脚本自身、版本文件 */
const SKIP_PATHS = { '/sw.js': 1, '/version.txt': 1 };

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.indexOf('xy-static-') === 0 && k !== CACHE).map((k) => caches.delete(k)));
    } catch (_) {}
    try { await self.clients.claim(); } catch (_) {}
  })());
});

function isCacheable(res) {
  if (!res) return false;
  if (!res.ok) return false;
  if (res.status !== 200) return false; // 206 部分响应不缓存
  return res.type === 'basic' || res.type === 'cors';
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  const sameOrigin = url.origin === self.location.origin;
  const crossOk = !sameOrigin && !!CROSS_HOSTS[url.hostname];
  if (!sameOrigin && !crossOk) return;
  if (sameOrigin && SKIP_PATHS[url.pathname]) return;
  if (req.headers.has('range')) return;

  /* 导航（打开 app.html / index.html）：门禁跳转带 ?t=时间戳，缓存键归一化成「源+路径」，
     这样不管查询串怎么变都命中同一份 HTML */
  const isNav = req.mode === 'navigate';
  const pagePath = url.pathname === '/' ? '/index.html' : url.pathname;
  const normUrl = url.origin + pagePath + (url.search || '');
  const key = isNav ? (url.origin + pagePath) : normUrl;

  event.respondWith((async () => {
    let cache = null;
    try { cache = await caches.open(CACHE); } catch (_) {}
    if (cache) {
      try {
        const hit = await cache.match(key, { ignoreVary: true });
        if (hit) return hit;
      } catch (_) {}
    }
    try {
      const res = await fetch(req);
      if (cache && isCacheable(res)) {
        try { await cache.put(key, res.clone()); } catch (_) {}
      }
      return res;
    } catch (err) {
      if (cache) {
        try {
          const hit = await cache.match(key, { ignoreVary: true });
          if (hit) return hit;
        } catch (_) {}
      }
      throw err;
    }
  })());
});
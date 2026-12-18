/**
 * 幕间 MUJIAN — Cloudflare Pages advanced-mode Worker
 * 静态资源 + 登录门禁 + 第三方接口 / HLS 代理
 */

const API_HOSTS = new Set([
  'lzzyapi.com',
  'www.lzzyapi.com',
  'ffzy.tv',
  'api.yyzy-tv.vip',
  'www.huyaapi.com',
  'cj.rycjapi.com',
  'api.apibdzy.com',
  'hhzyapi.com',
  'subocj.com',
  'jyzyapi.com',
  'api.juliang.live',
  'raw.githubusercontent.com',
]);

// 巨量线路（jl）的播放域名 jimaoysNN.com：校验带 www 的 Referer，各数字域名互为镜像
const JIMAO_HOST_RE = /^jimaoys\d+\.com$/i;
const JIMAO_MIRRORS = ['jimaoys88.com', 'jimaoys96.com', 'jimaoys86.com', 'jimaoys90.com', 'jimaoys92.com'];

const MEDIA_RE = /\.(m3u8|ts|m4s|mp4|m4v|key|aac|vtt|srt|jpg|jpeg|png|webp|gif|avif|svg|ico|woff2?|ttf)(\?|$)/i;
const PLAYLIST_RE = /\.m3u8(\?|$)/i;
const IMAGE_RE = /\.(jpg|jpeg|png|webp|gif|avif|svg|ico)(\?|$)/i;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const COOKIE = 'mj_auth';
const SESSION_DAYS = 7;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, HEAD, OPTIONS',
  'access-control-allow-headers': 'Range, Content-Type, Accept, Origin',
  'access-control-expose-headers': 'Content-Length, Content-Range, Accept-Ranges',
};

// 门禁页本身及其资源保持公开，其余静态文件（data / js / css / 分片）都要登录
const PUBLIC_PATHS = new Set(['/', '/index.html', '/favicon.ico', '/robots.txt', '/version.txt']);
const PUBLIC_PREFIXES = ['/assets/gate/', '/assets/img/', '/assets/fonts/'];
// 仓库内部文件：即使登录也不对外提供，避免泄露口令、采集脚本与部署配置
const INTERNAL_RE = /^\/(?:scripts|deploy|\.github)(?:\/|$)|^\/(?:setup\.md|third_party_notices\.md|readme\.md|wrangler\.toml|_headers|_worker\.js|\.gitignore|package\.json|package-lock\.json)$/i;

function isPublicPath(p) {
  const s = p.toLowerCase();
  if (PUBLIC_PATHS.has(s)) return true;
  return PUBLIC_PREFIXES.some((pre) => s.startsWith(pre));
}

function notFound() {
  return new Response('Not Found', {
    status: 404,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow',
    },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    let path = url.pathname;
    // 归一化编码路径，避免 /%61pp.html 之类绕过入口门禁
    for (let i = 0; i < 2; i++) {
      try {
        const decoded = decodeURIComponent(path);
        if (decoded === path) break;
        path = decoded;
      } catch (_) { break; }
    }
    path = path.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
    const gatePath = path.toLowerCase().replace(/\/+$/, '') || '/';

    if (path === '/api/login') return handleLogin(request, env, url);
    if (path === '/api/logout') return handleLogout(url);
    if (path === '/api/session') return handleSession(request, env);
    if (path === '/api/health') return json({ ok: true, t: Date.now() });

    if (path === '/api/proxy') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (!(await isAuthed(request, env))) return json({ error: 'unauthorized' }, 401);
      return handleProxy(request, url, ctx);
    }

    if (path === '/api/local-search') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (!(await isAuthed(request, env))) return json({ error: 'unauthorized' }, 401);
      return handleLocalSearch(env, url);
    }

    if (INTERNAL_RE.test(gatePath)) return notFound();

    const authed = await isAuthed(request, env);

    // 影视站入口需要登录；门禁页与它的图片/音频保持公开
    // 注意：Pages 会把 /app.html 308 到 /app，这里不能再反向跳回，否则死循环
    if (gatePath === '/app.html' || gatePath === '/app') {
      if (!authed) return Response.redirect(new URL('/?access=1', url).toString(), 302);
    } else if (!isPublicPath(gatePath) && !authed) {
      return notFound();
    }

    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers: new Headers(res.headers),
    });
    const ct = out.headers.get('content-type') || '';

    // Pages 的 SPA 回退会把不存在的路径返回成 200 的 index.html。
    // 除三个真实页面外，一律改回 404，避免 JSON/图片/接口路径拿到 HTML。
    const isPage = path === '/' || path === '/index.html' || path === '/app.html' || path === '/app';
    if (out.status === 200 && ct.includes('text/html') && !isPage) return notFound();

    if (ct.includes('text/html')) {
      out.headers.set('x-frame-options', 'SAMEORIGIN');
      out.headers.set('x-content-type-options', 'nosniff');
      out.headers.set('referrer-policy', 'no-referrer');
      out.headers.set('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=()');
      out.headers.set('x-robots-tag', 'noindex, nofollow, noarchive, nosnippet');
      out.headers.set('cache-control', 'public, max-age=0, must-revalidate');
    } else if (/\.(js|css)$/i.test(path)) {
      out.headers.set('cache-control', 'public, max-age=3600, must-revalidate');
    } else if (/\.(jpg|jpeg|png|webp|gif|avif|svg|woff2?|ttf|ico)$/i.test(path)) {
      out.headers.set('cache-control', 'public, max-age=604800');
    }
    return out;
  },
};

/* ---------------- auth ---------------- */
async function handleLogin(request, env, url) {
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  let body = {};
  try { body = await request.json(); } catch (_) {}
  const expected = String(env.SITE_PASSCODE || '123456');
  const got = String(body.password || '');
  if (!safeEqual(got, expected)) {
    await new Promise((r) => setTimeout(r, 280));
    return json({ ok: false, error: 'Passcode not recognised.' }, 401);
  }
  const token = await makeToken(env);
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  const cookie = `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`;
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'set-cookie': cookie,
    },
  });
}

function handleLogout(url) {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'set-cookie': `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
    },
  });
}

async function handleSession(request, env) {
  const ok = await isAuthed(request, env);
  return json({ ok }, ok ? 200 : 401);
}

async function isAuthed(request, env) {
  const cookie = parseCookies(request.headers.get('cookie') || '')[COOKIE];
  if (!cookie) return false;
  return verifyToken(cookie, env);
}

function parseCookies(str) {
  const out = {};
  str.split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i < 0) return;
    out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  });
  return out;
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

async function hmac(env, text) {
  const secret = String(env.SESSION_SECRET || 'mujian-studio-session-v1-2026') + '::' + String(env.SITE_PASSCODE || '123456');
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function makeToken(env) {
  const exp = Date.now() + SESSION_DAYS * 86400000;
  const sig = await hmac(env, 'v1:' + exp);
  return exp + '.' + sig;
}

async function verifyToken(token, env) {
  const i = token.indexOf('.');
  if (i < 1) return false;
  const exp = Number(token.slice(0, i));
  const sig = token.slice(i + 1);
  if (!exp || exp < Date.now()) return false;
  const good = await hmac(env, 'v1:' + exp);
  return safeEqual(sig, good);
}

/* ---------------- proxy ---------------- */
async function handleProxy(request, url, ctx) {
  const raw = url.searchParams.get('u');
  if (!raw) return json({ error: 'missing u' }, 400);
  if (raw.length > 5000) return json({ error: 'url too long' }, 414);

  let target;
  try { target = new URL(raw); } catch (_) { return json({ error: 'bad url' }, 400); }
  if (!/^https?:$/.test(target.protocol)) return json({ error: 'bad protocol' }, 400);

  const liveMode = url.searchParams.get('live') === '1';
  const isApi = API_HOSTS.has(target.hostname);
  const looksMedia = MEDIA_RE.test(target.pathname) || MEDIA_RE.test(target.search);
  if (!isApi && !looksMedia && !(liveMode && request.method === 'GET')) return json({ error: 'host not allowed' }, 403);

  const secFetch = request.headers.get('sec-fetch-site');
  if (secFetch && secFetch !== 'same-origin' && secFetch !== 'none') {
    return json({ error: 'cross-site request blocked' }, 403);
  }

  const isPlaylist = PLAYLIST_RE.test(target.pathname);
  const isImage = IMAGE_RE.test(target.pathname);
  const cacheable = isApi || isImage;
  const cache = (typeof caches !== 'undefined' && caches.default) ? caches.default : null;
  let cacheKey = null;
  if (cache && cacheable && request.method === 'GET') {
    cacheKey = new Request(url.toString(), { method: 'GET' });
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const r = new Response(hit.body, { status: hit.status, headers: new Headers(hit.headers) });
        Object.entries(CORS).forEach(([k, v]) => r.headers.set(k, v));
        r.headers.set('x-proxy-cache', 'HIT');
        return r;
      }
    } catch (_) {}
  }

  const makeHeaders = (t) => {
    const h = new Headers({
      'user-agent': UA,
      'accept': request.headers.get('accept') || '*/*',
      'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
      'referer': JIMAO_HOST_RE.test(t.hostname) ? ('https://www.' + t.hostname.toLowerCase() + '/') : (t.origin + '/'),
    });
    const range = request.headers.get('range');
    if (range) h.set('range', range);
    return h;
  };

  // 巨量 m3u8 会偶发 403/5xx 且 jimaoys94.com 已被上游拒绝：同路径在其它数字镜像域名上内容一致，逐个回退
  const candidates = [target];
  if (JIMAO_HOST_RE.test(target.hostname)) {
    for (const host of JIMAO_MIRRORS) {
      if (host === target.hostname.toLowerCase()) continue;
      try {
        const mirror = new URL(target.toString());
        mirror.hostname = host;
        candidates.push(mirror);
      } catch (_) {}
    }
  }
  let upstream = null;
  let lastFail = null;
  const deadline = Date.now() + 22000;
  for (let ci = 0; ci < candidates.length; ci++) {
    const cur = candidates[ci];
    const ctrl = new AbortController();
    const budget = Math.min(12000, Math.max(2500, deadline - Date.now()));
    const timer = setTimeout(() => ctrl.abort(), budget);
    try {
      const res = await fetch(cur.toString(), {
        method: request.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: makeHeaders(cur),
        redirect: 'follow',
        signal: ctrl.signal,
      });
      if (res.ok || res.status === 206) { upstream = res; break; }
      lastFail = res;
      if (ci < candidates.length - 1) { try { res.body && res.body.cancel(); } catch (_) {} }
    } catch (e) {
      lastFail = e;
    } finally {
      clearTimeout(timer);
    }
    if (!JIMAO_HOST_RE.test(target.hostname)) break;
    if (Date.now() > deadline) break;
  }

  if (!upstream) {
    if (lastFail && lastFail.status) {
      return new Response(lastFail.body, {
        status: lastFail.status,
        headers: {
          ...CORS,
          'content-type': lastFail.headers.get('content-type') || 'text/plain; charset=utf-8',
          'cache-control': 'no-store',
        },
      });
    }
    return json({ error: 'upstream failed', detail: String((lastFail && lastFail.message) || lastFail || '').slice(0, 160) }, 504);
  }

  const finalUrl = upstream.url || target.toString();
  const ct = (upstream.headers.get('content-type') || '').toLowerCase();
  // 点播播放已改为浏览器直连上游 CDN，不再经代理重写分片；只有直播（live=1）仍需把 m3u8 里的子资源改写到同源代理
  let needRewrite = liveMode && (isPlaylist || ct.includes('mpegurl') || ct.includes('m3u8'));
  let preText = null;
  let preBody = null;
  // 直播源里有些 HLS 地址不带 .m3u8 后缀：live=1 时按内容判断是否需要重写子资源；
  // 已经带媒体后缀的分片（ts/m4s 等）直接流式透传，避免被误当文本读取
  if (!needRewrite && liveMode && !looksMedia && request.method === 'GET') {
    const buf = new Uint8Array(await upstream.arrayBuffer());
    const head = new TextDecoder().decode(buf.slice(0, 24));
    if (/^\s*#EXTM3U/i.test(head)) {
      preText = new TextDecoder().decode(buf);
      needRewrite = true;
    } else {
      preBody = buf;
    }
  }

  if (needRewrite) {
    let text = preText != null ? preText : await upstream.text();
    const base = new URL(finalUrl);
    const proxyAbs = liveMode ? `${url.origin}/api/proxy?live=1&u=` : `${url.origin}/api/proxy?u=`;
    const toProxy = (u) => {
      try { return proxyAbs + encodeURIComponent(new URL(u, base).toString()); }
      catch (_) { return u; }
    };
    text = text.split('\n').map((line) => {
      const s = line.trim();
      if (!s) return line;
      if (s.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (m, u) => `URI="${toProxy(u)}"`);
      }
      return toProxy(s);
    }).join('\n');

    return new Response(text, {
      status: 200,
      headers: {
        ...CORS,
        'content-type': 'application/vnd.apple.mpegurl; charset=utf-8',
        'cache-control': 'no-store, no-cache, must-revalidate',
        'x-proxy': 'rewrite',
      },
    });
  }

  if (preBody != null) {
    return new Response(request.method === 'HEAD' ? null : preBody, {
      status: upstream.status,
      headers: {
        ...CORS,
        'content-type': upstream.headers.get('content-type') || 'application/octet-stream',
        'cache-control': 'no-store',
      },
    });
  }

  const outHeaders = new Headers(CORS);
  outHeaders.set('content-type', upstream.headers.get('content-type') || 'application/octet-stream');
  const cr = upstream.headers.get('content-range');
  if (cr) outHeaders.set('content-range', cr);
  outHeaders.set('accept-ranges', upstream.headers.get('accept-ranges') || 'bytes');

  let maxAge = 600;
  if (isApi) maxAge = 300;
  else if (isImage) maxAge = 86400;
  outHeaders.set('cache-control', `public, max-age=${maxAge}`);

  const out = new Response(request.method === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    headers: outHeaders,
  });

  if (cache && cacheKey && upstream.status === 200 && ctx && ctx.waitUntil) {
    try { ctx.waitUntil(cache.put(cacheKey, out.clone())); } catch (_) {}
  }
  return out;
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...CORS,
      'cache-control': 'no-store',
    },
  });
}


/* ---------------- server-side local catalog search ---------------- */
const LS_BUCKETS = 64;
// 索引按 CHUNK_SIZE=12000 切分，全库只有 30 片：单次请求能扫完所有候选分片，
// 结果不再因分片上限被截断（Pages Functions 单次子请求上限 50，30 片 + gram 桶 < 40）。
const LS_MAX_CHUNKS = 40;
const LS_PAGE_DEFAULT = 21; // 桌面 7 列×3 行、手机 3 列×7 行，都是整行
const LS_PAGE_MAX = 60;

/* 同一关键词的命中列表在 isolate 内缓存 10 分钟：下滑加载第 2 页起直接切片返回，不再重扫分片 */
const lsHitsCache = new Map();
let lsHitsCacheItems = 0;
const LS_HITS_TTL = 10 * 60 * 1000;
const LS_HITS_MAX_KEYS = 6;
const LS_HITS_MAX_ITEMS = 60000;

function lsCacheGet(key) {
  const hit = lsHitsCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > LS_HITS_TTL) {
    lsHitsCache.delete(key);
    lsHitsCacheItems -= hit.items.length;
    return null;
  }
  return hit;
}

function lsCachePut(key, entry) {
  if (lsHitsCache.has(key)) {
    lsHitsCacheItems -= lsHitsCache.get(key).items.length;
    lsHitsCache.delete(key);
  }
  lsHitsCache.set(key, entry);
  lsHitsCacheItems += entry.items.length;
  while (lsHitsCache.size > LS_HITS_MAX_KEYS || lsHitsCacheItems > LS_HITS_MAX_ITEMS) {
    const oldestKey = lsHitsCache.keys().next().value;
    const oldest = lsHitsCache.get(oldestKey);
    lsHitsCache.delete(oldestKey);
    lsHitsCacheItems -= oldest.items.length;
    if (oldestKey === key) break;
  }
}

/* 候选分片超过上限时均匀抽样，避免只扫到排在前面的分类 */
function lsSpread(arr, max) {
  if (arr.length <= max) return arr;
  const out = [];
  for (let i = 0; i < max; i++) out.push(arr[Math.floor((i * arr.length) / max)]);
  return out;
}

function lsBucketOf(gram) {
  let h = 2166136261;
  for (const ch of gram) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h % LS_BUCKETS;
}

async function lsAssetJson(env, url, path) {
  const target = new URL(path, url.origin).toString();
  const res = await env.ASSETS.fetch(new Request(target, {
    method: 'GET',
    headers: { accept: 'application/json' },
  }));
  if (!res.ok) throw new Error('asset ' + path + ' ' + res.status);
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('json')) throw new Error('asset ' + path + ' is not json');
  return res.json();
}

async function lsScanCatalog(env, url, terms, qLower) {
  const meta = await lsAssetJson(env, url, '/data/catalog/search/meta.json');
  const bucketCache = new Map();
  async function getBucket(b) {
    if (bucketCache.has(b)) return bucketCache.get(b);
    const data = await lsAssetJson(env, url, `/data/catalog/search/g${String(b).padStart(2, '0')}.json`);
    bucketCache.set(b, data);
    return data;
  }
  const empty = { total: 0, partial: false, items: [] };
  const termSets = [];
  for (const term of terms) {
    const chars = Array.from(term);
    const grams = chars.length === 1
      ? [term]
      : chars.slice(0, -1).map((c, i) => c + chars[i + 1]);
    const sets = [];
    for (const g of grams) {
      const bucket = await getBucket(lsBucketOf(g));
      const list = bucket[g];
      if (!Array.isArray(list) || !list.length) return empty;
      sets.push(new Set(list));
    }
    if (!sets.length) continue;
    sets.sort((a, b) => a.size - b.size);
    const inter = new Set([...sets[0]].filter((n) => sets.every((s) => s.has(n))));
    if (!inter.size) return empty;
    termSets.push(inter);
  }
  termSets.sort((a, b) => a.size - b.size);
  let candidates = [...termSets[0]].filter((n) => termSets.every((s) => s.has(n))).sort((a, b) => a - b);
  if (!candidates.length) return empty;
  const partial = candidates.length > LS_MAX_CHUNKS;
  if (partial) candidates = lsSpread(candidates, LS_MAX_CHUNKS);
  if (meta && typeof meta.chunks === 'number') {
    candidates = candidates.filter((n) => n >= 0 && n < meta.chunks);
  }

  // 分片比原来大 5 倍，按小批并行取、扫完即弃，避免一次把全库解析结果都留在内存里
  const hits = [];
  const BATCH = 5;
  for (let i = 0; i < candidates.length; i += BATCH) {
    const batch = candidates.slice(i, i + BATCH);
    const docs = await Promise.all(batch.map((n) =>
      lsAssetJson(env, url, `/data/catalog/search/c${String(n).padStart(3, '0')}.json`)
    ));
    for (const doc of docs) {
      const catName = doc.name || doc.cat || '';
      const items = Array.isArray(doc.items) ? doc.items : [];
      for (const rec of items) {
        if (!Array.isArray(rec) || rec.length < 5) continue;
        const id = rec[0], name = String(rec[1] || ''), year = String(rec[2] || '');
        const typeName = String(rec[3] || ''), source = String(rec[4] || '');
        const episodes = Number(rec[5] || 0);
        const lines = Number(rec[6] || 1);
        const hay = (name + ' ' + year + ' ' + typeName).toLowerCase().replace(/\s+/g, '');
        if (!terms.every((t) => hay.includes(t))) continue;
        const nl = name.toLowerCase().replace(/\s+/g, '');
        const qKey = terms.join('');
        let score = 3;
        if (nl === qKey) score = 0;
        else if (nl.startsWith(qKey)) score = 1;
        else if (nl.includes(qKey)) score = 2;
        else if (year && qKey.includes(year)) score = 2;
        hits.push({ id, name, year, typeName, source, episodes, lines, category: catName, score });
      }
    }
  }
  hits.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    const ya = parseInt(a.year, 10) || 0;
    const yb = parseInt(b.year, 10) || 0;
    if (ya !== yb) return yb - ya;
    if (a.name !== b.name) return a.name < b.name ? -1 : 1;
    return (Number(a.id) || 0) - (Number(b.id) || 0);
  });
  return { total: hits.length, partial, items: hits.map(({ score, ...it }) => it) };
}

async function handleLocalSearch(env, url) {
  const q = (url.searchParams.get('q') || '').trim();
  const limitRaw = Number(url.searchParams.get('limit') || LS_PAGE_DEFAULT);
  const limit = Math.min(Math.max(Number.isFinite(limitRaw) ? Math.floor(limitRaw) : LS_PAGE_DEFAULT, 1), LS_PAGE_MAX);
  const offsetRaw = Number(url.searchParams.get('offset') || 0);
  const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? Math.floor(offsetRaw) : 0;
  const empty = { ok: true, q, total: 0, offset, limit, shown: 0, items: [], partial: false, hasMore: false };
  if (!q) return json(empty);
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return json(empty);

  const cacheKey = terms.join(' ');
  let entry = lsCacheGet(cacheKey);
  if (!entry) {
    try {
      entry = await lsScanCatalog(env, url, terms, q.toLowerCase());
      entry.ts = Date.now();
      lsCachePut(cacheKey, entry);
    } catch (e) {
      return json({ ok: false, error: String(e && e.message ? e.message : e), q, total: 0, offset, limit, shown: 0, items: [], partial: false, hasMore: false }, 500);
    }
  }

  const page = entry.items.slice(offset, offset + limit);
  return json({
    ok: true,
    q,
    total: entry.total,
    offset,
    limit,
    shown: page.length,
    items: page,
    partial: !!entry.partial,
    hasMore: offset + page.length < entry.total,
  });
}

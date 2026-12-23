/* =========================================================
   幕间 MUJIAN — API adapters (JSON + XML / maccms)
   ========================================================= */
(function () {
  'use strict';

  const { SOURCES, SOURCE_MAP, CATEGORIES, BLOCK_WORDS, BLOCK_IDS, COMMENTARY_IDS, COMMENTARY_RE, COMMENTARY_TITLE_RE, classifyType } = MJ;
  /* 静态数据版本：data/ 下的 JSON 有变化时随发版一起 bump，绕开边缘/浏览器旧缓存 */
  const DATA_V = '202612231156';
  const dv = (url) => url + (url.indexOf('?') < 0 ? '?' : '&') + 'v=' + DATA_V;
  const itemCache = new Map();
  const status = {};
  SOURCES.forEach((s) => { status[s.id] = { state: 'idle', ms: 0, at: 0, count: 0 }; });

  // 封面一律直连，绝不走本站代理/Worker；直连失败由前端换成静态「跑路」占位图。
  function imgUrl(pic) {
    if (!pic) return '';
    let u = String(pic).trim();
    // 清理片源脏数据：部分海报 URL 末尾被追加了 #err2026-12-15#err... 错误标记，会导致图片 404/418
    const bad = u.indexOf('#err');
    if (bad > -1) u = u.slice(0, bad);
    u = u.trim();
    if (!u) return '';
    if (u.startsWith('//')) u = 'https:' + u;
    if (u.startsWith('http://')) u = 'https://' + u.slice(7);
    return u;
  }
  function imgProxy(pic) { return imgUrl(pic); }

  function cleanText(html) {
    if (!html) return '';
    let s = String(html);
    s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '');
    try {
      const ta = document.createElement('textarea');
      ta.innerHTML = s;
      s = ta.value;
    } catch (_) {}
    return s
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function titleKey(title) {
    return String(title || '')
      .replace(/\s+/g, '')
      .replace(/[《》【】\[\]（）()·•.,，。:：!！?？'"“”‘’\-_/\\|]/g, '')
      .toLowerCase();
  }

  function parseGroups(playFrom, playUrl) {
    const froms = String(playFrom || '').split('$$$');
    const groups = String(playUrl || '').split('$$$');
    const out = [];
    groups.forEach((raw, gi) => {
      if (!raw) return;
      const eps = [];
      raw.split('#').forEach((seg, i) => {
        const idx = seg.indexOf('$');
        let name, url;
        if (idx === -1) {
          name = '第' + (i + 1) + '集';
          url = seg.trim();
        } else {
          name = seg.slice(0, idx).trim() || '第' + (i + 1) + '集';
          url = seg.slice(idx + 1).trim();
          const extra = url.indexOf('$');
          if (extra > -1) url = url.slice(0, extra);
        }
        if (!/^https?:\/\//i.test(url)) return;
        if (!/\.(m3u8|mp4)(\?|#|$)/i.test(url) && !/m3u8|mp4/i.test(url)) return;
        eps.push({ name: name.replace(/\s+/g, ' ').slice(0, 40), url });
      });
      if (eps.length) out.push({ from: (froms[gi] || '线路' + (gi + 1)).trim(), episodes: eps });
    });
    return out;
  }

  function catFromType(typeName, typeId1) {
    const c = classifyType(typeName);
    if (c === 'blocked') return '';
    if (c) return c;
    return { 1: 'movie', 2: 'tv', 3: 'variety', 4: 'anime' }[Number(typeId1)] || '';
  }

  function blocked(sourceId, typeId, typeName, name) {
    const cids = COMMENTARY_IDS[sourceId] || [];
    if (cids.includes(Number(typeId))) return true;
    if (COMMENTARY_RE.test(String(typeName || ''))) return true;
    if (COMMENTARY_TITLE_RE.test(String(name || ''))) return true;
    const ids = BLOCK_IDS[sourceId] || [];
    if (ids.includes(Number(typeId))) return true;
    return BLOCK_WORDS.test(String(typeName || '') + ' ' + String(name || ''));
  }

  /* 上游 vod_id 可能是超长整数：JS Number 会丢精度导致详情查不到，
     超过安全整数范围时保留字符串原样，普通小 id 仍转数字保持兼容。 */
  function normId(v) {
    const raw = (v === undefined || v === null) ? '' : String(v).trim();
    if (!raw || raw === '0') return null;
    const n = Number(raw);
    if (Number.isSafeInteger(n) && n > 0) return n;
    return raw;
  }

  function baseItem(source, o) {
    const id = normId(o.id);
    if (!id || !o.name) return null;
    if (blocked(source.id, o.typeId, o.typeName, o.name)) return null;
    const item = {
      key: source.id + ':' + id,
      source: source.id,
      sourceName: source.name,
      id,
      name: String(o.name).trim(),
      sub: o.sub || '',
      pic: o.pic || '',
      typeId: Number(o.typeId) || 0,
      typeName: o.typeName || '',
      cat: catFromType(o.typeName, o.typeId1),
      year: o.year ? String(o.year) : '',
      area: o.area || '',
      lang: o.lang || '',
      remarks: o.remarks || '',
      actor: o.actor || '',
      director: o.director || '',
      desc: cleanText(o.desc || ''),
      score: o.score && Number(o.score) > 0 ? Number(o.score).toFixed(1) : '',
      hits: Number(o.hits) || 0,
      updatedAt: o.updatedAt || '',
      groups: parseGroups(o.playFrom, o.playUrl),
    };
    itemCache.set(item.key, item);
    return item;
  }

  function fromJson(source, v) {
    return baseItem(source, {
      id: v.vod_id,
      name: v.vod_name,
      sub: v.vod_sub,
      pic: v.vod_pic,
      typeId: v.type_id,
      typeId1: v.type_id_1,
      typeName: v.type_name || v.vod_class,
      year: v.vod_year,
      area: v.vod_area,
      lang: v.vod_lang,
      remarks: v.vod_remarks,
      actor: v.vod_actor,
      director: v.vod_director,
      desc: v.vod_content || v.vod_blurb,
      score: v.vod_douban_score && Number(v.vod_douban_score) > 0 ? Number(v.vod_douban_score).toFixed(1)
           : (v.vod_score && Number(v.vod_score) > 0 ? Number(v.vod_score).toFixed(1) : ''),
      hits: v.vod_hits,
      updatedAt: v.vod_time,
      playFrom: v.vod_play_from,
      playUrl: v.vod_play_url,
    });
  }

  /* ---------------- 静态数据层 ----------------
     全部数据来自仓库 data/ 下的静态构建产物（同源 / 两个 Pages 数据仓），纯静态、不回源上游。 */
  const localPromises = new Map();

  function localJson(path, timeout, retries) {
    if (localPromises.has(path)) return localPromises.get(path);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const p = (async () => {
      const attempts = Math.max(0, retries | 0) + 1;
      let lastErr;
      for (let a = 0; a < attempts; a++) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeout || 8000);
        try {
          const r = await fetch(path, {
            credentials: 'same-origin',
            headers: { accept: 'application/json' },
            signal: ctrl.signal,
          });
          if (r.status === 401) {
            location.replace('/?access=1');
            throw new Error('登录已过期');
          }
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const ct = (r.headers.get('content-type') || '').toLowerCase();
          if (ct && ct.indexOf('json') < 0) throw new Error('非 JSON 响应');
          return await r.json();
        } catch (e) {
          lastErr = e;
        } finally {
          clearTimeout(timer);
        }
        if (a < attempts - 1) await wait(300 * (a + 1));
      }
      throw lastErr;
    })();
    localPromises.set(path, p);
    p.catch(() => { if (localPromises.get(path) === p) localPromises.delete(path); });
    return p;
  }

  function mapStatic(source, rawItems) {
    return (rawItems || []).map((v) => fromJson(source, v)).filter(Boolean);
  }

  /* 首页静态数据：data/home-<源>.json，各主分类最新 18 条 */
  async function localHome(sourceId) {
    const source = SOURCE_MAP[sourceId];
    if (!source) throw new Error('未知线路');
    const started = Date.now();
    const doc = await localJson(dv('data/home-' + sourceId + '.json'));
    if (!doc || !doc.cats) throw new Error('首页静态数据缺失');
    const cats = {};
    let count = 0;
    Object.keys(doc.cats).forEach((k) => {
      const list = mapStatic(source, doc.cats[k]);
      cats[k] = list;
      count += list.length;
    });
    if (!count) throw new Error('首页静态数据为空');
    status[sourceId] = { state: 'ok', ms: Date.now() - started, at: Date.now(), count, local: true, slow: false };
    return { updated: doc.updated || '', cats };
  }

  /* 子分类在某个线路下的 tid 集合；主分类/全部返回 null（不做额外过滤） */
  function localSubIds(sourceId, catKey, subKey) {
    if (!subKey) return null;
    const cat = (CATEGORIES || []).find((c) => c.key === catKey);
    const sub = cat && (cat.subs || []).find((x) => x.key === subKey);
    const ids = sub && sub.ids && sub.ids[sourceId];
    return Array.isArray(ids) && ids.length ? new Set(ids.map(String)) : null;
  }

  /* 分类首屏静态数据：data/topcat/<源>/<主分类>[-<子分类>].json，最新 120 条 + 真实总数。
     auto_update 每 12h 只更新 home-<源>.json / latest18-<源>.json，不重写 topcat；
     这里把 home 中已采集的当日在增量条目合并进首屏（按 vod_time 重新排序取 120），
     避免首页已经出现的新片在片库第一屏看不到。 */
  async function localTopcat(sourceId, catKey, subKey) {
    const source = SOURCE_MAP[sourceId];
    if (!source) throw new Error('未知线路');
    const started = Date.now();
    const name = String(catKey || 'all') + (subKey ? '-' + subKey : '');
    if (subKey && !localSubIds(sourceId, catKey, subKey)) {
      /* 该线路没有配置这个子分类（上游无此类型）：返回空列表而不是 404 报错 */
      return { items: [], total: 0, updated: '' };
    }
    const [doc, homeDoc] = await Promise.all([
      localJson(dv('data/topcat/' + sourceId + '/' + name + '.json')),
      localJson(dv('data/home-' + sourceId + '.json')).catch(() => null),
    ]);
    if (!doc || !Array.isArray(doc.items)) throw new Error('分类静态数据缺失');
    let raw = doc.items;
    if (homeDoc && homeDoc.cats) {
      let fresh = [];
      if (catKey === 'all') {
        Object.keys(homeDoc.cats).forEach((k) => {
          if (Array.isArray(homeDoc.cats[k])) fresh = fresh.concat(homeDoc.cats[k]);
        });
      } else if (Array.isArray(homeDoc.cats[catKey])) {
        fresh = homeDoc.cats[catKey];
      }
      const subIds = localSubIds(sourceId, catKey, subKey);
      if (subIds) fresh = fresh.filter((v) => subIds.has(String(v.type_id)) || subIds.has(String(v.type_id_1)));
      if (fresh.length) {
        const seen = new Set();
        const mergedRaw = [];
        [...fresh, ...raw].forEach((v) => {
          const id = v && v.vod_id;
          if (id == null || seen.has(id)) return;
          seen.add(id);
          mergedRaw.push(v);
        });
        mergedRaw.sort((a, b) => String(b.vod_time || '').localeCompare(String(a.vod_time || '')));
        raw = mergedRaw;
      }
    }
    const items = mapStatic(source, raw).slice(0, 120);
    const total = Number(doc.total);
    status[sourceId] = { state: 'ok', ms: Date.now() - started, at: Date.now(), count: items.length, local: true, slow: false };
    return {
      items,
      total: Number.isFinite(total) && total >= items.length ? total : items.length,
      updated: doc.updated || (homeDoc && homeDoc.updated) || '',
    };
  }

  /* 各源/各分类真实总数（data/topcat/counts.json），首页“共 N 部”用，全站只取一次 */
  let countsPromise = null;
  function localCounts() {
    if (!countsPromise) {
      countsPromise = localJson(dv('data/topcat/counts.json')).catch(() => {
        countsPromise = null;
        return null;
      });
    }
    return countsPromise;
  }

  /* 后台本地片库目录搜索：由 Worker 读目录索引并返回集数 / 线路数，前端不加载整库 */
  // ── 本地静态分页索引（片库）──
  // 独立 Pages 项目池：xiaoyao-list2~50，跳过已弃用的 list7（更新到 95% 自动滚到下一仓）。
  // 运行时读各仓 meta.json 决定每个源走哪个仓（越靠后的仓优先级越高）；只读静态分页文件，不调上游接口。
  const LIST_ORIGIN = 'https://xiaoyao-list2.pages.dev';
  const LIST_ORIGINS = Array.from({ length: 49 }, (_, i) => i + 2)
    .filter((n) => n !== 7)
    .map((n) => 'https://xiaoyao-list' + n + '.pages.dev');
  const listCache = new Map();
  let listRoutesPromise = null;
  function listRoutes() {
    if (!listRoutesPromise) {
      listRoutesPromise = Promise.all(LIST_ORIGINS.map((origin) =>
        fetch(dv(origin + '/list/meta.json'), { credentials: 'omit' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      )).then((docs) => {
        if (!docs.some((d) => d && d.sources)) { listRoutesPromise = null; return {}; }
        const route = {};
        docs.forEach((doc, i) => {
          if (doc && doc.sources) Object.keys(doc.sources).forEach((s) => { route[s] = LIST_ORIGINS[i]; });
        });
        return route;
      });
    }
    return listRoutesPromise;
  }

  function rowToItem(source, row) {
    const id = String(row[0] || '');
    const item = {
      key: source.id + ':' + id,
      source: source.id,
      sourceName: source.name,
      id,
      name: String(row[1] || '').trim(),
      pic: row[2] || '',
      year: String(row[3] || ''),
      area: row[4] || '',
      remarks: row[5] || '',
      typeName: row[6] || '',
      score: row[7] && Number(row[7]) > 0 ? Number(row[7]).toFixed(1) : '',
      typeId: 0, typeId1: 0, sub: '', lang: '', actor: '', director: '',
      desc: '', hits: 0, updatedAt: '', groups: [],
    };
    return blocked(source.id, 0, item.typeName, item.name) ? null : item;
  }

  async function listPage(sourceId, catKey, page) {
    const source = SOURCE_MAP[sourceId] || SOURCES[0];
    const no = String(page).padStart(3, '0');
    let origin = LIST_ORIGIN;
    try {
      const route = await listRoutes();
      if (route[source.id]) origin = route[source.id];
    } catch (_) {}
    const url = origin + '/list/' + encodeURIComponent(source.id) + '/' + encodeURIComponent(catKey) + '/p' + no + '.json';
    let p = listCache.get(url);
    if (!p) {
      p = fetch(url, { cache: 'force-cache', credentials: 'omit' })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
        .then((doc) => ({
          page: doc.page || 1,
          pagecount: doc.pages || 1,
          total: doc.total || 0,
          local: true,
          items: (doc.items || []).map((row) => rowToItem(source, row)).filter(Boolean),
        }))
        .catch((e) => {
          listCache.delete(url);
          throw e;
        });
      listCache.set(url, p);
    }
    return p;
  }

  async function list(sourceId, catKey, subKey, page, _opts) {
    if (subKey) {
      /* 该线路没有配置这个子分类（上游无此类型）：返回空列表而不是 404 报错 */
      if (!localSubIds(sourceId, catKey, subKey)) {
        return { page: 1, pagecount: 1, total: 0, local: true, items: [] };
      }
      try {
        return await listPage(sourceId, String(catKey) + '-' + subKey, Math.max(1, page || 1));
      } catch (e) {
        /* 该源该子分类没有静态分页（如上游 0 条）：回退 topcat 首屏，避免整页报错 */
        if (e && /HTTP 404/.test(String(e.message))) return localTopcat(sourceId, catKey, subKey);
        throw e;
      }
    }
    return listPage(sourceId, catKey, Math.max(1, page || 1));
  }

  /* ---------- 本地目录搜索：前端直读静态索引，不经 Worker 接口 ---------- */
  const LS_BUCKETS = 64;
  const LS_MAX_CHUNKS = 40;
  const LS_PAGE_DEFAULT = 21;
  const LS_PAGE_MAX = 60;
  const LS_HITS_TTL = 10 * 60 * 1000;
  const LS_HITS_MAX_KEYS = 6;
  const LS_HITS_MAX_ITEMS = 60000;
  const CAT_TIMEOUT = 15000;
  const CAT_RETRIES = 1;
  const CAT_BATCH = 8;

  const lsHitsCache = new Map();
  let lsHitsCacheItems = 0;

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

  function lsCmpHits(a, b) {
    if (a.score !== b.score) return a.score - b.score;
    const ya = parseInt(a.year, 10) || 0;
    const yb = parseInt(b.year, 10) || 0;
    if (ya !== yb) return yb - ya;
    if (a.name !== b.name) return a.name < b.name ? -1 : 1;
    return (Number(a.id) || 0) - (Number(b.id) || 0);
  }

  async function lsScanCatalog(terms, onProgress) {
    const meta = await localJson(dv('/data/catalog/search/meta.json'), CAT_TIMEOUT, CAT_RETRIES);
    const bucketCache = new Map();
    async function getBucket(b) {
      const key = 'g' + String(b).padStart(2, '0');
      if (bucketCache.has(key)) return bucketCache.get(key);
      const data = await localJson(dv('/data/catalog/search/' + key + '.json'), CAT_TIMEOUT, CAT_RETRIES);
      bucketCache.set(key, data);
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
      const buckets = await Promise.all(grams.map((g) => getBucket(lsBucketOf(g))));
      for (let i = 0; i < grams.length; i++) {
        const list = buckets[i][grams[i]];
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

    const hits = [];
    const totalChunks = candidates.length;
    let done = 0;
    let failed = 0;
    let lastReport = 0;
    const scanDoc = (doc) => {
      const catName = doc.name || doc.cat || '';
      const items = Array.isArray(doc.items) ? doc.items : [];
      for (const rec of items) {
        if (!Array.isArray(rec) || rec.length < 5) continue;
        const id = rec[0], name = String(rec[1] || ''), year = String(rec[2] || '');
        const typeName = String(rec[3] || ''), source = String(rec[4] || '');
        const episodes = Number(rec[5] || 0);
        const lines = Number(rec[6] || 1);
        const pic = rec[7] ? String(rec[7]) : '';
        const hay = (name + ' ' + year + ' ' + typeName).toLowerCase().replace(/\s+/g, '');
        if (!terms.every((t) => hay.includes(t))) continue;
        const nl = name.toLowerCase().replace(/\s+/g, '');
        const qKey = terms.join('');
        let score = 3;
        if (nl === qKey) score = 0;
        else if (nl.startsWith(qKey)) score = 1;
        else if (nl.includes(qKey)) score = 2;
        else if (year && qKey.includes(year)) score = 2;
        hits.push({ id, name, year, typeName, source, episodes, lines, pic, category: catName, score });
      }
    };
    const report = (final) => {
      if (!onProgress) return;
      const now = Date.now();
      if (!final && now - lastReport < 250) return;
      lastReport = now;
      onProgress({ items: hits.slice().sort(lsCmpHits), done, chunks: totalChunks, failed, final: !!final });
    };
    /* 并发池：一个分片回来就立刻发下一个，不按批等最慢的那个；单个超时/失败只跳过自己 */
    const queue = candidates.slice();
    const worker = async () => {
      while (queue.length) {
        const n = queue.shift();
        try {
          const doc = await localJson(dv('/data/catalog/search/c' + String(n).padStart(3, '0') + '.json'), CAT_TIMEOUT, CAT_RETRIES);
          scanDoc(doc);
        } catch (e) {
          failed++;
        }
        done++;
        report(false);
      }
    };
    const poolSize = Math.min(CAT_BATCH, queue.length);
    await Promise.all(Array.from({ length: poolSize }, () => worker()));
    hits.sort(lsCmpHits);
    const outItems = hits.map(({ score, ...it }) => it);
    if (onProgress) onProgress({ items: hits.slice(), done, chunks: totalChunks, failed, final: true });
    return { total: outItems.length, partial, items: outItems, failed, chunks: totalChunks };
  }

  async function localCatalogSearch(wd, limit, offset, onProgress) {
    const q = String(wd || '').trim();
    const empty = { ok: true, q, total: 0, offset: 0, limit: LS_PAGE_DEFAULT, shown: 0, items: [], partial: false, hasMore: false };
    if (!q) return empty;
    const lim = Math.min(Math.max(Number.isFinite(Number(limit)) ? Math.floor(Number(limit)) : LS_PAGE_DEFAULT, 1), LS_PAGE_MAX);
    const off = Math.max(Number.isFinite(Number(offset)) ? Math.floor(Number(offset)) : 0, 0);
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return empty;

    const key = terms.join(' ');
    let entry = lsCacheGet(key);
    if (!entry) {
      const progressCb = onProgress ? (prog) => {
        const sorted = prog.items;
        const page = sorted.slice(off, off + lim).map(({ score, ...it }) => it);
        onProgress({
          ok: true, q,
          total: sorted.length,
          offset: off,
          limit: lim,
          shown: page.length,
          items: page,
          partial: false,
          scanning: !prog.final,
          scanDone: prog.done,
          scanTotal: prog.chunks,
          scanFailed: prog.failed,
          hasMore: false,
        });
      } : null;
      const scanned = await lsScanCatalog(terms, progressCb);
      entry = { total: scanned.total, partial: scanned.partial, items: scanned.items, failed: scanned.failed || 0 };
      entry.ts = Date.now();
      /* 有分片超时/失败时命中不全，不写缓存，下次搜索可重试补齐 */
      if (!entry.failed) lsCachePut(key, entry);
    }
    const page = entry.items.slice(off, off + lim);
    return {
      ok: true, q,
      total: entry.total,
      offset: off,
      limit: lim,
      shown: page.length,
      items: page,
      partial: !!entry.partial,
      scanning: false,
      scanFailed: entry.failed || 0,
      hasMore: off + page.length < entry.total,
    };
  }

  /* 详情不再请求上游接口：构建期已把全库播放地址切成静态桶（每源 512 桶），
     打开一部片只取一个桶（约 300KB，边缘缓存 + 浏览器缓存）。 */
  const DETAIL_ORIGIN = 'https://xiaoyao-detail.pages.dev';
  const DETAIL_ORIGINS = { jl: 'https://xiaoyao-detail-jl.pages.dev', mj: 'https://xiaoyao-detail-mj.pages.dev', yh: 'https://xiaoyao-detail-yh.pages.dev', wj: 'https://xiaoyao-detail-wj.pages.dev', uk: 'https://xiaoyao-detail-uk.pages.dev', gs: 'https://xiaoyao-detail-gs.pages.dev' };
  const DETAIL_BUCKETS = 512;
  const bucketCache = new Map();

  function bucketNo(id) {
    let h = 2166136261;
    const s = String(id);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h % DETAIL_BUCKETS;
  }

  function bucketMap(sourceId, id) {
    const no = bucketNo(id);
    const key = sourceId + '#' + no;
    let p = bucketCache.get(key);
    if (!p) {
      const detailBase = DETAIL_ORIGINS[sourceId] || DETAIL_ORIGIN;
      const url = dv(detailBase + '/data/' + encodeURIComponent(sourceId) + '/d' + String(no).padStart(3, '0') + '.json');
      p = fetch(url, { cache: 'force-cache', credentials: 'omit' })
        .then((r) => (r.ok ? r.json() : { i: [] }))
        .then((doc) => {
          const m = new Map();
          (doc.i || []).forEach((row) => { if (Array.isArray(row) && row.length > 1) m.set(String(row[0]), row); });
          return m;
        })
        .catch(() => new Map());
      bucketCache.set(key, p);
    }
    return p;
  }

  async function detail(sourceId, id) {
    if (isVipSource(sourceId)) return vipDetail(sourceId, id);
    const cached = itemCache.get(sourceId + ':' + id);
    if (cached && cached.groups && cached.groups.length) return cached;
    const source = SOURCE_MAP[sourceId];
    if (!source) throw new Error('未知线路');
    const map = await bucketMap(sourceId, id);
    const row = map.get(String(id));
    if (!row) throw new Error('本线路没有收录这部片');
    const item = fromJson(source, {
      vod_id: row[0],
      vod_name: row[1],
      vod_pic: row[2],
      vod_year: row[3],
      type_name: row[4],
      vod_remarks: row[5],
      vod_play_from: row[6],
      vod_play_url: row[7],
    });
    if (!item) throw new Error('本线路没有收录这部片');
    return item;
  }

  /* ---------------- VIP 独立静态数据层 ----------------
     只读 xiaoyao-vip 项目的 /vip/*、/vip2/*，不进入 itemCache、公共目录、公共搜索、匹配索引、
     分片池或 Service Worker 缓存白名单。所有请求都等登录门禁通过后才会发生。 */
  const VIP = MJ.VIP || {};
  const VIP_ORIGIN = VIP.origin || 'https://xiaoyao-vip.pages.dev';
  const VIP_LINES = Array.isArray(VIP.lines) && VIP.lines.length ? VIP.lines : [VIP.source || { id: 'vip', name: '维密' }];
  const VIP_LINE_MAP = new Map(VIP_LINES.filter((x) => x && x.id).map((x) => [String(x.id), x]));
  function isVipSource(sourceId) { return VIP_LINE_MAP.has(String(sourceId || '')); }
  function vipLine(lineId) {
    const line = VIP_LINE_MAP.get(String(lineId || 'vip'));
    if (!line) throw new Error('未知 VIP 线路');
    return line;
  }
  function vipBase(lineId) { return '/' + encodeURIComponent(vipLine(lineId).dataKey || lineId); }
  function vipSourceName(lineId) { const s = SOURCE_MAP[lineId]; return (s && s.name) || '维密'; }
  const VIP_SEARCH_LIMIT = 120;
  const VIP_MAX_CHUNKS = 120;
  const VIP_GLOBAL_MAX_CHUNKS = 12;
  const VIP_GLOBAL_LIMIT = 240;
  const VIP_MATCH_MAX_CHUNKS = 8;
  const VIP_MATCH_ORIGIN = 'https://xiaoyao-vip-match.pages.dev';
  const VIP_MATCH_BUCKETS = 256;
  const vipMatchCache = new Map();
  const vipItemCache = new Map();
  const vipJsonCache = new Map();
  const vipBucketPromises = new Map();
  const vipMetaPromises = new Map();
  const VIP_FETCH_CONCURRENCY = 96;
  let vipFetchActive = 0;
  const vipFetchQueue = [];
  function vipAcquireSlot() {
    if (vipFetchActive < VIP_FETCH_CONCURRENCY) {
      vipFetchActive++;
      return Promise.resolve();
    }
    return new Promise((resolve) => vipFetchQueue.push(resolve));
  }
  function vipReleaseSlot() {
    const next = vipFetchQueue.shift();
    if (next) next();
    else vipFetchActive = Math.max(0, vipFetchActive - 1);
  }

  function vipLineOrigin(lineId) {
    if (!lineId) return VIP_ORIGIN;
    const line = VIP_LINE_MAP.get(String(lineId));
    return (line && line.origin) || VIP_ORIGIN;
  }

  function vipFetchJson(path, timeout, lineId) {
    const url = dv(vipLineOrigin(lineId) + path);
    if (vipJsonCache.has(url)) return vipJsonCache.get(url);
    const p = (async () => {
      let lastErr;
      for (let a = 0; a < 2; a++) {
        await vipAcquireSlot();
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeout || 25000);
        let data = null, attemptErr = null;
        try {
          const r = await fetch(url, {
            credentials: 'omit',
            cache: 'force-cache',
            headers: { accept: 'application/json' },
            signal: ctrl.signal,
          });
          if (!r.ok) throw new Error('VIP data HTTP ' + r.status);
          data = await r.json();
        } catch (e) {
          attemptErr = e;
        } finally {
          clearTimeout(timer);
          vipReleaseSlot();
        }
        if (!attemptErr) return data;
        lastErr = attemptErr;
        if (a === 0) await new Promise((res) => setTimeout(res, 350));
      }
      throw lastErr;
    })();
    vipJsonCache.set(url, p);
    p.catch(() => { if (vipJsonCache.get(url) === p) vipJsonCache.delete(url); });
    return p;
  }

  function vipMeta(lineId) {
    const id = String(lineId || 'vip');
    const line = vipLine(id);
    let p = vipMetaPromises.get(id);
    if (!p) {
      p = vipFetchJson(vipBase(id) + '/meta.json', 25000, id).catch((e) => {
        if (vipMetaPromises.get(id) === p) vipMetaPromises.delete(id);
        throw e;
      });
      vipMetaPromises.set(id, p);
    }
    return p;
  }

  function vipListRow(row, lineId) {
    if (!Array.isArray(row) || row.length < 2) return null;
    const id = normId(row[0]);
    if (!id || !row[1]) return null;
    const sid = String(lineId || 'vip');
    const item = {
      key: sid + ':' + id,
      source: sid,
      sourceName: vipSourceName(sid),
      id,
      name: String(row[1]).trim(),
      sub: '',
      pic: row[2] || '',
      typeId: Number(row[8]) || 0,
      typeName: row[6] || '',
      cat: '',
      year: row[3] ? String(row[3]) : '',
      area: row[4] || '',
      lang: '',
      remarks: row[5] || '',
      actor: '',
      director: '',
      desc: '',
      score: row[7] && Number(row[7]) > 0 ? Number(row[7]).toFixed(1) : '',
      hits: 0,
      updatedAt: row[9] || '',
      groups: [],
    };
    vipItemCache.set(item.key, item);
    return item;
  }

  function vipSearchItem(rec, lineId) {
    if (!Array.isArray(rec) || rec.length < 2) return null;
    const id = normId(rec[0]);
    if (!id || !rec[1]) return null;
    const sid = String(lineId || 'vip');
    const item = {
      key: sid + ':' + id,
      source: sid,
      sourceName: vipSourceName(sid),
      id,
      name: String(rec[1]).trim(),
      sub: '',
      pic: rec[2] || '',
      typeId: Number(rec[6]) || 0,
      typeName: rec[4] || '',
      cat: '',
      year: rec[3] ? String(rec[3]) : '',
      area: '',
      lang: '',
      remarks: rec[5] || '',
      actor: '',
      director: '',
      desc: '',
      score: '',
      hits: 0,
      updatedAt: rec[7] || '',
      groups: [],
    };
    vipItemCache.set(item.key, item);
    return item;
  }

  async function vipList(lineId, tid, page) {
    const sid = String(lineId || 'vip');
    const base = vipBase(sid);
    const cat = tid && tid !== 'all' ? String(tid) : 'all';
    const no = String(Math.max(1, Number(page) || 1)).padStart(3, '0');
    const doc = await vipFetchJson(base + '/list/' + encodeURIComponent(cat) + '/p' + no + '.json', 25000, sid);
    return {
      page: Number(doc.page) || 1,
      pages: Number(doc.pages) || 1,
      total: Number(doc.total) || 0,
      items: (doc.items || []).map((r) => vipListRow(r, sid)).filter(Boolean),
    };
  }

  function vipBucketMap(lineId, no) {
    const sid = String(lineId || 'vip');
    const base = vipBase(sid);
    const cacheKey = sid + ':' + no;
    let p = vipBucketPromises.get(cacheKey);
    if (!p) {
      p = vipFetchJson(base + '/detail/d' + String(no).padStart(3, '0') + '.json', 25000, sid)
        .then((doc) => {
          const m = new Map();
          (doc.i || []).forEach((row) => { if (Array.isArray(row) && row.length > 1) m.set(String(row[0]), row); });
          return m;
        })
        .catch((e) => { vipBucketPromises.delete(cacheKey); throw e; });
      vipBucketPromises.set(cacheKey, p);
    }
    return p;
  }

  async function vipDetail(lineId, id) {
    const sid = String(lineId || 'vip');
    const key = sid + ':' + id;
    const cached = vipItemCache.get(key);
    if (cached && cached.groups && cached.groups.length) return cached;
    const map = await vipBucketMap(sid, bucketNo(id));
    const row = map.get(String(id));
    if (!row) throw new Error('VIP 线路没有收录这部片');
    const item = {
      ...(cached || {}),
      key,
      source: sid,
      sourceName: vipSourceName(sid),
      id: normId(row[0]) || id,
      name: String(row[1] || (cached && cached.name) || '').trim(),
      pic: row[2] || (cached && cached.pic) || '',
      year: row[3] ? String(row[3]) : ((cached && cached.year) || ''),
      typeName: row[4] || (cached && cached.typeName) || '',
      remarks: row[5] || (cached && cached.remarks) || '',
      typeId: Number(row[8]) || (cached && cached.typeId) || 0,
      cat: '',
      sub: '',
      area: (cached && cached.area) || '',
      lang: '',
      actor: '',
      director: '',
      desc: '',
      score: (cached && cached.score) || '',
      hits: 0,
      updatedAt: (cached && cached.updatedAt) || '',
      groups: parseGroups(row[6], row[7]),
    };
    if (!item.id || !item.name) throw new Error('VIP 线路没有收录这部片');
    vipItemCache.set(key, item);
    return item;
  }

  function vipGramBucket(gram) {
    let h = 2166136261;
    for (const ch of gram) {
      h ^= ch.codePointAt(0);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h % 64;
  }

  function vipSpread(arr, n) {
    if (arr.length <= n) return arr;
    const out = [];
    for (let i = 0; i < n; i++) out.push(arr[Math.floor(i * (arr.length - 1) / Math.max(1, n - 1))]);
    return [...new Set(out)];
  }

  async function vipSearch(lineId, q, onProgress, maxChunks, maxWorkers) {
    const sid = String(lineId || 'vip');
    const base = vipBase(sid);
    const query = String(q || '').trim();
    const empty = { ok: true, q: query, total: 0, items: [], partial: false, failed: 0 };
    if (!query) return empty;
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return empty;
    const meta = await vipFetchJson(base + '/search/meta.json', 25000, sid);
    const chunkSize = Number(meta && meta.chunkSize) || 100;
    const bucketCache = new Map();
    async function getBucket(b) {
      const key = 'g' + String(b).padStart(2, '0');
      if (bucketCache.has(key)) return bucketCache.get(key);
      const data = await vipFetchJson(base + '/search/' + key + '.json', 25000, sid);
      bucketCache.set(key, data);
      return data;
    }
    const termSets = [];
    for (const term of terms) {
      const chars = Array.from(term);
      const grams = chars.length === 1 ? [term] : chars.slice(0, -1).map((c, i) => c + chars[i + 1]);
      const buckets = await Promise.all(grams.map((g) => getBucket(vipGramBucket(g))));
      const sets = [];
      for (let i = 0; i < grams.length; i++) {
        const list = buckets[i][grams[i]];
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
    const candidateSet = new Set(candidates);
    const chunkMap = new Map();
    for (const idx of candidates) {
      const c = Math.floor(idx / chunkSize);
      if (!chunkMap.has(c)) chunkMap.set(c, []);
    }
    let chunkNos = [...chunkMap.keys()].sort((a, b) => a - b);
    const chunkCap = Math.max(1, Math.min(VIP_MAX_CHUNKS, Number(maxChunks) || VIP_MAX_CHUNKS));
    const partial = chunkNos.length > chunkCap;
    if (partial) chunkNos = vipSpread(chunkNos, chunkCap).sort((a, b) => a - b);
    const hits = [];
    let done = 0, failed = 0, lastReport = 0;
    const qKey = terms.join('');
    const scanDoc = (doc, chunkNo) => {
      const base = chunkNo * chunkSize;
      const items = Array.isArray(doc.items) ? doc.items : [];
      for (let i = 0; i < items.length; i++) {
        if (!candidateSet.has(base + i)) continue;
        const rec = items[i];
        if (!Array.isArray(rec) || rec.length < 5) continue;
        const id = rec[0];
        const name = String(rec[1] || '');
        const pic = rec[2] || '';
        const year = String(rec[3] || '');
        const typeName = String(rec[4] || '');
        const remarks = rec[5] || '';
        const hay = (name + ' ' + year + ' ' + typeName).toLowerCase().replace(/\s+/g, '');
        if (!terms.every((t) => hay.includes(t))) continue;
        const nl = name.toLowerCase().replace(/\s+/g, '');
        let score = 3;
        if (nl === qKey) score = 0;
        else if (nl.startsWith(qKey)) score = 1;
        else if (nl.includes(qKey)) score = 2;
        else if (year && qKey.includes(year)) score = 2;
        hits.push({ rec: [id, name, pic, year, typeName, remarks, rec[6], rec[7]], score });
      }
    };
    const queue = chunkNos.slice();
    const totalChunks = queue.length;
    const worker = async () => {
      while (queue.length) {
        const n = queue.shift();
        try {
          const doc = await vipFetchJson(base + '/search/c' + String(n).padStart(3, '0') + '.json', 25000, sid);
          scanDoc(doc, n);
        } catch (e) {
          failed++;
        }
        done++;
        if (onProgress) {
          const now = Date.now();
          if (now - lastReport > 250) {
            lastReport = now;
            onProgress({ total: hits.length, done, chunks: totalChunks, failed });
          }
        }
      }
    };
    const workerCount = Math.max(1, Math.min(Number(maxWorkers) || 6, queue.length));
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    hits.sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score;
      const ya = parseInt(a.rec[3], 10) || 0, yb = parseInt(b.rec[3], 10) || 0;
      if (ya !== yb) return yb - ya;
      return String(a.rec[1]).localeCompare(String(b.rec[1]), 'zh-Hans-CN');
    });
    const items = hits.slice(0, VIP_SEARCH_LIMIT).map((h) => vipSearchItem(h.rec, sid)).filter(Boolean);
    return { ok: true, q: query, total: hits.length, items, partial, failed, truncated: hits.length > VIP_SEARCH_LIMIT };
  }

  // VIP 搜索结果合并用：NFKC 归一、去空白/符号/emoji，只按片名归并（年份字段各线路经常缺失或不一致）
  function vipMergeTitleKey(title) {
    return String(title || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  }

  async function vipSearchAll(q, onProgress) {
    const query = String(q || '').trim();
    const empty = { ok: true, q: query, total: 0, items: [], partial: false, failed: 0, lines: VIP_LINES.length };
    if (!query) return empty;
    const progMap = new Map();
    let lastReport = 0;
    const report = () => {
      if (!onProgress) return;
      const now = Date.now();
      if (now - lastReport < 200) return;
      lastReport = now;
      let done = 0, chunks = 0, total = 0;
      progMap.forEach((p) => { done += Number(p.done) || 0; chunks += Number(p.chunks) || 0; total += Number(p.total) || 0; });
      onProgress({ done, chunks, total });
    };
    // 全部 VIP 线路并行搜索，由共享请求池限制总并发；单条线路超时只算该线路失败
    const settled = [];
    let finished = false;
    const BATCH = Math.max(1, VIP_LINES.length);
    const deadline = Date.now() + 45000;
    for (let i = 0; i < VIP_LINES.length; i += BATCH) {
      const remain = deadline - Date.now();
      if (remain <= 0) break;
      const batchTimeout = Math.min(30000, Math.max(5000, remain));
      const batch = VIP_LINES.slice(i, i + BATCH);
      const part = await Promise.all(batch.map(async (line) => {
        const lid = String(line.id);
        try {
          const searchP = vipSearch(lid, query, (p) => { if (finished) return; progMap.set(lid, p); report(); }, VIP_GLOBAL_MAX_CHUNKS, 3);
          const r = await Promise.race([
            searchP,
            new Promise((resolve) => setTimeout(() => resolve(null), batchTimeout)),
          ]);
          return { lid, r };
        } catch (_) {
          return { lid, r: null };
        }
      }));
      settled.push(...part);
      report();
    }
    finished = true;
    const merged = new Map();
    let total = 0, failed = VIP_LINES.length - settled.length, partial = false;
    settled.forEach(({ lid, r }) => {
      if (!r) { failed += 1; return; }
      total += Number(r.total) || 0;
      partial = partial || !!r.partial;
      (r.items || []).forEach((it) => {
        const mk = vipMergeTitleKey(it.name);
        const key = mk || ('id:' + lid + ':' + String(it.id || ''));
        const ref = {
          lineId: String(lid),
          id: String(it.id || ''),
          name: it.name || '',
          year: String(it.year || ''),
          pic: it.pic || '',
        };
        const cur = merged.get(key);
        if (!cur) {
          merged.set(key, { ...it, lineIds: [String(lid)], lineSources: [ref] });
          return;
        }
        if (!cur.lineSources.some((x) => x.lineId === ref.lineId && x.id === ref.id)) cur.lineSources.push(ref);
        if (cur.lineIds.indexOf(String(lid)) < 0) cur.lineIds.push(String(lid));
        // 用同片其它线路补齐首条缺失的年份/海报/类型，避免合并后展示残缺
        if (!cur.pic && it.pic) cur.pic = it.pic;
        if (!cur.year && it.year) cur.year = String(it.year);
        if (!cur.typeName && it.typeName) cur.typeName = it.typeName;
        if (!cur.remarks && it.remarks) cur.remarks = it.remarks;
        if (!cur.updatedAt && it.updatedAt) cur.updatedAt = it.updatedAt;
      });
    });
    if (onProgress) {
      let done = 0, chunks = 0;
      progMap.forEach((p) => { done += Number(p.done) || 0; chunks += Number(p.chunks) || 0; });
      onProgress({ done, chunks, total });
    }
    const allItems = [...merged.values()];
    // 搜索合并出来的片源信息写回条目缓存，详情页点开后可直接按合并片源加载，不再只靠标题索引/年份匹配
    allItems.forEach((it) => {
      if (it.lineIds && it.lineIds.length > 1) it.lines = it.lineIds.length;
      else delete it.lines;
      const cached = vipItemCache.get(it.key);
      if (cached) {
        cached.lineIds = it.lineIds;
        cached.lineSources = it.lineSources;
        if (it.lines) cached.lines = it.lines;
        else delete cached.lines;
      }
    });
    const truncated = allItems.length > VIP_GLOBAL_LIMIT;
    const items = truncated ? allItems.slice(0, VIP_GLOBAL_LIMIT) : allItems;
    return { ok: true, q: query, total, items, partial, failed, lines: VIP_LINES.length, truncated, merged: allItems.length };
  }

  /* 在指定 VIP 线路里按片名精确匹配（详情匹配其它 VIP 线路用，不碰普通线路） */
  async function vipFind(lineId, item) {
    const titleK = titleKey(item && item.name);
    if (!titleK) return null;
    const raw = String(item.name || '').toLowerCase().replace(/\s+/g, '');
    const codes = (raw.match(/[a-z0-9]{3,}(?:-[a-z0-9]+)?/g) || [])
      .filter((c) => !/^\d{4}$/.test(c))
      .sort((a, b) => b.length - a.length);
    const queries = [];
    const pushQ = (q) => {
      q = String(q || '').slice(0, 24).trim();
      if (q && !queries.includes(q)) queries.push(q);
    };
    if (codes[0] && codes[0].length >= 4) {
      pushQ(codes[0]);
      if (raw) pushQ(raw.slice(0, 10));
    } else if (raw) {
      pushQ(raw.slice(0, 10));
      if (raw.length > 10) pushQ(raw.slice(-10));
    }
    const y4 = (v) => { const m = String(v || '').match(/\d{4}/); return m ? m[0] : ''; };
    const myYear = y4(item.year);
    const yearOk = (v) => { const y = y4(v); return !myYear || !y || y === myYear; };
    let fallbackHit = null;
    for (const q of queries) {
      let res;
      try { res = await vipSearch(lineId, q, null, VIP_MATCH_MAX_CHUNKS); } catch (_) { continue; }
      const hits = (res && res.items || []).filter((it) => titleKey(it.name) === titleK);
      const exact = hits.find((it) => yearOk(it.year));
      if (exact) return exact;
      if (!fallbackHit && hits.length) fallbackHit = hits[0];
    }
    return fallbackHit;
  }

  function vipMatchBucketNo(key) {
    let h = 2166136261;
    for (const ch of String(key || '')) {
      h ^= ch.codePointAt(0);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h % VIP_MATCH_BUCKETS;
  }

  function vipMatchBucket(key) {
    const b = vipMatchBucketNo(key);
    const url = dv(VIP_MATCH_ORIGIN + '/vipmatch/b' + String(b).padStart(3, '0') + '.json');
    if (vipMatchCache.has(url)) return vipMatchCache.get(url);
    const p = (async () => {
      let lastErr;
      for (let a = 0; a < 2; a++) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 15000);
        try {
          const r = await fetch(url, {
            credentials: 'omit',
            cache: 'force-cache',
            headers: { accept: 'application/json' },
            signal: ctrl.signal,
          });
          clearTimeout(timer);
          if (!r.ok) throw new Error('VIP match HTTP ' + r.status);
          return await r.json();
        } catch (e) {
          clearTimeout(timer);
          lastErr = e;
          if (a === 0) await new Promise((res) => setTimeout(res, 350));
        }
      }
      throw lastErr;
    })();
    vipMatchCache.set(url, p);
    p.catch(() => { if (vipMatchCache.get(url) === p) vipMatchCache.delete(url); });
    return p;
  }

  /* 一次请求拿到同片名在其它 VIP 线路里的条目（VIP-only 轻量匹配索引，不扫全文搜索索引、不碰公共线路） */
  async function vipMatches(lineId, item) {
    const titleK = titleKey(item && item.name);
    if (!titleK) return [];
    const data = await vipMatchBucket(titleK);
    const rows = data && data.t && data.t[titleK];
    if (!Array.isArray(rows)) return [];
    const y4 = (v) => { const m = String(v || '').match(/\d{4}/); return m ? m[0] : ''; };
    const myYear = y4(item.year);
    const self = String(lineId || '');
    const byLine = new Map();
    rows.forEach((r) => {
      if (!Array.isArray(r) || r.length < 2) return;
      const meta = VIP_LINES[Number(r[0])];
      if (!meta) return;
      const lid = String(meta.id);
      if (lid === self) return;
      const year = y4(r[2]);
      if (myYear && year && year !== myYear) return;
      if (r[1] == null) return;
      const cur = byLine.get(lid);
      if (!cur) {
        byLine.set(lid, { lineId: lid, id: String(r[1]), year: String(r[2] || '') });
      } else if (myYear && year === myYear && y4(cur.year) !== myYear) {
        byLine.set(lid, { lineId: lid, id: String(r[1]), year: String(r[2] || '') });
      }
    });
    return [...byLine.values()];
  }

  function vipClearCache() {
    vipItemCache.clear();
    vipJsonCache.clear();
    vipBucketPromises.clear();
    vipMetaPromises.clear();
  }

  /* 「匹配其它线路」多源索引（data/match/mXXX.json，构建期由 detail 桶生成）：
     titleKey -> { 源id: [{id, year}] }，点按钮时才取 1 个哈希桶。 */
  const MATCH_BUCKETS = 128;
  const matchCache = new Map();
  async function matchIndex(title) {
    const k = titleKey(title);
    if (!k) return {};
    let h = 2166136261;
    for (const ch of k) {
      h ^= ch.codePointAt(0);
      h = Math.imul(h, 16777619) >>> 0;
    }
    const no = h % MATCH_BUCKETS;
    const key = 'm' + no;
    let p = matchCache.get(key);
    if (!p) {
      p = localJson(dv('/data/match/m' + String(no).padStart(3, '0') + '.json'), 15000, 1).catch(() => null);
      matchCache.set(key, p);
    }
    const doc = await p;
    if (!doc || !doc.m) return {};
    const rows = doc.m[k] || [];
    const srcs = doc.s || [];
    const out = {};
    rows.forEach((r) => {
      const sid = srcs[r[0]];
      if (!sid) return;
      (out[sid] = out[sid] || []).push({ id: r[1], year: String(r[2] || '') });
    });
    return out;
  }

  /* 目录搜索没有存海报：按 id 取静态桶里的海报地址，不再请求上游 */
  async function localPosters(items) {
    const out = {};
    await Promise.allSettled((items || []).map(async (it) => {
      if (!it || !it.source || !it.id) return;
      const cached = itemCache.get(it.source + ':' + it.id);
      if (cached && cached.pic) return;
      const map = await bucketMap(it.source, it.id);
      const row = map.get(String(it.id));
      if (row && row[2]) out[it.source + ':' + it.id] = row[2];
    }));
    return out;
  }

  function setStatus(id, s) {
    status[id] = { ...(status[id] || {}), ...s };
  }

  window.MJ.Api = {
    imgUrl, imgProxy, titleKey, detail,
    localHome, localTopcat, localCounts, localCatalogSearch, localPosters, matchIndex,
    list,
    vipMeta, vipList, vipDetail, vipSearch, vipSearchAll, vipFind, vipMatches, vipClearCache,
    getCached: (source, id) => isVipSource(source) ? (vipItemCache.get(source + ':' + id) || null) : (itemCache.get(source + ':' + id) || null),
    allCached: () => [...itemCache.values()],
    status,
  };
})();

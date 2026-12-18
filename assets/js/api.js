/* =========================================================
   幕间 MUJIAN — API adapters (JSON + XML / maccms)
   ========================================================= */
(function () {
  'use strict';

  const { SOURCES, SOURCE_MAP, CATEGORIES, BLOCK_WORDS, BLOCK_IDS, classifyType, KEYS } = MJ;
  /* 静态数据版本：data/ 下的 JSON 有变化时随发版一起 bump，绕开边缘/浏览器旧缓存 */
  const DATA_V = '20261219c';
  const dv = (url) => url + (url.indexOf('?') < 0 ? '?' : '&') + 'v=' + DATA_V;
  const mem = new Map();
  const inflight = new Map();
  const itemCache = new Map();
  const status = {};
  SOURCES.forEach((s) => { status[s.id] = { state: 'idle', ms: 0, at: 0, count: 0 }; });

  // 封面一律直连，不再走本站代理；直连失败由 imgFail 占位。
  function imgUrl(pic) {
    if (!pic) return '';
    let u = String(pic).trim();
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

  function normText(s) {
    return String(s || '')
      .replace(/[《》【】\[\]（）()·•.,，。:：!！?？'"“”‘’\-_/\\|#]/g, '')
      .replace(/\s+/g, '')
      .toLowerCase();
  }

  /* 搜索相关性：片名 / 副名 / 主演 / 导演 任一文本命中关键词（多段空格分词 AND）。
     上游 wd 为松模糊匹配，会混入联想片与默认片库，前端据此剔除噪声。 */
  function matchKeyword(item, wd) {
    const q = String(wd || '').trim();
    if (!q) return true;
    const parts = q.split(/\s+/).filter(Boolean).map(normText);
    if (!parts.length) return true;
    const hay = [item.name, item.sub, item.actor, item.director].map(normText).join(' ');
    return parts.every((p) => hay.includes(p));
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
    const ids = BLOCK_IDS[sourceId] || [];
    if (ids.includes(Number(typeId))) return true;
    return BLOCK_WORDS.test(String(typeName || '') + ' ' + String(name || ''));
  }

  function yearNum(y) {
    const m = String(y || '').match(/\d{4}/);
    return m ? Number(m[0]) : 0;
  }
  function timeTs(t) {
    const n = Date.parse(String(t || '').replace(/-/g, '/'));
    return isNaN(n) ? 0 : n;
  }

  /* 片库默认新旧排序：上映年份新的在前，同年份按更新时间新的在前，最后按 id 兜底。
     不依赖上游返回顺序，避免老片刚被更新/抓取就插到新片前面。 */
  function sortNewest(items) {
    return (items || []).slice().sort((a, b) => {
      const y = yearNum(b.year) - yearNum(a.year);
      if (y !== 0) return y;
      const t = timeTs(b.updatedAt) - timeTs(a.updatedAt);
      if (t !== 0) return t;
      if (typeof a.id === 'number' && typeof b.id === 'number') return b.id - a.id;
      /* 超长 id 以字符串保存，按数值字符串比较长度再比较字典序 */
      const sa = String(b.id || ''), sb = String(a.id || '');
      if (sa.length !== sb.length) return sa.length - sb.length;
      return sa < sb ? -1 : sa > sb ? 1 : 0;
    });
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

  function textOf(node, tag) {
    const el = node.getElementsByTagName(tag)[0];
    return el ? (el.textContent || '').trim() : '';
  }

  function fromXml(source, node) {
    const dds = [...node.getElementsByTagName('dd')];
    const flags = [], urls = [];
    dds.forEach((dd) => {
      const val = (dd.textContent || '').trim();
      if (!val) return;
      flags.push(dd.getAttribute('flag') || 'line');
      urls.push(val);
    });
    return baseItem(source, {
      id: textOf(node, 'id'),
      name: textOf(node, 'name'),
      sub: textOf(node, 'subname'),
      pic: textOf(node, 'pic'),
      typeId: textOf(node, 'tid'),
      typeName: textOf(node, 'type'),
      year: textOf(node, 'year'),
      area: textOf(node, 'area'),
      lang: textOf(node, 'lang'),
      remarks: textOf(node, 'note'),
      actor: textOf(node, 'actor'),
      director: textOf(node, 'director'),
      desc: textOf(node, 'des'),
      score: textOf(node, 'score'),
      hits: textOf(node, 'hits'),
      updatedAt: textOf(node, 'last'),
      playFrom: flags.join('$$$'),
      playUrl: urls.join('$$$'),
    });
  }

  function parse(source, text) {
    if (source.format === 'json') {
      let data;
      try { data = JSON.parse(text); } catch (_) { throw new Error('数据格式异常'); }
      const list = Array.isArray(data.list) ? data.list : (data.list ? [data.list] : []);
      const items = list.map((v) => fromJson(source, v)).filter(Boolean);
      return { items, page: +data.page || 1, pagecount: +data.pagecount || 1, total: +data.total || items.length };
    }
    const doc = new DOMParser().parseFromString(text, 'text/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('XML 解析失败');
    const listEl = doc.getElementsByTagName('list')[0];
    const items = [...doc.getElementsByTagName('video')].map((n) => fromXml(source, n)).filter(Boolean);
    return {
      items,
      page: Number(listEl && listEl.getAttribute('page')) || 1,
      pagecount: Number(listEl && listEl.getAttribute('pagecount')) || 1,
      total: Number(listEl && listEl.getAttribute('recordcount')) || items.length,
    };
  }

  function buildUrl(source, params) {
    const sep = source.api.includes('?') ? '&' : '?';
    const q = Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v))
      .join('&');
    return source.api + sep + q;
  }

  function checksum(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function cacheGet(key) {
    const m = mem.get(key);
    if (m && Date.now() - m.t < m.ttl) return m.v;
    if (m) mem.delete(key);
    try {
      const raw = sessionStorage.getItem(KEYS.cache + key);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (data && data.t && Date.now() - data.t < (data.ttl || 300000)) {
        mem.set(key, { t: data.t, ttl: data.ttl || 300000, v: data.v });
        return data.v;
      }
      sessionStorage.removeItem(KEYS.cache + key);
    } catch (_) {}
    return null;
  }

  function cacheSet(key, value, ttl) {
    mem.set(key, { t: Date.now(), ttl, v: value });
    try {
      const payload = JSON.stringify({ t: Date.now(), ttl, v: value });
      if (payload.length < 900000) sessionStorage.setItem(KEYS.cache + key, payload);
    } catch (_) {}
  }

  /* ---------------- 静态数据层 ----------------
     优先读仓库 data/ 下的本地构建产物（同源、走 CDN 缓存），
     缺失或解析失败时由调用方回退到上游实时接口。 */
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

  async function getText(url, timeout) {
    const key = checksum(url);
    const cached = cacheGet(key);
    if (cached) return cached;
    if (inflight.has(key)) return inflight.get(key);

    const p = (async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeout);
      try {
        const doFetch = async () => {
          const r = await fetch(url, {
            signal: ctrl.signal,
            credentials: 'same-origin',
            headers: { accept: '*/*' },
          });
          if (r.status === 502 || r.status === 503 || r.status === 504) {
            const err = new Error('HTTP ' + r.status);
            err.retryable = true;
            throw err;
          }
          return r;
        };
        let res;
        for (let attempt = 0; attempt < 4; attempt++) {
          try {
            res = await doFetch();
            break;
          } catch (e) {
            const retryable = e.retryable === true || e.name === 'TypeError';
            if (e.name === 'AbortError' || !retryable || attempt === 3) throw e;
            await new Promise((r) => setTimeout(r, 380));
          }
        }
        if (res.status === 401) {
          location.replace('/?access=1');
          throw new Error('登录已过期');
        }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const text = await res.text();
        if (!text || text.length < 20) throw new Error('接口返回为空');
        const ttl = 5 * 60e3;
        cacheSet(key, text, ttl);
        return text;
      } finally {
        clearTimeout(timer);
        inflight.delete(key);
      }
    })();
    inflight.set(key, p);
    return p;
  }

  /* ── 上游资源站适配器（已废弃，仅保留代码便于回滚）──
     静态化后主站运行时不再调用 request/feed/byType/byTypes/classTree/search/searchAll；
     直播链路已整体移除，getText 仅服务于下面的废弃适配器。 */
  async function request(sourceId, params, opts) {
    const source = SOURCE_MAP[sourceId];
    if (!source) throw new Error('未知线路');
    const options = opts || {};
    const url = buildUrl(source, params);
    const started = Date.now();
    try {
      const text = await getText(url, options.timeout || source.timeout || 13000);
      const data = parse(source, text);
      status[sourceId] = {
        state: 'ok', ms: Date.now() - started, at: Date.now(),
        count: data.items.length, slow: Date.now() - started > 5000,
      };
      return { ...data, source: sourceId };
    } catch (e) {
      status[sourceId] = {
        state: 'error', ms: Date.now() - started, at: Date.now(),
        count: 0, error: e.name === 'AbortError' ? 'timeout' : String(e.message || e),
      };
      throw e;
    }
  }

  function feed(sourceId, page) {
    return request(sourceId, { ac: 'videolist', pg: page || 1 });
  }

  async function byType(sourceId, tid, page, opts) {
    const o = opts || {};
    const p = { ac: 'videolist', pg: page || 1 };
    if (tid) p.t = tid;
    if (o.year) p.year = o.year;
    if (o.area) p.area = o.area;
    if (o.order) p.order = o.order;
    const data = await request(sourceId, p);
    if (o.order !== 'hits') data.items = sortNewest(data.items);
    return data;
  }

  /* 多个分类合并（父分类没有内容时，按子分类并发拉取后合并） */
  function byTypes(sourceId, tids, page, opts) {
    const list = (tids || []).filter(Boolean);
    if (list.length <= 1) return byType(sourceId, list[0], page, opts);
    return Promise.allSettled(list.map((tid) => byType(sourceId, tid, page, opts))).then((rs) => {
      const ok = rs.filter((r) => r.status === 'fulfilled').map((r) => r.value);
      if (!ok.length) throw new Error('子分类全部请求失败');
      const seen = new Set();
      const items = [];
      ok.forEach((r) => (r.items || []).forEach((it) => {
        if (!seen.has(it.key)) { seen.add(it.key); items.push(it); }
      }));
      const merged = (opts && opts.order) === 'hits' ? items : sortNewest(items);
      return {
        items: merged,
        page: page || 1,
        pagecount: Math.max.apply(null, ok.map((r) => r.pagecount || 1)),
        total: ok.reduce((s, r) => s + (r.total || 0), 0),
        source: sourceId,
      };
    });
  }

  /* 上游分类树：一次请求缓存 30 分钟，用于二级分类 */
  function classTree(sourceId) {
    const source = SOURCE_MAP[sourceId];
    if (!source) return Promise.resolve([]);
    const key = 'cls:' + sourceId;
    const hit = cacheGet(key);
    if (hit) return Promise.resolve(hit);
    return getText(buildUrl(source, { ac: 'list' }), 15000).then((text) => {
      let out = [];
      if (source.format === 'json') {
        const d = JSON.parse(text);
        const arr = Array.isArray(d.class) ? d.class : [];
        out = arr.map((x) => ({ id: +x.type_id, pid: +x.type_pid || 0, name: String(x.type_name || '') }));
      } else {
        const doc = new DOMParser().parseFromString(text, 'text/xml');
        out = [...doc.getElementsByTagName('ty')].map((n) => ({
          id: +n.getAttribute('id'),
          pid: +n.getAttribute('pid') || 0,
          name: (n.textContent || '').trim(),
        }));
      }
      out = out.filter((x) => x.id && x.name);
      cacheSet(key, out, 30 * 60e3);
      return out;
    }).catch(() => []);
  }

  /* 后台本地片库目录搜索：由 Worker 读目录索引并返回集数 / 线路数，前端不加载整库 */
  // ── 本地静态分页索引（片库）──
  // 独立 Pages 项目 xiaoyao-list；运行时只读静态分页文件，不调上游接口。
  const LIST_ORIGIN = 'https://xiaoyao-list.pages.dev';
  const listCache = new Map();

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
    const url = LIST_ORIGIN + '/list/' + encodeURIComponent(source.id) + '/' + encodeURIComponent(catKey) + '/p' + no + '.json';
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

  async function list(sourceId, catKey, _subKey, page, _opts) {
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

  /* 本会话已加载过的条目（来自本地静态数据或先前接口结果）命中关键词，可用于搜索先出结果 */
  function localSearch(wd, limit) {
    const q = String(wd || '').trim();
    if (!q) return [];
    const out = [];
    itemCache.forEach((it) => { if (it && matchKeyword(it, q)) out.push(it); });
    return sortNewest(out).slice(0, limit || 80);
  }

  async function search(sourceId, wd, page) {
    const source = SOURCE_MAP[sourceId];
    if (!source) throw new Error('未知线路');
    // 部分上游不支持关键词（忽略 wd，返回默认片库），直接标记为无搜索能力
    if (source.search === false) {
      return { items: [], page: 1, pagecount: 1, total: 0, source: sourceId, unsupported: true };
    }
    const data = await request(sourceId, { ac: 'videolist', wd: wd, pg: page || 1 }, { timeout: source.timeout || 13000 });
    data.items = (data.items || []).filter((it) => matchKeyword(it, wd));
    return data;
  }

  /* 详情不再请求上游接口：构建期已把全库播放地址切成静态桶（每源 512 桶），
     打开一部片只取一个桶（约 300KB，边缘缓存 + 浏览器缓存）。 */
  const DETAIL_ORIGIN = 'https://xiaoyao-detail.pages.dev';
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
      const url = dv(DETAIL_ORIGIN + '/data/' + encodeURIComponent(sourceId) + '/d' + String(no).padStart(3, '0') + '.json');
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

  function searchAll(wd, onEach) {
    return Promise.allSettled(SOURCES.map((s) => search(s.id, wd, 1).then((r) => {
      if (onEach) onEach(s, r);
      return { source: s, data: r };
    }).catch((e) => {
      if (onEach) onEach(s, { error: e });
      throw e;
    })));
  }

  function mergeItems(items) {
    const map = new Map();
    (items || []).forEach((item) => {
      const key = titleKey(item.name) + '|' + (item.year || '');
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(item);
    });
    const priority = { lz: 5, ff: 4, hy: 3, ry: 3, bd: 2, hh: 2, jy: 2, bf: 2, kc: 2, yy: 1, sub: 1 };
    const out = [];
    map.forEach((group) => {
      group.sort((a, b) => (priority[b.source] || 0) - (priority[a.source] || 0));
      const primary = group[0];
      const variants = group.map((g) => ({ ...g }));
      out.push({ ...primary, variants, sourceCount: group.length });
    });
    return out;
  }

  function setStatus(id, s) {
    status[id] = { ...(status[id] || {}), ...s };
  }

  window.MJ.Api = {
    imgUrl, imgProxy, cleanText, titleKey, parseGroups,
    feed, byType, byTypes, classTree, search, detail, searchAll, mergeItems,
    localHome, localTopcat, localCounts, localSearch, localCatalogSearch, localPosters, matchIndex,
    list,
    sortNewest,
    getCached: (source, id) => itemCache.get(source + ':' + id) || null,
    allCached: () => [...itemCache.values()],
    status, setStatus,
  };
})();

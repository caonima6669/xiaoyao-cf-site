/* =========================================================
   逍遥 XIAOYAO — API adapters (JSON + XML / maccms)
   ========================================================= */
(function () {
  'use strict';

  const { SOURCES, SOURCE_MAP, BLOCK_WORDS, BLOCK_IDS, classifyType, KEYS } = MJ;
  const DATA = MJ.DATA_BASE || 'data/';
  const CDN = 'https://fastly.jsdelivr.net/gh/caonima6669/mujian-cinema@main/site/data/';
  function getJson(url, cache, timeout) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout || 8000) : null;
    return fetch(url, { cache: cache || 'default', signal: ctrl ? ctrl.signal : undefined })
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .finally(() => { if (timer) clearTimeout(timer); });
  }
  const PROXY = '/api/proxy?u=';
  const STATIC = /\.github\.io$/i.test(location.hostname) ||
    /(^|\.)(0tv|6tv)\.cc\.cd$/i.test(location.hostname) ||
    /(^|\.)tv8\.us\.ci$/i.test(location.hostname) ||
    /(^|\.)workers\.dev$/i.test(location.hostname) ||
    /(^|\.)pages\.dev$/i.test(location.hostname) ||
    location.protocol === 'file:' ||
    new URLSearchParams(location.search).has('static');
  const mem = new Map();
  const inflight = new Map();
  MJ.IS_STATIC = STATIC;
  const itemCache = new Map();
  const status = {};
  SOURCES.forEach((s) => { status[s.id] = { state: 'idle', ms: 0, at: 0, count: 0 }; });

  function proxyUrl(url) {
    if (STATIC) return url;
    return PROXY + encodeURIComponent(url);
  }

  const NEED_IMG_PROXY = /feifeiacc|yzzyimg|ffzy|yzzy|jinyingimg|huyajs|ry-pic|ryzypics|liangzipic|doubanio|bdzyimg|hhmage|xltupian/i;
  function proxiedImage(u, retry) {
    return '/img?u=' + encodeURIComponent(u) + (retry ? '&fb=1' : '');
  }
  function staticImage(pic) {
    if (!pic) return '';
    let u = String(pic).trim();
    if (u.startsWith('//')) u = 'https:' + u;
    if (u.startsWith('http://') || NEED_IMG_PROXY.test(u)) return proxiedImage(u, false);
    return u;
  }
  function imgUrl(pic) {
    if (!pic) return '';
    if (STATIC) return staticImage(pic);
    let u = String(pic).trim();
    if (u.startsWith('//')) u = 'https:' + u;
    if (u.startsWith('http://')) return proxyUrl(u);
    return u;
  }
  function imgProxy(pic) {
    if (!pic) return '';
    if (STATIC) {
      let u = String(pic).trim();
      if (u.startsWith('//')) u = 'https:' + u;
      return proxiedImage(u, true);
    }
    let u = String(pic).trim();
    if (u.startsWith('//')) u = 'https:' + u;
    return proxyUrl(u);
  }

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

  function blocked(sourceId, typeId, typeName) {
    const ids = BLOCK_IDS[sourceId] || [];
    if (ids.includes(Number(typeId))) return true;
    if (BLOCK_WORDS.test(String(typeName || ''))) return true;
    return false;
  }

  function baseItem(source, o) {
    const id = Number(o.id);
    if (!id || !o.name) return null;
    if (blocked(source.id, o.typeId, o.typeName)) return null;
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
      score: v.vod_douban_score || v.vod_score,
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

  async function getText(url, timeout) {
    const key = checksum(url);
    const cached = cacheGet(key);
    if (cached) return cached;
    if (inflight.has(key)) return inflight.get(key);

    const p = (async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeout);
      const started = Date.now();
      try {
        const doFetch = async () => {
          const r = await fetch(proxyUrl(url), {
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
        const ms = Date.now() - started;
        const srcId = url.indexOf('lzzyapi') > -1 ? 'lz' : url.indexOf('ffzyapi') > -1 ? 'ff' : url.indexOf('huyaapi') > -1 ? 'hy' : url.indexOf('rycjapi') > -1 ? 'ry' : url.indexOf('apibdzy') > -1 ? 'bd' : url.indexOf('hhzyapi') > -1 ? 'hh' : url.indexOf('subocj') > -1 ? 'sub' : 'yy';
        status[srcId] = {
          state: 'ok', ms,
          at: Date.now(),
          count: status[srcId] ? status[srcId].count : 0,
          slow: ms > 5000,
        };
      }
    })();
    inflight.set(key, p);
    return p;
  }


  const staticCatalogPromises = {};
  const staticSmallPromises = {};
  let booksPromise = null;
  function getBooks() {
    if (!booksPromise) {
      booksPromise = fetch(DATA + 'books.json', { cache: 'no-store' })
        .then((r) => { if (!r.ok) throw new Error('no books'); return r.json(); })
        .catch(() => ({ repos: {} }));
    }
    return booksPromise;
  }
  // Each source can live in its own data repo so no repo hits the Pages cap.
  function getJsonRetry(url, tries, cache) {
    return fetch(url, { cache: cache || 'no-store' })
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .catch((err) => {
        if (tries > 1) return new Promise((ok) => setTimeout(ok, 800)).then(() => getJsonRetry(url, tries - 1, cache));
        throw err;
      });
  }
  function baseFor(sourceId) {
    return getBooks().then((b) => {
      const base = (b && b.repos && b.repos[sourceId]) || DATA;
      return base.endsWith('/') ? base : base + '/';
    });
  }
  function getStaticSmall(name, sourceId) {
    const key = sourceId + ':' + name;
    if (!staticSmallPromises[key]) {
      staticSmallPromises[key] = baseFor(sourceId)
        .then((base) => getJsonRetry(base + name + '.json', 3, 'default'));
    }
    return staticSmallPromises[key];
  }
  const pagesIndexPromises = {};
  function getPagesIndex(sourceId) {
    if (!pagesIndexPromises[sourceId]) {
      pagesIndexPromises[sourceId] = baseFor(sourceId)
        .then((base) => getJsonRetry(base + 'pages/index.json', 3, 'no-store'));
    }
    return pagesIndexPromises[sourceId];
  }
  function getStaticCatalog(sourceId) {
    if (!staticCatalogPromises[sourceId]) {
      staticCatalogPromises[sourceId] = Promise.all([getPagesIndex(sourceId), baseFor(sourceId)])
        .then(([idx, base]) => {
          const meta = (idx.sources || {})[sourceId];
          if (!meta || !meta.pages || !meta.pages.length) throw new Error('片库尚未生成');
          // Pages are ordered; fetch a few at a time so mobile browsers are happy.
          const files = meta.pages.map((p) => {
            const pb = p.base ? (String(p.base).endsWith('/') ? String(p.base) : String(p.base) + '/') : '';
            return { url: pb ? pb + p.file : base + 'pages/' + p.file };
          });
          const out = [];
          let i = 0;
          const fetchPage = (url, tries) => fetch(url, { cache: 'default' })
            .then((r) => { if (!r.ok) throw new Error('页缺失'); return r.text(); })
            .then((text) => JSON.parse(text))
            .catch((err) => {
              if (tries > 1) return new Promise((ok) => setTimeout(ok, 900)).then(() => fetchPage(url, tries - 1));
              throw err;
            });
          const worker = () => {
            if (i >= files.length) return Promise.resolve();
            const entry = files[i++];
            return fetchPage(entry.url, 3)
              .then((page) => { (page.items || []).forEach((v) => out.push(v)); return worker(); })
              .catch(() => worker()); // a failed page must not break the whole library
          };
          return Promise.all(Array.from({ length: Math.min(3, files.length) }, worker)).then(() => out);
        })
        .catch(() => baseFor(sourceId).then((base) => getJsonRetry(base + 'catalog-' + sourceId + '.json', 3, 'default')
          .then((cat) => cat.items || [])));
    }
    return staticCatalogPromises[sourceId];
  }

  async function staticRequest(sourceId, params) {
    const source = SOURCE_MAP[sourceId];
    const pg = Math.max(1, Number(params.pg) || 1);
    // First screen: only the newest 300 titles. The full catalog is not
    // downloaded until the user actually opens a category or searches.
    if (!params.ids && !params.tids && !params.t && !params.wd && !params.cat && pg === 1) {
      try {
        const d = await getStaticSmall('latest-' + sourceId, sourceId);
        if (d) {
          const arr = Array.isArray(d) ? d : (d.items || []);
          return {
            items: arr.map((v) => fromJson(source, v)).filter(Boolean),
            page: 1,
            pagecount: 1,
            total: Number(d.total) || arr.length,
          };
        }
      } catch (_) {}
    }
    const topTids = params.tids ? String(params.tids).split(',').map((x) => x.trim()).filter(Boolean) : [];
    // Category first screens: load a small per-category file instead of the
    // whole 5–13 MB top-<source>.json. This is the main mobile speed win.
    if (!params.ids && !params.wd && pg <= 6 && (topTids.length || params.cat)) {
      if (params.cat && !params.year && !params.area &&
          (!params.sort || params.sort === 'new')) {
        try {
          const key = params.cat + (params.sub ? '-' + params.sub : '');
          const d = await getStaticSmall('topcat/' + sourceId + '/' + key, sourceId);
          if (d && Array.isArray(d.items) && d.items.length) {
            const list = d.items;
            const total = Number(d.total) || list.length;
            const offset = (pg - 1) * 20;
            const pages = Math.max(1, Math.ceil(total / 20));
            return {
              items: list.slice(offset, offset + 20).map((v) => fromJson(source, v)).filter(Boolean),
              page: pg,
              pagecount: pages,
              total,
            };
          }
        } catch (_) {}
      }
      if (topTids.length) {
      try {
        const d = await getStaticSmall('top-' + sourceId, sourceId);
        if (d) {
          const groups = d.items || {};
          const counts = d.counts || {};
          const merged = [];
          let total = 0;
          topTids.forEach((tid) => {
            total += Number(counts[tid] || 0);
            (groups[tid] || []).forEach((v) => merged.push(v));
          });
          let list = merged.filter((v) => matchYear(v, params.year) && matchArea(v, params.area));
          list = sortByYear(list, params.sort || 'new');
          const offset = (pg - 1) * 20;
          const filtered = !!(params.year || params.area);
          const shown = filtered ? list.length : total;
          return {
            items: list.slice(offset, offset + 20).map((v) => fromJson(source, v)).filter(Boolean),
            page: pg,
            pagecount: Math.max(1, Math.ceil(shown / 20)),
            total: shown,
          };
        }
      } catch (_) {}
      }
    }
    if (params.ids) {
      const ids = String(params.ids).split(',').map((x) => x.trim());
      // Detail lookups should never download the whole multi-hundred-MB catalog.
      // Check the small freshly-built files first.
      for (const name of ['latest-' + sourceId, 'latest18-' + sourceId]) {
        try {
          const d = await getStaticSmall(name, sourceId);
          const arr = Array.isArray(d) ? d : (d.items || []);
          const hit = arr.map((v) => fromJson(source, v)).filter(Boolean).find((v) => ids.includes(String(v.id)));
          if (hit) return { items: [hit], page: 1, pagecount: 1, total: 1 };
        } catch (_) {}
      }
      try {
        const cats = await home(sourceId);
        for (const cat of Object.keys(cats)) {
          const hit = (cats[cat] || []).find((v) => ids.includes(String(v.id)));
          if (hit) {
            if (!hit.groups || !hit.groups.length) throw new Error('summary only');
            return { items: [hit], page: 1, pagecount: 1, total: 1 };
          }
        }
      } catch (_) {}
    }
    let items = await getStaticCatalog(sourceId);
    if (params.ids) {
      const ids = String(params.ids).split(',').map((x) => x.trim());
      items = items.filter((v) => ids.includes(String(v.vod_id)));
    }
    const tids = params.tids ? String(params.tids).split(',').map((x) => x.trim()).filter(Boolean) : [];
    if (tids.length) {
      items = items.filter((v) => tids.includes(String(v.type_id)) || tids.includes(String(v.type_id_1)));
    } else if (params.t) {
      const t = String(params.t);
      items = items.filter((v) => String(v.type_id) === t || String(v.type_id_1) === t);
    }
    if (params.wd) {
      const wd = String(params.wd).trim().toLowerCase();
      items = items.filter((v) => [v.vod_name, v.vod_actor, v.vod_director]
        .join(' ').toLowerCase().includes(wd));
    }
    items = items.filter((v) => matchYear(v, params.year) && matchArea(v, params.area));
    items = sortByYear(items, params.sort || 'new');
    const per = 20;
    const page = Math.max(1, Number(params.pg) || 1);
    const total = items.length;
    const pageItems = items.slice((page - 1) * per, page * per);
    return {
      items: pageItems.map((v) => fromJson(source, v)).filter(Boolean),
      page,
      pagecount: Math.max(1, Math.ceil(total / per)),
      total,
    };
  }

  const PROXY_SOURCES = { hy: '/hy', ry: '/ry', bd: '/bd', hh: '/hh', sub: '/sub' };
  async function proxyApi(sourceId, params) {
    const q = new URLSearchParams();
    ['ac', 'pg', 't', 'ids', 'wd', 'pagesize'].forEach((k) => {
      if (params[k] !== undefined && params[k] !== null && params[k] !== '') q.set(k, params[k]);
    });
    return parse(SOURCE_MAP[sourceId], await getText(PROXY_SOURCES[sourceId] + '?' + q.toString(), 15000));
  }
  async function hyApi(params) {
    return proxyApi('hy', params);
  }

  async function request(sourceId, params, opts) {
    const source = SOURCE_MAP[sourceId];
    if (!source) throw new Error('未知线路');
    const options = opts || {};
    const started = Date.now();
    try {
      const data = STATIC
        ? (PROXY_SOURCES[sourceId] && (params.wd || params.ids)
            ? await proxyApi(sourceId, params)
            : await staticRequest(sourceId, params))
        : parse(source, await getText(buildUrl(source, params), options.timeout || source.timeout || 13000));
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

  function byType(sourceId, tid, page, extra) {
    const p = { ac: 'videolist', pg: page || 1, ...(extra || {}) };
    if (Array.isArray(tid)) {
      const ids = tid.map(String).filter(Boolean);
      if (ids.length) { p.t = ids[0]; p.tids = ids.join(','); }
    } else if (tid) {
      p.t = tid;
    }
    return request(sourceId, p);
  }

  function search(sourceId, wd, page) {
    return request(sourceId, { ac: 'videolist', wd: wd, pg: page || 1 }, { timeout: 12000 });
  }

  async function detail(sourceId, id) {
    const cached = itemCache.get(sourceId + ':' + id);
    if (cached && cached.groups && cached.groups.length) return cached;
    const source = SOURCE_MAP[sourceId];
    if (!source) throw new Error('未知线路');
    let r;
    try {
      r = await request(sourceId, { ac: 'detail', ids: id }, { timeout: Math.max(15000, source.timeout || 0) });
    } catch (e) {
      r = await request(sourceId, { ac: 'videolist', ids: id }, { timeout: Math.max(15000, source.timeout || 0) });
    }
    const item = r.items.find((x) => Number(x.id) === Number(id)) || r.items[0] || cached;
    if (!item) throw new Error('未找到影片');
    return item;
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
    const priority = { lz: 3, bd: 2, ry: 2, hy: 2, hh: 2, sub: 2, ff: 2, yy: 1 };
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

  const firstPromises = {};
  function homeFeed(sourceId) {
    if (!firstPromises[sourceId]) {
      firstPromises[sourceId] = getJson('data/latest18-' + sourceId + '.json', 'default', 8000)
        .catch(() => getJson(CDN + 'latest18-' + sourceId + '.json', 'default', 6000))
        .then((d) => {
          const arr = Array.isArray(d) ? d : (d.items || []);
          return {
            items: arr.map((v) => fromJson(SOURCE_MAP[sourceId], v)).filter(Boolean),
            page: 1, pagecount: 1, total: Number(d.total) || arr.length,
          };
        })
        .catch((e) => { firstPromises[sourceId] = null; throw e; });
    }
    return firstPromises[sourceId];
  }

  const homePromises = {};
  function home(sourceId) {
    const sid = sourceId || 'lz';
    if (!homePromises[sid]) {
      homePromises[sid] = getJson('data/home-' + sid + '.json', 'default', 8000)
        .catch(() => getJson(CDN + 'home-' + sid + '.json', 'default', 6000))
        .then((d) => {
          const out = {};
          const source = SOURCE_MAP[sid] || SOURCES[0];
          Object.keys(d.cats || {}).forEach((cat) => {
            out[cat] = (d.cats[cat] || []).map((v) => fromJson(source, v)).filter(Boolean);
          });
          return out;
        })
        .catch((e) => { homePromises[sid] = null; throw e; });
    }
    return homePromises[sid];
  }
  const AREA_RE = {
    mainland: /大陆|内地/,
    hk: /香港|港/,
    tw: /台湾|台/,
    us: /美国|美/,
    jp: /日本|日/,
    kr: /韩国|韩/,
    th: /泰国|泰/,
  };
  function matchYear(v, y) {
    if (!y) return true;
    const n = Number(v.vod_year) || 0;
    if (y === 'older') return n > 0 && n <= 2019;
    return String(n) === String(y);
  }
  function matchArea(v, a) {
    if (!a) return true;
    const s = String(v.vod_area || '');
    if (a === 'other') return !Object.values(AREA_RE).some((re) => re.test(s));
    return (AREA_RE[a] || /never/).test(s);
  }
  function sortByYear(items, order) {
    if (order === 'hot') return items;
    return items.sort((a, b) => {
      const ya = Number(a.vod_year) || 0, yb = Number(b.vod_year) || 0;
      if (yb !== ya) return yb - ya;
      return String(b.vod_time || '').localeCompare(String(a.vod_time || ''));
    });
  }

  window.MJ.Api = {
    proxyUrl, imgUrl, imgProxy, cleanText, titleKey, parseGroups,
    feed, byType, search, detail, searchAll, mergeItems, home, homeFeed,
    getCached: (source, id) => itemCache.get(source + ':' + id) || null,
    allCached: () => [...itemCache.values()],
    status, setStatus,
  };
})();

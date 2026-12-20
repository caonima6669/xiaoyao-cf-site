(function () {
  'use strict';

  const { SOURCES, SOURCE_MAP, CATEGORIES, CAT_MAP, Store, Api, VIP } = MJ;
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];
  const view = $('#view');
  const overlayRoot = $('#overlayRoot');
  const toastRoot = $('#toastRoot');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  const pad2 = (n) => String(n).padStart(2, '0');
  const num = (n) => Number(n || 0).toLocaleString('zh-CN');

  const state = {
    source: Store.getSource(),
    route: 'home',
    token: 0,
    itemMap: new Map(),
    player: null,
    home: null,
    hero: 0,
    heroTimer: 0,
    browse: null,
    search: null,
    detail: null,
    sourceMenuOpen: false,
    accountOpen: false,
    vipLineMenuOpen: false,
    vip: null,
    vipSearch: null,
    vipWatch: null,
    vipLazy: null,
    vipSearchSeq: 0,
  };

  /* ---------------- VIP 独立门禁（纯前端隐藏入口，不进入公共线路菜单） ---------------- */
  const VIP_CFG = VIP || {};
  const VIP_AUTH_KEY = VIP_CFG.authKey || 'xy.vip.session.v1';
  const VIP_RECENT_KEY = VIP_CFG.recentKey || 'xy.vip.searches.v1';
  const VIP_LINES = Array.isArray(VIP_CFG.lines) && VIP_CFG.lines.length
    ? VIP_CFG.lines
    : [VIP_CFG.source || { id: 'vip', name: '维密', short: '维密', en: 'WEIMI' }];
  const VIP_LINE_IDS = VIP_LINES.map((x) => String(x.id));
  function isVipSource(id) { return VIP_LINE_IDS.indexOf(String(id || '')) >= 0; }
  function vipLineInfo(lineId) {
    const id = String(lineId || 'vip');
    return VIP_LINES.find((x) => String(x.id) === id) || VIP_LINES[0];
  }
  function vipRouteBase(lineId) {
    const id = String(lineId || 'vip');
    return id === 'vip' ? '#/vip' : '#/vip/' + encodeURIComponent(id);
  }
  function vipSearchHash(lineId, q) {
    const base = vipRouteBase(lineId) + '/search';
    return q ? base + '?q=' + encodeURIComponent(q) : base;
  }
  function vipLineFromPath(raw) {
    const parts = String(raw || '').split('?')[0].split('/').filter(Boolean);
    if (parts[0] === 'vip') {
      if (parts[1] && parts[1] !== 'vip' && isVipSource(parts[1])) return parts[1];
      return 'vip';
    }
    if (parts[0] === 'detail' && isVipSource(parts[1])) return parts[1];
    return 'vip';
  }
  function currentVipLineId() { return vipLineFromPath(location.hash.replace(/^#/, '')); }
  function vipRecentKey(lineId) {
    const id = isVipSource(lineId) ? String(lineId) : 'vip';
    return id === 'vip' ? VIP_RECENT_KEY : VIP_RECENT_KEY + '.' + id;
  }
  /* VIP 登录只保存在 sessionStorage：当前标签页内刷新/跳转保持，关闭浏览器或标签页即退出 VIP */
  const vipStore = {
    get(k) { try { return sessionStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) {
      try { sessionStorage.setItem(k, v); } catch (_) {}
      try { localStorage.removeItem(k); } catch (_) {}
    },
    remove(k) {
      try { sessionStorage.removeItem(k); } catch (_) {}
      try { localStorage.removeItem(k); } catch (_) {}
    },
  };
  // 清理旧版本留在 localStorage 里的持久 VIP 登录态和搜索词；升级后关闭浏览器就会退出 VIP
  try { localStorage.removeItem(VIP_AUTH_KEY); localStorage.removeItem(VIP_RECENT_KEY); } catch (_) {}
  function vipB64(s) { try { return atob(String(s || '')); } catch (_) { return ''; } }
  function vipAuthed() {
    try {
      const raw = vipStore.get(VIP_AUTH_KEY);
      if (!raw) return false;
      const d = JSON.parse(raw);
      if (!d || d.ok !== true || !(Number(d.exp) > Date.now())) {
        vipStore.remove(VIP_AUTH_KEY);
        return false;
      }
      return true;
    } catch (_) { return false; }
  }
  const VIP_AUTH_BACKUP = VIP_AUTH_KEY + '.reload';
  function vipSaveSession() {
    const days = Number(VIP_CFG.sessionDays) > 0 ? Number(VIP_CFG.sessionDays) : 7;
    vipClearBackup();
    vipStore.set(VIP_AUTH_KEY, JSON.stringify({ ok: true, exp: Date.now() + days * 86400000 }));
  }
  function vipForgetSession() {
    vipStore.remove(VIP_AUTH_KEY);
  }
  function vipClearBackup() {
    try { sessionStorage.removeItem(VIP_AUTH_BACKUP); } catch (_) {}
  }
  function vipBackupSession() {
    try {
      const raw = sessionStorage.getItem(VIP_AUTH_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (!d || d.ok !== true || !(Number(d.exp) > Date.now())) return;
      sessionStorage.setItem(VIP_AUTH_BACKUP, JSON.stringify({ raw, ts: Date.now() }));
    } catch (_) {}
  }
  function vipNavigationIsReload() {
    try {
      const nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
      if (nav && nav.type) return nav.type === 'reload';
      return !!(performance.navigation && performance.navigation.type === 1);
    } catch (_) { return false; }
  }
  // 刷新页面时临时备份一次登录态；切换标签页/离开站点/关闭浏览器都在离开前清掉登录态，不再恢复
  function vipRestoreReloadSession() {
    let prev = null;
    try { prev = JSON.parse(sessionStorage.getItem(VIP_AUTH_BACKUP) || 'null'); } catch (_) {}
    vipClearBackup();
    if (!prev || !vipNavigationIsReload()) return;
    if (!(Date.now() - Number(prev.ts || 0) < 20000)) return;
    try {
      const d = JSON.parse(prev.raw || '');
      if (d && d.ok === true && Number(d.exp) > Date.now()) sessionStorage.setItem(VIP_AUTH_KEY, prev.raw);
    } catch (_) {}
  }
  function vipRecent(lineId) {
    try {
      const arr = JSON.parse(vipStore.get(vipRecentKey(lineId)) || '[]');
      return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string' && x.trim()).slice(0, 8) : [];
    } catch (_) { return []; }
  }
  function vipAddRecent(q, lineId) {
    const term = String(q || '').trim();
    if (!term) return;
    try {
      const list = vipRecent(lineId).filter((x) => x !== term);
      list.unshift(term);
      vipStore.set(vipRecentKey(lineId), JSON.stringify(list.slice(0, 8)));
    } catch (_) {}
  }
  function stopVipWatch() {
    if (state.vipWatch) { state.vipWatch.disconnect(); state.vipWatch = null; }
  }

  /* VIP 片库/搜索的海报：先只渲染占位，进入视口附近再按小并发逐张加载。
     片库一次有 200 张卡，全部同时请求会触发部分图源 503，点进详情只加载一张反而正常。 */
  function stopVipLazy() {
    const loader = state.vipLazy;
    if (!loader) return;
    loader.dead = true;
    try { loader.observer && loader.observer.disconnect(); } catch (_) {}
    loader.hot.length = 0;
    loader.queue.length = 0;
    state.vipLazy = null;
  }
  function watchVipLazyImages(root) {
    const loader = state.vipLazy;
    if (!loader || !root) return;
    const imgs = [...root.querySelectorAll('img[data-src]')].filter((img) => img.dataset.lazyWatched !== '1');
    imgs.forEach((img) => {
      img.dataset.lazyWatched = '1';
      if (loader.observer) loader.observer.observe(img);
      else loader.enqueue(img);
    });
  }
  function setupVipLazy(root) {
    if (!root) return;
    stopVipLazy();
    if (!root.querySelector('img[data-src]')) return;
    const token = state.token;
    const loader = {
      dead: false,
      observer: null,
      hot: [],
      queue: [],
      active: 0,
      enqueue: null,
    };
    const eligible = (img) => img && img.isConnected && img.dataset.src
      && img.dataset.lazyActive !== '1' && img.dataset.lazyDone !== '1';
    const pickNext = () => {
      while (loader.hot.length) {
        const img = loader.hot.shift();
        if (eligible(img)) return img;
      }
      if (!loader.queue.length) return null;
      const vh = window.innerHeight;
      let best = -1;
      let bestDist = Infinity;
      for (let i = 0; i < loader.queue.length; i++) {
        const img = loader.queue[i];
        if (!eligible(img)) continue;
        const r = img.getBoundingClientRect();
        const dist = r.bottom < 0 ? -r.bottom : (r.top > vh ? r.top - vh : 0);
        if (dist < bestDist) {
          bestDist = dist;
          best = i;
          if (dist === 0) break;
        }
      }
      if (best < 0) { loader.queue.length = 0; return null; }
      return loader.queue.splice(best, 1)[0];
    };
    const proxyUrl = (url) => 'https://wsrv.nl/?url=' + encodeURIComponent(url) + '&w=420&output=webp';
    const pump = () => {
      if (loader.dead) return;
      while (loader.active < 8) {
        const img = pickNext();
        if (!img) break;
        const tries = Number(img.dataset.lazyTries || 0);
        const url = tries >= 2 ? proxyUrl(img.dataset.src) : img.dataset.src;
        img.dataset.lazyActive = '1';
        loader.active += 1;
        new Promise((resolve) => {
          if (loader.dead || token !== state.token || !img.isConnected) { resolve(); return; }
          let settled = false;
          let timer = 0;
          const finish = (ok) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            img.onload = null;
            img.onerror = null;
            if (ok) {
              img.dataset.lazyDone = '1';
            } else if (tries < 4) {
              img.dataset.lazyTries = String(tries + 1);
              const delay = tries === 0 ? 600 : (tries === 1 ? 250 : 900);
              setTimeout(() => {
                if (loader.dead || token !== state.token || !img.isConnected) return;
                loader.queue.push(img);
                pump();
              }, delay);
            } else {
              img.dataset.lazyDone = '1';
              MJ.imgFail(img);
            }
            resolve();
          };
          timer = setTimeout(() => finish(false), 5000);
          img.onload = () => finish(true);
          img.onerror = () => finish(false);
          img.removeAttribute('src');
          img.src = url;
        }).catch(() => {}).then(() => {
          img.dataset.lazyActive = '0';
          loader.active -= 1;
          pump();
        });
      }
    };
    loader.enqueue = (img, hot) => {
      if (!img || img.dataset.lazyDone === '1' || img.dataset.lazyActive === '1') return;
      if (img.dataset.lazyQueued === '1') return;
      img.dataset.lazyQueued = '1';
      if (hot === undefined) {
        const r = img.getBoundingClientRect();
        hot = r.bottom > 0 && r.top < window.innerHeight;
      }
      if (hot) loader.hot.push(img);
      else loader.queue.push(img);
      pump();
    };
    if ('IntersectionObserver' in window) {
      loader.observer = new IntersectionObserver((entries) => {
        for (const en of entries) {
          if (!en.isIntersecting) continue;
          loader.observer.unobserve(en.target);
          const r = en.target.getBoundingClientRect();
          const hot = r.bottom > 0 && r.top < window.innerHeight;
          loader.enqueue(en.target, hot);
        }
      }, { rootMargin: '500px 0px' });
    }
    state.vipLazy = loader;
    watchVipLazyImages(root);
  }
  function inVipLocation() {
    const raw = location.hash.replace(/^#/, '');
    if (raw === '/vip' || raw.indexOf('/vip/') === 0) return true;
    const parts = raw.split('?')[0].split('/').filter(Boolean);
    return parts[0] === 'detail' && isVipSource(parts[1]);
  }

  /* ---------------- helpers ---------------- */
  function closeRocketDock() {
    const dock = $('#rocketDock');
    const fab = $('#rocketFab');
    if (dock) dock.classList.remove('is-open');
    if (fab) {
      fab.setAttribute('aria-expanded', 'false');
      fab.setAttribute('aria-label', '打开快捷导航');
    }
  }

  function toast(msg, sub) {
    if (!toastRoot) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `<span>${esc(msg)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}`;
    toastRoot.appendChild(el);
    requestAnimationFrame(() => el.classList.add('is-on'));
    setTimeout(() => {
      el.classList.remove('is-on');
      setTimeout(() => el.remove(), 350);
    }, 2800);
  }
  MJ.toast = toast;

  const POSTER_FALLBACK = '/assets/img/poster-fallback.webp';
  MJ.imgFail = function (img) {
    if (!img || img.dataset.fb === '1') return;
    img.dataset.fb = '1';
    img.onerror = null;
    img.classList.add('is-dead', 'is-fb');
    img.src = POSTER_FALLBACK;
    const box = img.closest('.img-box');
    if (box) box.classList.add('is-fallback');
  };

  function cssUrl(u) {
    return String(u || '').replace(/["\\\n\r]/g, encodeURIComponent);
  }
  function ago(ts) {
    const d = Date.now() - Number(ts || 0);
    if (!d || d < 0) return '刚刚';
    if (d < 60e3) return '刚刚';
    if (d < 3600e3) return Math.floor(d / 60e3) + ' 分钟前';
    if (d < 86400e3) return Math.floor(d / 3600e3) + ' 小时前';
    if (d < 7 * 86400e3) return Math.floor(d / 86400e3) + ' 天前';
    const date = new Date(ts);
    return (date.getMonth() + 1) + '月' + date.getDate() + '日';
  }
  function pct(t, d) {
    if (!d) return 0;
    return Math.max(1, Math.min(100, (t / d) * 100));
  }
  function beep() {}

  function remember(items) {
    (items || []).forEach((it) => { if (it && it.key) state.itemMap.set(it.key, it); });
  }
  function findItem(key) {
    if (state.itemMap.has(key)) return state.itemMap.get(key);
    const list = Store.history().map((h) => h.snapshot).filter(Boolean);
    return list.find((x) => x && x.key === key) || null;
  }

  function imgBox(item, eager) {
    const pic = Api.imgUrl(item.pic);
    return `<div class="img-box">
      <span class="img-ph" aria-hidden="true"></span>
      ${pic ? `<img src="${esc(pic)}" data-orig="${esc(item.pic)}" alt="${esc(item.name)}" ${eager ? '' : 'loading="eager"'} decoding="async" referrerpolicy="no-referrer" onerror="MJ.imgFail(this)">` : ''}
    </div>`;
  }

  /* ---------------- cards ---------------- */
  function posterCard(item, opts) {
    const o = opts || {};
    const pic = Api.imgUrl(item.pic);
    const lazy = !!(o.lazy && pic);
    const sub = [item.year, item.typeName].filter(Boolean).join(' · ');
    const hist = o.progress != null ? o.progress : null;
    const watched = Store.history().find((h) => h.key === item.key);
    return `<article class="pcard${o.extra ? ' ' + o.extra : ''}">
      <a class="pcard-media" href="#/detail/${item.source}/${item.id}" aria-label="${esc(item.name)}">
        <div class="img-box">
          <span class="img-ph" aria-hidden="true"></span>
          ${pic ? `<img ${lazy ? `data-src="${esc(pic)}"` : `src="${esc(pic)}"`} data-orig="${esc(item.pic)}" alt="${esc(item.name)}" loading="${lazy ? 'lazy' : 'eager'}" decoding="async" referrerpolicy="no-referrer" ${lazy ? '' : 'onerror="MJ.imgFail(this)"'}>` : ''}
        </div>
        <span class="pcard-src" style="--c:${SOURCE_MAP[item.source] ? SOURCE_MAP[item.source].color : '#c8ff3e'}">${esc(SOURCE_MAP[item.source] ? SOURCE_MAP[item.source].short : item.sourceName)}</span>
        ${item.remarks ? `<span class="pcard-note">${esc(item.remarks)}</span>` : ''}
        ${item.sourceCount > 1 ? `<span class="pcard-multi">×${item.sourceCount}</span>` : ''}
        <span class="pcard-play"><svg><use href="#i-play"/></svg></span>
        ${hist ? `<span class="pcard-prog"><i style="width:${pct(hist.time, hist.duration)}%"></i></span>` : ''}
      </a>
      <a class="pcard-title" href="#/detail/${item.source}/${item.id}">${esc(item.name)}</a>
      <p class="pcard-sub">${esc(sub || '\u00a0')}</p>
    </article>`;
  }

  function marqueeCard(item) {
    const pic = Api.imgUrl(item.pic);
    const src = SOURCE_MAP[item.source] ? SOURCE_MAP[item.source].short : '';
    return `<a class="mq-card" href="#/detail/${item.source}/${item.id}" aria-label="${esc(item.name)}">
      <div class="img-box">
        <span class="img-ph" aria-hidden="true"></span>
        ${pic ? `<img src="${esc(pic)}" data-orig="${esc(item.pic)}" alt="${esc(item.name)}" loading="eager" decoding="async" referrerpolicy="no-referrer" onerror="MJ.imgFail(this)">` : ''}
      </div>
      <span class="mq-badge">${esc(src)}</span>
      <span class="mq-name">${esc(item.name)}</span>
    </a>`;
  }

  function continueCard(entry) {
    const item = entry.snapshot || entry;
    const use = entry.snapshot || entry;
    const pic = Api.imgUrl(item.pic);
    return `<article class="ccard" data-resume="${esc(entry.key)}" data-g="${entry.groupIndex || 0}" data-e="${entry.epIndex || 0}" data-time="${entry.time || 0}">
      <div class="ccard-media">
        <div class="img-box">
          <span class="img-ph" aria-hidden="true"></span>
          ${pic ? `<img src="${esc(pic)}" data-orig="${esc(item.pic)}" alt="${esc(item.name)}" loading="eager" referrerpolicy="no-referrer" onerror="MJ.imgFail(this)">` : ''}
        </div>
        <span class="ccard-play"><svg><use href="#i-play"/></svg></span>
        <span class="ccard-prog"><i style="width:${pct(entry.time, entry.duration)}%"></i></span>
      </div>
      <div class="ccard-info">
        <h3>${esc(item.name)}</h3>
        <p><span>${esc(entry.epName || '')}</span><b>${Math.round(pct(entry.time, entry.duration))}%</b></p>
        <small>${ago(entry.updatedAt)}</small>
      </div>
    </article>`;
  }

  /* ---------------- home ---------------- */
  function homeSkeleton() {
    const skin = document.documentElement.getAttribute('data-skin') || '';
    if (skin === '35') {
      return `<div class="home-rows">
        <section class="home-row">
          <div class="sec-head"><div><span class="sk sk-kicker"></span><span class="sk sk-line" style="width:120px"></span></div></div>
          <div class="poster-grid">${Array.from({ length: 12 }).map(() => `<div class="sk-card"><div class="sk sk-poster"></div><div class="sk sk-line"></div></div>`).join('')}</div>
        </section>
      </div>`;
    }
    return `<section class="mq-sec">
        <div class="sec-head"><div><span class="sk sk-kicker"></span><span class="sk sk-line" style="width:160px"></span></div></div>
        <div class="sk sk-marquee"></div>
      </section>
      <div class="home-body">
        <section class="home-main">
          <div class="sec-head"><div><span class="sk sk-kicker"></span><span class="sk sk-line" style="width:120px"></span></div></div>
          <div class="poster-grid">${Array.from({ length: 12 }).map(() => `<div class="sk-card"><div class="sk sk-poster"></div><div class="sk sk-line"></div></div>`).join('')}</div>
        </section>
        <aside class="home-side"><div class="sk sk-side"></div></aside>
      </div>`;
  }

  async function renderHome(t) {
    clearHero();
    view.innerHTML = homeSkeleton();
    const ORDER = ['movie', 'tv', 'anime', 'variety', 'short'];
    try {
      // 只读 data/home-<源>.json + counts.json 静态首屏，不再回退上游实时接口
      const [local, counts] = await Promise.all([Api.localHome(state.source), Api.localCounts()]);
      const sc = (counts && counts[state.source]) || {};
      const isNextSkin = NX_SKINS.indexOf(document.documentElement.getAttribute('data-skin') || '') >= 0;
      const sections = ORDER.map((k) => {
        const cat = CAT_MAP[k];
        const list = (local.cats[k] || []).filter((x) => x.pic).slice(0, isNextSkin ? 18 : 12);
        return { cat, list, total: Number(sc[k]) || 0, local: true };
      });
      if (t !== state.token) return;
      state.home = { items: sections.flatMap((x) => x.list) };
      renderHomeView(sections);
    } catch (e) {
      if (t !== state.token) return;
      view.innerHTML = errorView('线路暂时没有响应', '静态片库数据加载失败。可以切换线路，或稍后重试。', 'home');
      paintStatus();
    }
  }

  function sectionRow(sec) {
    const cat = sec.cat;
    return `<section class="home-row">
      <div class="sec-head">
        <div><span class="sec-k">${cat.en}</span><h2>${cat.name}</h2></div>
        <div class="sec-tools">${sec.total ? `<span class="sec-count">共 <b>${sec.total.toLocaleString('en-US')}</b> 部</span>` : ''}<a class="sec-link" href="#/browse/${cat.key}">查看更多 <span>→</span></a></div>
      </div>
      <div class="poster-grid">${sec.list.map((x) => posterCard(x)).join('')}</div>
    </section>`;
  }

  /* ---------------- 新世代影院皮肤首页（43/48/49/50/51/54） ---------------- */
  const NX_SKINS = ['43', '48', '49', '50', '51', '54'];
  const NX_HERO = {
    '43': { name: '她们的罪名', en: 'FEATURED PRESENTATION', meta: '2026 <i></i> 国产剧 <i></i> 更新至第 06 集 <i></i> 4K', desc: '三桩悬案，三个女人，同一张被撕碎的真相。当沉默开始说话，她们决定亲手改写结局。', tag: '逍遥独家' },
    '48': { name: '大师第四季', en: 'NOW STREAMING', meta: '2026 <i></i> 欧美剧 <i></i> 全 12 集 <i></i> 4K 蓝光', desc: '碧海、白墙与不期而遇的乐章。这个夏天，跟随大师回到爱琴海畔，在金色日落里听完最后一首未完成的歌。', tag: '热门剧集' },
    '49': { name: '法医罪影', en: 'TRENDING NOW', meta: '2026 <i>·</i> 国产剧 <i>·</i> 更新至第 08 集 <span class="hd">4K</span><span class="hd">HDR</span>', desc: '每一具尸体都记得真相。年轻法医在冰冷的解剖室里，拼凑出一座城市最隐秘的罪与罚。', tag: 'TOP 10' },
    '50': { name: '沉没2025', en: "EDITOR'S PICK", meta: '2025 <i></i> 剧情片 <i></i> HD <i></i> 美国 <i></i> 限定剧', desc: '一场没有归途的航行，一艘载满秘密的船。当风暴逼近，每个人都必须决定，谁值得被留下。', tag: 'Max 原创' },
    '51': { name: '极速飞车·巅峰', en: 'FEATURED THIS WEEK', meta: '2026 <i></i> 动作片 <i></i> HD <span class="imdb">IMDb 8.2</span>', desc: '海岸公路、最后一战、没有刹车的决胜圈。一个退役车手，为尊严重回巅峰赛道。', tag: '含在会员' },
    '54': { name: '火场追凶', en: 'NOW STREAMING', meta: '2026 <i></i> 国产剧 <i></i> 更新至第 06 集 <i></i> 4K 杜比视界', desc: '当所有证据都指向意外，只有他从灰烬里看见了另一个答案。一部关于执念与救赎的年度悬疑剧。', tag: '逍遥独家' },
  };
  const NX_PLAY = '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>';
  const NX_HERO_PICK = {};

  function nxTitleLen(name) {
    const n = Array.from(String(name || '')).length;
    return n <= 4 ? 's' : (n <= 6 ? 'm' : 'l');
  }
  function nxCssUrl(u) {
    return String(u || '').replace(/["'()\\\s]/g, function (c) { return encodeURIComponent(c); });
  }
  /* 每次打开页面，每个新皮肤从真实片库里随机抽一部电影/剧集做首页主视觉（内存记住，翻页回来不跳） */
  function nxHeroData(skin, sections) {
    const cfg = NX_HERO[skin];
    const pool = [];
    (sections || []).forEach(function (sec) {
      const cat = sec && sec.cat && sec.cat.key;
      if (cat !== 'movie' && cat !== 'tv') return;
      (sec.list || []).forEach(function (it) {
        if (!it || !it.pic || !it.name || !it.id) return;
        const name = String(it.name).trim();
        const n = Array.from(name).length;
        if (n < 2 || n > 7) return;
        if (/沙丘|解说|预告|花絮|合集|动态漫/.test(name)) return;
        pool.push({ it: it, cat: cat });
      });
    });
    const keyOf = function (it) { return String(it.source || '') + '/' + String(it.id || ''); };
    let pick = NX_HERO_PICK[skin];
    if (!pick || !pool.some(function (x) { return keyOf(x.it) === keyOf(pick.it); })) {
      pick = pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
      if (pick) NX_HERO_PICK[skin] = pick;
    }
    if (!pick) {
      return { name: cfg.name, en: cfg.en, meta: cfg.meta, desc: cfg.desc, tag: cfg.tag, link: '#/browse/all', pic: '', picCss: '', len: nxTitleLen(cfg.name), remark: '高清' };
    }
    const item = pick.it;
    const pic = Api.imgUrl(item.pic);
    const meta = [item.year, item.typeName, item.remarks].filter(Boolean).map(esc).join(' <i></i> ') || '2026 <i></i> 高清';
    const desc = '《' + item.name + '》正在逍遥影院热映，' + (item.typeName ? item.typeName + ' · ' : '') + (item.remarks || '高清') + '，点击即可进入详情页选集播放。';
    const en = (pick.cat === 'movie' ? 'FEATURE FILM' : 'TELEVISION SERIES') + (item.year ? ' · ' + item.year : '');
    return {
      name: item.name,
      en: en,
      meta: meta,
      desc: desc,
      tag: cfg.tag,
      link: '#/detail/' + item.source + '/' + item.id,
      pic: pic,
      picCss: nxCssUrl(pic),
      len: nxTitleLen(item.name),
      remark: item.remarks || '高清',
    };
  }

  function nxCard(skin, it, idx) {
    const pic = Api.imgUrl(it.pic);
    const url = '#/detail/' + it.source + '/' + it.id;
    const sub = [it.year, it.typeName].filter(Boolean).join(' · ');
    const im = pic ? `<img src="${esc(pic)}" data-orig="${esc(it.pic)}" alt="${esc(it.name)}" loading="eager" decoding="async" referrerpolicy="no-referrer" onerror="MJ.imgFail(this)">` : '';
    const rem = it.remarks || 'HD';
    if (skin === '49') {
      return `<a class="card" href="${url}"><div class="ph">${im}<span class="badge">${esc(rem)}</span></div><span class="rank">${idx + 1}</span><div class="cap"><b>${esc(it.name)}</b><span>${esc(sub)}</span></div></a>`;
    }
    if (skin === '50') {
      const tags = ['Max 原创', '热播第1', '新片', '编辑精选', '口碑佳作'];
      return `<a class="card" href="${url}"><div class="frame"><div class="in"><div class="ph">${im}<span class="tag">${esc(tags[idx % tags.length])}</span></div></div></div><div class="cap"><b>${esc(it.name)}</b><span>${esc(sub)}</span></div></a>`;
    }
    if (skin === '51') {
      return `<a class="card" href="${url}"><div class="ph">${im}<span class="badge">含在会员</span></div><div class="cap"><b>${esc(it.name)}</b><span>${esc(sub)}</span></div></a>`;
    }
    const badge = skin === '48' ? (it.score ? ('★ ' + it.score) : rem) : rem;
    return `<a class="card" href="${url}"><div class="ph">${im}<span class="badge">${esc(badge)}</span></div><div class="cap"><b>${esc(it.name)}</b><span>${esc(sub)}</span></div></a>`;
  }

  function nxRow(skin, list, limit) {
    return (list || []).slice(0, limit).map((it, i) => nxCard(skin, it, i)).join('');
  }

  function nxHead(skin, sec) {
    const cat = sec.cat;
    const href = '#/browse/' + cat.key;
    if (skin === '43') return `<div class="sec-head"><h2>${esc(cat.name)} · 精选</h2><a class="more" href="${href}">查看全部 →</a></div>`;
    if (skin === '49') return `<div class="sec-head"><span class="red">${esc(cat.en)}</span><h2>${esc(cat.name)} · 热门榜单</h2><em>TRENDING · 每日更新</em><a href="${href}">查看全部 →</a></div>`;
    if (skin === '50') return `<div class="sec-head"><span class="grad">MAX ORIGINAL</span><h2>${esc(cat.name)} · 编辑精选</h2><em>HANDPICKED FOR YOU</em><a href="${href}">查看全部 →</a></div>`;
    if (skin === '51') return `<div class="sec-head"><h2>${esc(cat.name)} · 本周热播</h2><span>INCLUDED WITH PRIME</span><a href="${href}">查看全部 →</a></div>`;
    if (skin === '54') return `<div class="sec-head"><h2>${esc(cat.name)}<span>NOW STREAMING</span></h2><a href="${href}">查看全部 →</a></div>`;
    return `<div class="nx-cat-head"><h2>${esc(cat.name)}</h2><a href="${href}">查看全部 →</a></div>`;
  }

  function nxHeroHtml(skin, h) {
    const play = `<a class="btn p" href="${h.link}">${NX_PLAY}立即播放</a>`;
    const detail = `<a class="btn g" href="${h.link}">＋ 加入片单</a>`;
    const picStyle = h.pic ? ` style="background-image:url('${h.picCss}')"` : '';
    const poster = h.pic ? `<div class="nx-poster"><img src="${esc(h.pic)}" alt="${esc(h.name)}" referrerpolicy="no-referrer" onerror="MJ.imgFail(this)"></div>` : '';
    const hlen = h.len || 's';
    if (skin === '43') return `<div class="hero nx-rand">
      <div class="hero-bg"${picStyle}></div>${poster}
      <div class="hero-copy">
        <div class="eyebrow"><span class="tag">${esc(h.tag)}</span><span>FEATURED PRESENTATION</span></div>
        <h1 data-len="${hlen}">${esc(h.name)}</h1><div class="h-en">${esc(h.en)}</div><div class="h-meta">${h.meta}</div>
        <p class="h-desc">${esc(h.desc)}</p><div class="h-cta">${play}${detail}</div>
      </div>
      <div class="hero-dots"><span class="on">01</span><span>02</span><span>03</span></div>
    </div>`;
    if (skin === '48') return `<div class="hero nx-rand">
      <div class="hero-bg"${picStyle}></div>${poster}
      <div class="hero-copy">
        <div class="eyebrow"><span class="pill">${esc(h.tag)}</span><span>NOW STREAMING</span></div>
        <h1 data-len="${hlen}">${esc(h.name)}</h1><div class="en">${esc(h.en)}</div><div class="meta">${h.meta}</div>
        <p class="desc">${esc(h.desc)}</p><div class="cta"><a class="btn main" href="${h.link}">${NX_PLAY}立即播放</a><a class="btn soft" href="${h.link}">＋ 加入片单</a></div>
      </div><div class="hero-tag">${esc(h.remark)} · 高清</div>
    </div>`;
    if (skin === '49') return `<div class="hero-wrap"><div class="hero nx-rand">
      <div class="hero-bg"${picStyle}></div>${poster}
      <div class="hero-copy">
        <div class="eyebrow"><span class="top10">TOP 10</span><span>正在热播 · 每日更新</span></div>
        <h1 data-len="${hlen}">${esc(h.name)}</h1><div class="h-en">${esc(h.en)}</div><div class="h-meta">${h.meta}</div>
        <p class="h-desc">${esc(h.desc)}</p><div class="cta">${play}${detail}</div>
      </div><div class="hero-foot"><b>01</b> / 05 · 每日更新</div>
    </div></div>`;
    if (skin === '50') return `<div class="hero nx-rand">
      <div class="hero-bg"${picStyle}></div>${poster}
      <div class="hero-copy">
        <div class="eyebrow"><span class="pill">${esc(h.tag)}</span><span>FEATURED PRESENTATION</span></div>
        <h1 data-len="${hlen}">${esc(h.name)}</h1><div class="en">${esc(h.en)}</div><div class="meta">${h.meta}</div>
        <p class="desc">${esc(h.desc)}</p><div class="cta">${play}${detail}</div>
      </div><div class="dots"><i class="on"></i><i></i><i></i><i></i></div>
    </div>`;
    if (skin === '51') return `<div class="hero-wrap"><div class="hero nx-rand">
      <div class="hero-copy">
        <div class="eyebrow"><span class="pill">${esc(h.tag)}</span><span>FEATURED · 本周推荐</span></div>
        <h1 data-len="${hlen}">${esc(h.name)}</h1><div class="en">${esc(h.en)}</div><div class="meta">${h.meta}</div>
        <p class="desc">${esc(h.desc)}</p><div class="cta">${play}${detail}</div>
      </div><div class="hero-art"><div class="hero-art-bg"${picStyle}></div>${poster}<span class="hero-tag">4K UHD · 杜比视界</span></div>
    </div></div>`;
    return `<div class="hero nx-rand">
      <div class="hero-bg"${picStyle}></div>${poster}
      <div class="hero-copy">
        <div class="eyebrow"><span class="tag">${esc(h.tag)}</span><span>NOW STREAMING</span></div>
        <h1 data-len="${hlen}">${esc(h.name)}</h1><div class="h-en">${esc(h.en)}</div><div class="h-meta">${h.meta}</div>
        <p class="h-desc">${esc(h.desc)}</p><div class="cta">${play}${detail}</div>
      </div><div class="dots"><i class="on"></i><i></i><i></i><i></i></div>
    </div>`;
  }

  function nxChips(skin) {
    const cats = [['all', '为你推荐'], ['movie', '电影'], ['tv', '剧集'], ['anime', '动漫'], ['variety', '综艺'], ['short', '短剧']];
    return '<div class="chips">' + cats.map((c, i) => `<a class="chip${i === 0 ? ' on' : ''}" href="#/browse/${c[0]}">${c[1]}</a>`).join('') + '</div>';
  }

  function nxHomeHtml(skin, sections) {
    const h = nxHeroData(skin, sections);
    const hero = nxHeroHtml(skin, h);
    const secs = (sections || []).filter((s) => s.list && s.list.length).map((s) => ({ cat: s.cat, list: s.list.filter((x) => !/沙丘/.test(x.name || '')) })).filter((s) => s.list.length);
    if (!secs.length) return '';
    const first = secs[0];
    const rest = secs.slice(1);
    const mixed = secs.map((s) => s.list[0]).filter(Boolean);
    for (let i = 1; mixed.length < 6 && secs.some((s) => s.list[i]); i++) {
      secs.forEach((s) => { if (mixed.length < 6 && s.list[i]) mixed.push(s.list[i]); });
    }
    const limit = 6;
    if (skin === '43') {
      return `<div class="xyhome xyh43">${hero}<div class="shelf"><div class="shelf-in">
        ${nxHead(skin, first)}<div class="row">${nxRow(skin, first.list, 6)}</div>
        ${rest.map((s) => `<div class="nx-block">${nxHead(skin, s)}<div class="row">${nxRow(skin, s.list, 6)}</div></div>`).join('')}
      </div></div></div>`;
    }
    if (skin === '50') {
      return `<div class="xyhome xyh50">${hero}<div class="shelf"><div class="shelf-in">
        ${nxHead(skin, first)}<div class="row">${nxRow(skin, first.list, 6)}</div>
        ${rest.map((s) => `<div class="nx-block">${nxHead(skin, s)}<div class="row">${nxRow(skin, s.list, 6)}</div></div>`).join('')}
      </div></div></div>`;
    }
    if (skin === '49') {
      return `<div class="xyhome xyh49">${hero}
        <div class="section">${nxHead(skin, first)}<div class="row">${nxRow(skin, first.list, 6)}</div></div>
        ${rest.map((s) => `<div class="section nx-block">${nxHead(skin, s)}<div class="row">${nxRow(skin, s.list, 6)}</div></div>`).join('')}
      </div>`;
    }
    if (skin === '51') {
      return `<div class="xyhome xyh51">${hero}<div class="content">
        ${nxHead(skin, first)}<div class="row">${nxRow(skin, first.list, 6)}</div>
        ${rest.map((s) => `<div class="nx-block">${nxHead(skin, s)}<div class="row">${nxRow(skin, s.list, 6)}</div></div>`).join('')}
      </div></div>`;
    }
    // 48 / 54：胶囊分类 + 混合推荐 + 分类片单
    const second = 'chips';
    return `<div class="xyhome xyh${skin}">${hero}<div class="content">
      ${nxChips(skin)}
      ${nxHead(skin, first)}<div class="row">${nxRow(skin, mixed, limit)}</div>
      ${secs.map((s) => `<div class="nx-block">${nxHead(skin, s)}<div class="row">${nxRow(skin, s.list, limit)}</div></div>`).join('')}
    </div></div>`;
  }

  function renderHomeView(sections) {
    const pool = sections.flatMap((x) => x.list);
    const skin = document.documentElement.getAttribute('data-skin') || '';
    if (NX_SKINS.indexOf(skin) >= 0) {
      view.innerHTML = nxHomeHtml(skin, sections);
      paintStatus();
      return;
    }
    if (skin === '35') {
      view.innerHTML = `
        <div class="home-rows">
          ${(sections || []).map((sec) => sec.list.length ? sectionRow(sec) : '').join('')}
        </div>`;
      paintStatus();
      return;
    }
    const picks = pool.slice(0, 14);
    const setHtml = picks.map(marqueeCard).join('');

    view.innerHTML = `
      <section class="mq-sec">
        <div class="sec-head">
          <div><span class="sec-k">正在热映</span><h2>推荐片单</h2></div>
          <div class="sec-tools"><a class="sec-link" href="#/browse/all">全部影片 <span>→</span></a></div>
        </div>
        <div class="mq">
          <div class="mq-track">
            <div class="mq-set">${setHtml}</div>
            <div class="mq-set" aria-hidden="true">${setHtml}</div>
          </div>
        </div>
      </section>
      <div class="home-rows">
        ${(sections || []).map((sec) => sec.list.length ? sectionRow(sec) : '').join('')}
      </div>`;

    paintStatus();
  }

  function sourceStatusRows() {
    return SOURCES.map((s) => {
      const st = Api.status[s.id] || {};
      let label = '待连接';
      let cls = 'idle';
      if (st.state === 'ok') { label = st.local ? '开挂' : (st.slow ? Math.round(st.ms / 1000) + 's' : Math.round(st.ms) + 'ms'); cls = st.slow && !st.local ? 'slow' : 'ok'; }
      else if (st.state === 'error') { label = st.error === 'timeout' ? '超时' : '离线'; cls = 'err'; }
      return `<div class="status-row"><i class="dot ${cls}" style="--c:${s.color}"></i><span>${esc(s.name)}</span><b>${esc(label)}</b></div>`;
    }).join('');
  }
  function paintStatus() {
    const pill = $('#sourcePillName');
    const dot = $('#sourceDot');
    if (pill) pill.textContent = SOURCE_MAP[state.source].name;
    if (dot) {
      const st = Api.status[state.source] || {};
      dot.className = 'status-dot ' + (st.state === 'ok' ? (st.slow ? 'slow' : 'ok') : st.state === 'error' ? 'err' : 'idle');
    }
    const list = $('#statusList');
    if (list) list.innerHTML = sourceStatusRows();
    const srcMenu = $('#sourceMenuList');
    if (srcMenu) srcMenu.innerHTML = sourceMenuRows();
  }

  /* ---------------- hero ---------------- */
  function setHero(i) {
    const slides = $$('.hero-slide');
    if (!slides.length) return;
    state.hero = (i + slides.length) % slides.length;
    slides.forEach((s, idx) => s.classList.toggle('is-active', idx === state.hero));
    $$('[data-hero-dot]').forEach((d, idx) => d.classList.toggle('is-on', idx === state.hero));
    const count = $('.hero-count b');
    if (count) count.textContent = pad2(state.hero + 1);
    const prog = $('.hero-progress i');
    if (prog) {
      prog.style.animation = 'none';
      void prog.offsetWidth;
      prog.style.animation = '';
    }
  }
  function startHero(count) {
    clearHeroTimer();
    startHeroTimer(count);
  }
  function startHeroTimer(count) {
    clearHeroTimer();
    if (count < 2) return;
    state.heroTimer = setInterval(() => setHero(state.hero + 1), 7600);
  }
  function clearHeroTimer() { clearInterval(state.heroTimer); state.heroTimer = 0; }
  function clearHero() { clearHeroTimer(); state.hero = 0; }

  /* ---------------- browse ---------------- */
  function ensureBrowse() {
    if (!state.browse) {
      state.browse = {
        cat: 'all', sub: '', order: 'time', year: '', area: '',
        page: 0, pagecount: 1, allItems: [], items: [], total: 0, loading: false,
      };
    }
    return state.browse;
  }

  function subFor(cat, subKey) {
    return (cat.subs || []).find((x) => x.key === subKey) || null;
  }

  function browseSkeleton() {
    return `<section class="page-head"><div class="sk sk-kicker"></div><div class="sk sk-title"></div></section>
      <div class="filter-bar"><div class="sk sk-pill"></div><div class="sk sk-pill"></div><div class="sk sk-pill"></div></div>
      <div class="poster-grid">${Array.from({ length: 12 }).map(() => `<div class="sk-card"><div class="sk sk-poster"></div><div class="sk sk-line"></div></div>`).join('')}</div>`;
  }

  async function renderBrowse(t, catKey, subKey) {
    const cat = CAT_MAP[catKey] || CAT_MAP.all;
    const b = ensureBrowse();
    const sk = subKey || '';
    if (b.cat !== cat.key || b.sub !== sk) {
      state.browse = { cat: cat.key, sub: sk, order: b.order || 'time', year: b.year || '', area: b.area || '',
        page: 0, pagecount: 1, allItems: [], items: [], total: 0, loading: false };
    }
    view.innerHTML = browseSkeleton();
    await loadBrowse(t);
  }

  async function loadBrowse(t) {
    const b = ensureBrowse();
    const cat = CAT_MAP[b.cat] || CAT_MAP.all;
    b.loading = true;
    try {
      let data;
      // 主分类 / 子分类统一读静态分页：list/<源>/<cat>[-<sub>]/pNNN.json，同样无限续页；年份/地区在已加载页内前端过滤
      data = await Api.list(state.source, cat.key, b.sub, 1, {});
      b.page = 1;
      b.pagecount = data.pagecount || 1;
      b.total = data.total || data.items.length;
      b.allItems = data.items || [];
      if (t !== state.token) return;
      b.items = filterBrowse(b.allItems, b);
      remember(b.items);
      renderBrowseView(cat, b);
      paintStatus();
    } catch (e) {
      if (t !== state.token) return;
      view.innerHTML = errorView('片库加载失败', '当前线路的静态片库索引没有响应。切换线路或稍后重试。', 'browse');
      paintStatus();
    } finally {
      b.loading = false;
    }
  }

  function filterBrowse(items, b) {
    return (items || []).filter((x) =>
      (!b.year || x.year === b.year) && (!b.area || x.area === b.area));
  }

  function chip(label, attr, value, active) {
    return `<button type="button" ${attr}="${value}" class="${active ? 'is-on' : ''}">${esc(label)}</button>`;
  }

  // 片库顶部只显示与主导航一致的分类
  const LIB_CATS = ['all', 'movie', 'tv', 'variety', 'anime', 'short'].map((k) => CAT_MAP[k]).filter(Boolean);

  function renderBrowseView(cat, b) {
    const sub = subFor(cat, b.sub);
    const subs = cat.subs || [];
    const title = sub ? sub.name : cat.name;
    const en = sub ? `${cat.en} / ${sub.en}` : cat.en;
    const years = MJ.YEARS || [];
    const areas = MJ.AREAS || [];
    const list = b.items;

    view.innerHTML = `
      <section class="page-head">
        <div class="page-kicker"><span>LIBRARY / ${esc(en)}</span></div>
        <div class="page-title-row"><h1>${esc(title)}<em>片库</em></h1><p>共 <b>${num(b.total)}</b> 部作品</p></div>
      </section>

      <div class="filter-bar">
        <div class="cat-tabs">
          ${LIB_CATS.map((c) => `<a href="#/browse/${c.key}" class="${c.key === cat.key ? 'is-on' : ''}">${esc(c.name)}<small>${esc(c.en)}</small></a>`).join('')}
        </div>
      </div>

      <div class="filter-rows">
        ${subs.length ? `<div class="filter-row"><span class="filter-key">类型</span><div class="chips">
          <a class="chip ${!b.sub ? 'is-on' : ''}" href="#/browse/${cat.key}">全部${esc(cat.name)}</a>
          ${subs.map((s) => `<a class="chip ${b.sub === s.key ? 'is-on' : ''}" href="#/browse/${cat.key}/${s.key}">${esc(s.name)}</a>`).join('')}
        </div></div>` : ''}
        <div class="filter-row"><span class="filter-key">年份</span><div class="chips">
          ${chip('全部', 'data-year', '', !b.year)}
          ${years.map((y) => chip(y, 'data-year', y, b.year === y)).join('')}
        </div></div>
        <div class="filter-row"><span class="filter-key">地区</span><div class="chips">
          ${chip('全部', 'data-area', '', !b.area)}
          ${areas.map((a) => chip(a, 'data-area', a, b.area === a)).join('')}
        </div></div>
      </div>

      ${list.length
        ? `<div class="poster-grid" id="browseGrid">${list.map((x) => posterCard(x)).join('')}</div>
           <div class="load-wrap">${b.page < b.pagecount
            ? `<button class="loadmore is-auto" type="button" data-loadmore="browse">继续下滑 · 自动加载 <span>↓</span></button>`
            : `<span class="end-note">— 已到达片库尽头 —</span>`}</div>`
        : `<div class="empty-state page-empty"><span>NO RESULT</span><h2>这个筛选下没有片</h2><p>换个类型、年份或地区试试，也可以清空筛选条件。</p><button type="button" data-reset-filter>清空筛选</button></div>`}`;

    watchLoadMore();
  }

  /* 滑到底自动续页：观察加载位，进入视口下方 900px 就预取下一页 */
  let loadWatch = null;
  function watchLoadMore() {
    if (loadWatch) { loadWatch.disconnect(); loadWatch = null; }
    const wrap = document.querySelector('.load-wrap');
    const b = state.browse;
    if (!wrap || !b || !('IntersectionObserver' in window)) return;
    loadWatch = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        const cur = state.browse;
        if (!cur || cur.loading || cur.page >= cur.pagecount) continue;
        loadMoreBrowse(state.token);
      }
    }, { rootMargin: '0px 0px 900px 0px', threshold: 0 });
    loadWatch.observe(wrap);
  }

  async function loadMoreBrowse(t) {
    const b = state.browse;
    if (!b || b.loading || b.page >= b.pagecount) return;
    const cat = CAT_MAP[b.cat] || CAT_MAP.all;
    b.loading = true;
    const btn = $('[data-loadmore="browse"]');
    if (btn) { btn.disabled = true; btn.innerHTML = '正在加载…'; }
    try {
      // 顺序续页：p001 → p002 …，按 key 去重；不再复用上游每页 20 的偏移对齐
      const next = b.page + 1;
      const data = await Api.list(state.source, cat.key, b.sub, next, {});
      if (t !== state.token) return;
      const exist = new Set(b.allItems.map((x) => x.key));
      const add = (data.items || []).filter((x) => !exist.has(x.key));
      b.page = data.page || next;
      b.pagecount = data.pagecount || b.pagecount;
      b.total = data.total || b.total;
      b.allItems = b.allItems.concat(add);
      b.items = filterBrowse(b.allItems, b);
      remember(add);
      const grid = $('#browseGrid');
      if (grid) grid.innerHTML = b.items.map((x) => posterCard(x)).join('');
      if (btn) {
        if (b.page >= b.pagecount) {
          const wrap = $('.load-wrap');
          if (wrap) wrap.innerHTML = '<span class="end-note">— 已到达片库尽头 —</span>';
        } else {
          btn.disabled = false;
          btn.innerHTML = '继续下滑 · 自动加载 <span>↓</span>';
        }
      }
      paintStatus();
    } catch (e) {
      if (btn) { btn.disabled = false; btn.innerHTML = '加载失败，点一下重试'; }
    } finally {
      b.loading = false;
      /* 一屏没填满就继续补，直到填满或到底 */
      const wrap = document.querySelector('.load-wrap');
      if (wrap && b.page < b.pagecount) {
        const r = wrap.getBoundingClientRect();
        if (r.top < window.innerHeight + 700) {
          setTimeout(() => { if (!b.loading && b.page < b.pagecount) loadMoreBrowse(t); }, 140);
        }
      }
    }
  }

  /* ---------------- search ---------------- */
  const SEARCH_PAGE = 21; // 一页 21 条：桌面 7 列×3 行、手机 3 列×7 行，都是整行
  function searchLanding() {
    const recent = Store.recent();
    const hot = (state.home ? state.home.items : []).slice(0, 8);
    return `<section class="search-page">
      <div class="search-head">
        <span class="page-kicker">SEARCH / 片库优先</span>
        <h1>找一部<br><em>想看的。</em></h1>
        <form class="big-search" id="pageSearchForm">
          <svg><use href="#i-search"/></svg>
          <input type="search" id="pageSearchInput" placeholder="输入片名 / 年份 / 类型" autocomplete="off" spellcheck="false" aria-label="搜索">
          <button type="submit">搜索 <span>→</span></button>
        </form>
        ${recent.length ? `<div class="search-block"><span class="search-label">最近搜索</span><div class="chips">${recent.map((q) => `<button type="button" data-search-chip="${esc(q)}">${esc(q)}</button>`).join('')}</div><button class="text-btn" data-clear-recent>清空</button></div>` : ''}
        ${hot.length ? `<div class="search-block"><span class="search-label">正在热播</span><div class="chips">${hot.map((x) => `<button type="button" data-search-chip="${esc(x.name)}">${esc(x.name)}</button>`).join('')}</div></div>` : ''}
        <div class="search-note"><svg><use href="#i-spark"/></svg><p>先查本地片库目录，直接返回集数和线路数；没有收录的片子换个关键词试试。</p></div>
      </div>
    </section>`;
  }

  function searchSkeleton(q) {
    return `<section class="search-page">
      <div class="search-head compact">
        <span class="page-kicker">SEARCH / 片库优先</span>
        <h1 class="search-title">“${esc(q)}”</h1>
        <form class="big-search" id="pageSearchForm">
          <svg><use href="#i-search"/></svg>
          <input type="search" id="pageSearchInput" value="${esc(q)}" autocomplete="off" spellcheck="false" aria-label="搜索">
          <button type="submit">搜索 <span>→</span></button>
        </form>
        <div class="search-status" id="searchStatus">正在搜索片库…</div>
      </div>
      <div class="search-local" id="localResults"><div class="s-local-sk">${Array.from({ length: 6 }).map(() => '<div class="sk sk-line"></div>').join('')}</div></div>
    </section>`;
  }

  function localSearchRow(it, opts) {
    const lazy = !!(opts && typeof opts === 'object' && opts.lazy);
    const src = SOURCE_MAP[it.source] || { id: it.source, short: it.source, color: '#999' };
    const cached = Api.getCached(it.source, it.id);
    const orig = cached && cached.pic ? cached.pic : (it.pic || '');
    const pic = orig ? Api.imgUrl(orig) : '';
    const meta = [];
    if (it.year) meta.push(it.year);
    if (it.typeName) meta.push(it.typeName);
    if (it.episodes) meta.push(it.episodes + '集');
    if (it.lines) meta.push(it.lines + '条线路');
    const lazyImg = !!(lazy && pic);
    return `<a class="s-row" href="#/detail/${esc(it.source)}/${esc(it.id)}" data-item-key="${esc(it.source + ':' + it.id)}">
      <span class="img-box s-poster">
        <span class="img-ph" aria-hidden="true"></span>
        ${pic ? `<img ${lazyImg ? `data-src="${esc(pic)}"` : `src="${esc(pic)}"`} data-orig="${esc(orig)}" alt="" loading="${lazyImg ? 'lazy' : 'eager'}" decoding="async" referrerpolicy="no-referrer" ${lazyImg ? '' : 'onerror="MJ.imgFail(this)"'}>` : ''}
      </span>
      <span class="s-row-dot" style="--c:${src.color}"></span>
      <span class="s-row-main"><b>${esc(it.name)}</b><small>${esc(meta.join(' · ') || '影片')}</small></span>
      <span class="s-row-src">${esc(src.short || it.source)}</span>
      <span class="s-row-go" aria-hidden="true">→</span>
    </a>`;
  }

  async function loadLocalPosters(t, s, only) {
    // 搜索结果的播放地址/海报都在远端静态桶里，逐条取一个桶太重（每条 300KB），
    // 这里保留首字占位，点进详情时那一次取桶会把海报带回来。
    return;
    if (!s || !s.local || !s.local.items || !s.local.items.length) return;
    const pool = only && only.length ? only : s.local.items;
    const need = pool.filter((it) => {
      const c = Api.getCached(it.source, it.id);
      return !(c && c.pic);
    });
    if (!need.length) return;
    let map = {};
    try { map = await Api.localPosters(need); } catch (_) { return; }
    if (t !== state.token || state.search !== s) return;
    Object.keys(map || {}).forEach((key) => {
      const row = document.querySelector('.s-row[data-item-key="' + (window.CSS && CSS.escape ? CSS.escape(key) : key.replace(/"/g, '\\"')) + '"]');
      const box = row && row.querySelector('.s-poster');
      if (!box || box.querySelector('img')) return;
      const orig = map[key];
      if (!orig) return;
      const img = document.createElement('img');
      img.src = Api.imgUrl(orig);
      img.dataset.orig = orig;
      img.alt = '';
      img.loading = 'eager';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.onerror = () => MJ.imgFail(img);
      box.appendChild(img);
    });
  }

  function updateSearchStatus(s) {
    const status = $('#searchStatus');
    if (!status) return;
    if (s.localError) {
      status.textContent = '目录搜索暂时不可用，请稍后重试。';
      return;
    }
    if (!s.local) {
      status.textContent = s.localScanning ? '正在搜索片库…' : '正在搜索片库…';
      return;
    }
    if (s.local.total) {
      let text = `片库命中 ${num(s.local.total)} 部 · 已显示 ${num(s.local.items.length)} 部`;
      if (s.local.scanning) {
        text += ` · 正在继续扫描（${s.local.scanDone || 0}/${s.local.scanTotal || 0}）`;
      } else if (s.local.partial) {
        text += ' · 结果较多，已按分类均匀抽样';
      }
      if (s.local.scanFailed) text += ` · ${num(s.local.scanFailed)} 个分片超时已跳过，可再搜一次重试`;
      status.innerHTML = `<span>${esc(text)}</span>`;
    } else if (s.local.scanning) {
      status.textContent = `正在搜索片库…（${s.local.scanDone || 0}/${s.local.scanTotal || 0}）`;
    } else {
      status.textContent = `片库没有找到“${s.q}”`;
    }
  }

  function localHeadCountText(s) {
    const l = s && s.local;
    if (!l) return '';
    const shown = l.items ? l.items.length : 0;
    return `共 ${num(l.total)} 部 · 已显示 ${num(shown)} 部`;
  }

  function renderLocalSearch(s) {
    const box = $('#localResults');
    if (!box) return;
    if (!s.local || !s.local.items || !s.local.items.length) {
      box.innerHTML = s.localError
        ? '<div class="s-local-empty">目录搜索失败，请稍后重试。</div>'
        : `<div class="s-local-empty">片库没有找到“${esc(s.q)}”</div>`;
      return;
    }
    box.innerHTML = `<div class="s-local-head"><b>搜索结果</b><span id="localHeadCount">${localHeadCountText(s)}</span></div>
      <div class="s-local-list" id="localList">${s.local.items.map(localSearchRow).join('')}</div>
      <div class="load-wrap s-local-more" id="searchMoreWrap"></div>`;
    paintSearchMore(s);
    watchSearchMore();
  }

  /* 搜索结果：滑到底自动续页（离底部还有 900px 就预取下一页，滚到之前已经加载好） */
  let searchWatch = null;
  function paintSearchMore(s) {
    const wrap = $('#searchMoreWrap');
    if (!wrap || !s || !s.local) return;
    const l = s.local;
    if (l.scanning) { wrap.innerHTML = `<span class="end-note">正在继续扫描片库…（${num(l.scanDone || 0)}/${num(l.scanTotal || 0)}）</span>`; return; }
    if (l.loading) { wrap.innerHTML = '<span class="end-note">正在加载更多…</span>'; return; }
    if (l.errorMore) { wrap.innerHTML = '<button class="loadmore is-auto" type="button" data-loadmore="search">加载失败，点一下重试</button>'; return; }
    if (l.hasMore) { wrap.innerHTML = '<button class="loadmore is-auto" type="button" data-loadmore="search">继续下滑 · 自动加载 <span>↓</span></button>'; return; }
    wrap.innerHTML = `<span class="end-note">— 已显示全部 ${num(l.items.length)} 部 —</span>`;
  }

  function watchSearchMore() {
    if (searchWatch) { searchWatch.disconnect(); searchWatch = null; }
    const wrap = $('#searchMoreWrap');
    const s = state.search;
    if (!wrap || !s || !s.local || !s.local.hasMore || s.local.errorMore || !('IntersectionObserver' in window)) return;
    searchWatch = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        if (state.search !== s || !s.local || s.local.loading || !s.local.hasMore) continue;
        loadMoreSearch(state.token);
      }
    }, { rootMargin: '0px 0px 900px 0px', threshold: 0 });
    searchWatch.observe(wrap);
  }

  async function loadMoreSearch(t) {
    const s = state.search;
    if (!s || !s.local || s.local.loading || !s.local.hasMore) return;
    const l = s.local;
    l.loading = true;
    l.errorMore = false;
    paintSearchMore(s);
    try {
      const resp = await Api.localCatalogSearch(s.q, SEARCH_PAGE, l.offset);
      if (t !== state.token || state.search !== s) return;
      const items = (resp && resp.items) || [];
      const seen = new Set(l.items.map((it) => it.source + ':' + it.id));
      const add = items.filter((it) => it && !seen.has(it.source + ':' + it.id));
      if (resp && typeof resp.total === 'number') l.total = resp.total;
      if (resp && typeof resp.partial === 'boolean') l.partial = resp.partial;
      l.offset += items.length;
      l.items = l.items.concat(add);
      l.hasMore = !!(resp && resp.hasMore) && items.length > 0;
      const list = $('#localList');
      if (list && add.length) list.insertAdjacentHTML('beforeend', add.map(localSearchRow).join(''));
      const head = $('#localHeadCount');
      if (head) head.textContent = localHeadCountText(s);
      if (add.length) loadLocalPosters(t, s, add);
      updateSearchStatus(s);
    } catch (e) {
      if (t !== state.token || state.search !== s) return;
      l.errorMore = true;
    } finally {
      if (t === state.token && state.search === s) {
        l.loading = false;
        paintSearchMore(s);
        watchSearchMore();
        /* 一屏还没填满就继续补下一页（失败时等用户点重试，不自动重试） */
        if (l.hasMore && !l.errorMore) {
          const wrap = $('#searchMoreWrap');
          const r = wrap ? wrap.getBoundingClientRect() : null;
          if (r && r.top < window.innerHeight + 600) {
            setTimeout(() => { if (state.search === s && !l.loading && l.hasMore && !l.errorMore) loadMoreSearch(t); }, 120);
          }
        }
      }
    }
  }

  async function renderSearch(t, q) {
    if (!q) {
      view.innerHTML = searchLanding();
      const input = $('#pageSearchInput');
      if (input) setTimeout(() => input.focus(), 200);
      return;
    }
    view.innerHTML = searchSkeleton(q);
    const s = {
      q, local: null, localError: false, localKeys: new Set(),
    };
    state.search = s;
    Store.addSearch(q);
    const applyResp = (r) => {
      const items = (r.items || []).slice();
      s.local = {
        total: r.total || 0,
        items,
        partial: !!r.partial,
        scanning: !!r.scanning,
        scanDone: r.scanDone || 0,
        scanTotal: r.scanTotal || 0,
        scanFailed: r.scanFailed || 0,
        hasMore: !!r.hasMore,
        offset: (r.offset || 0) + items.length,
        loading: false,
        errorMore: false,
      };
      items.forEach((it) => {
        s.localKeys.add(Api.titleKey(it.name) + '|' + (it.year || ''));
      });
      renderLocalSearch(s);
      loadLocalPosters(t, s);
      updateSearchStatus(s);
    };
    /* 分片扫回一批就先渲染一批，不等全部分片下完 */
    const onProgress = (r) => {
      if (t !== state.token || state.search !== s) return;
      applyResp(r);
    };
    let resp = null;
    try {
      resp = await Api.localCatalogSearch(q, SEARCH_PAGE, 0, onProgress);
    } catch (e) {
      if (t !== state.token || state.search !== s) return;
      s.localError = true;
    }
    if (t !== state.token || state.search !== s) return;
    if (resp && resp.ok) {
      applyResp(resp);
    } else {
      if (resp) s.localError = true;
      renderLocalSearch(s);
      updateSearchStatus(s);
    }
  }

  /* ---------------- VIP gate / independent library / search ---------------- */
  function renderVipGate(t) {
    state.vip = null;
    state.vipSearch = null;
    state.detail = null;
    stopVipWatch();
    updateCrumb('页面走丢了', 'WRONG TURN');
    view.innerHTML = `<section class="vip-gate vip-ops-gate">
      <div class="vip-gate-card vip-ops-card">
        <div class="vip-ops-top">
          <span class="vip-ops-dot"></span>
          <span>ERROR 404 · WRONG TURN</span>
          <em>UNFINISHED</em>
        </div>
        <div class="vip-ops-code" aria-hidden="true">404</div>
        <h1>你误入了一个还没完工的页面</h1>
        <p class="vip-gate-desc">本站运维跑路了，这个功能还没开发完，上线日期得等跑路的运维回来再说。看样子你只是走错了地方，先回首页吧。</p>
        <form id="vipLoginForm" class="vip-login-form vip-ops-signin" autocomplete="off" novalidate hidden>
          <div class="vip-ops-signin-head">运维回来签到</div>
          <label for="vipAccount">账号</label>
          <input id="vipAccount" name="account" type="text" inputmode="numeric" autocomplete="off" placeholder="请输入账号" maxlength="64">
          <label for="vipPassword">密码</label>
          <input id="vipPassword" name="password" type="password" autocomplete="off" placeholder="请输入密码" maxlength="64">
          <div class="vip-login-err" id="vipLoginErr" role="alert" aria-live="polite"></div>
          <button type="submit" class="vip-login-btn">签到并进入</button>
        </form>
        <a class="vip-ops-back" href="#/home">走错了，返回首页</a>
        <div class="vip-ops-board">
          <div><span>功能进度</span><b>还没开发完</b></div>
          <div><span>运维状态</span><b class="is-warn">已跑路</b></div>
          <div><span>上线日期</span><b>等跑路的运维回来</b></div>
        </div>
        <div class="vip-ops-foot"><span>本站运维回来请</span><button type="button" class="vip-ops-signin-toggle" data-vip-signin-toggle aria-expanded="false" aria-controls="vipLoginForm">签到</button></div>
      </div>
    </section>`;
  }

  function vipHandleLogin(form) {
    const uEl = form.querySelector('#vipAccount');
    const pEl = form.querySelector('#vipPassword');
    const err = form.querySelector('#vipLoginErr');
    const u = uEl ? uEl.value.trim() : '';
    const p = pEl ? pEl.value : '';
    if (err) { err.textContent = ''; err.classList.remove('vip-shake'); }
    if (!u || !p) {
      if (err) err.textContent = '请输入账号和密码';
      return;
    }
    const eu = vipB64(VIP_CFG.accountB64);
    const ep = vipB64(VIP_CFG.passwordB64);
    if (u !== eu || p !== ep) {
      if (err) {
        err.textContent = '账号或密码错误';
        err.classList.remove('vip-shake');
        void err.offsetWidth;
        err.classList.add('vip-shake');
      }
      if (pEl) pEl.value = '';
      return;
    }
    vipSaveSession();
    router();
  }

  function vipLogout(opts) {
    const o = opts || {};
    const wasVip = inVipLocation() || document.body.classList.contains('is-vip');
    vipForgetSession();
    if (!o.keepBackup) vipClearBackup();
    Api.vipClearCache();
    state.vip = null;
    state.vipSearch = null;
    state.detail = null;
    closeVipLineMenu();
    stopVipWatch();
    stopVipLazy();
    closePlayer();
    [...state.itemMap.keys()].forEach((k) => { if (VIP_LINE_IDS.some((id) => k.indexOf(id + ':') === 0)) state.itemMap.delete(k); });
    if (wasVip && !o.noRoute) router();
    if (!o.silent) toast('已退出 VIP');
  }

  // 离开当前标签页/浏览器即退出 VIP：刷新时用临时备份恢复，切换标签页、离开站点或关闭页面都不再恢复
  let vipHiddenByPage = false;
  function vipHandleVisibility() {
    if (document.visibilityState === 'hidden') {
      if (!vipAuthed()) return;
      vipBackupSession();
      vipHiddenByPage = true;
      vipLogout({ silent: true, keepBackup: true });
      return;
    }
    if (document.visibilityState === 'visible') {
      if (vipHiddenByPage) {
        vipHiddenByPage = false;
        vipClearBackup();
      }
      if (inVipLocation() && !vipAuthed() && !document.querySelector('.vip-gate')) router();
    }
  }
  function vipHandlePageHide() {
    if (!vipAuthed()) return;
    vipBackupSession();
    vipLogout({ silent: true, keepBackup: true, noRoute: true });
  }
  function vipHandlePageShow(e) {
    if (!e || !e.persisted) return;
    vipClearBackup();
    if (inVipLocation() && !vipAuthed()) router();
  }

  function vipPageSkeleton() {
    return `<section class="vip-page vip-skeleton">
      <div class="sk sk-line" style="width:220px;height:20px"></div>
      <div class="sk sk-line" style="width:160px;height:14px"></div>
      <div class="vip-chips">${Array.from({ length: 8 }).map(() => `<span class="sk vip-chip-sk"></span>`).join('')}</div>
      <div class="poster-grid">${Array.from({ length: 12 }).map(() => `<div class="sk-card"><div class="sk sk-poster"></div><div class="sk sk-line"></div></div>`).join('')}</div>
    </section>`;
  }

  function vipErrorView(title, msg) {
    return `<section class="vip-page vip-error"><div class="vip-search-empty">
      <div class="vip-search-mark">!</div>
      <h2>${esc(title)}</h2><p>${esc(msg)}</p>
      <button class="vip-login-btn" type="button" data-retry>重新加载</button>
    </div></section>`;
  }

function vipHeroHtml(meta, opts) {
    const o = opts || {};
    const total = meta && meta.total != null ? ` · 共 ${num(meta.total)} 部` : '';
    return `<div class="vip-hero">
      <div class="vip-hero-main">
        <span class="vip-emblem">VIP</span>
        <div class="vip-hero-copy">
          <span class="vip-kicker">${esc(o.kicker || 'PRIVATE ARCHIVE')}</span>
          <h1>${esc(o.title || 'VIP 专属片库')}</h1>
          <p>${esc(o.desc || '独立片库 · 原线路分类 · 搜索与播放自动匹配全部 VIP 线路')}${total}</p>
        </div>
      </div>
    </div>`;
  }

  function vipLineSwitcherHtml(activeId) {
    if (VIP_LINES.length < 2) return '';
    const cur = vipLineInfo(activeId);
    return `<div class="vip-lines" role="navigation" aria-label="VIP 线路">
      <button class="vip-line-pill" id="vipLinePill" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="vipLineMenu" data-active-vip-line="${esc(cur.id || 'vip')}">
        <span class="vip-line-pill-copy"><small>当前 VIP 线路</small><b>${esc(cur.name || cur.short || 'VIP')}</b></span>
        <span class="vip-line-pill-hint">点击切换线路</span>
        <svg aria-hidden="true"><use href="#i-chevron"/></svg>
      </button>
    </div>`;
  }

  function vipLineMenuRows(activeId) {
    return VIP_LINES.map((x) => {
      const on = String(x.id) === String(activeId);
      return `<button class="src-option vip-line-option${on ? ' is-on' : ''}" type="button" role="menuitemradio" aria-checked="${on}" data-vip-line-option="${esc(x.id)}">
        <i class="dot" style="--c:${esc(x.color || '#e3c07c')}"></i>
        <span class="src-info"><b>${esc(x.name || x.short || 'VIP')}</b><small>${esc(x.en || 'VIP')} · ${esc(x.note || 'VIP 专属片库')}</small></span>
        ${on ? '<svg class="src-check"><use href="#i-check"/></svg>' : ''}
      </button>`;
    }).join('');
  }

  function placeVipLineMenu(menu, anchor) {
    if (!anchor) return;
    if (innerWidth <= 900) {
      menu.style.width = 'auto';
      menu.style.left = '10px';
      menu.style.right = '10px';
      menu.style.top = 'auto';
      menu.style.bottom = 'calc(78px + env(safe-area-inset-bottom))';
      menu.style.maxHeight = '62vh';
      menu.style.overflowY = 'auto';
      menu.style.borderRadius = '18px';
      return;
    }
    const r = anchor.getBoundingClientRect();
    const w = Math.min(560, innerWidth - 24);
    const left = Math.max(12, Math.min(innerWidth - w - 12, r.left));
    const top = Math.max(8, Math.min(innerHeight - 120, r.bottom + 10));
    menu.style.width = w + 'px';
    menu.style.left = left + 'px';
    menu.style.right = 'auto';
    menu.style.bottom = 'auto';
    menu.style.top = top + 'px';
    menu.style.maxHeight = Math.max(180, innerHeight - top - 14) + 'px';
    menu.style.overflowX = 'hidden';
    menu.style.overflowY = 'auto';
    menu.style.borderRadius = '';
  }

  function closeVipLineMenu() {
    state.vipLineMenuOpen = false;
    const menu = $('#vipLineMenu');
    const pill = $('#vipLinePill');
    if (menu) { menu.classList.remove('is-open'); menu.setAttribute('aria-hidden', 'true'); }
    if (pill) pill.setAttribute('aria-expanded', 'false');
  }

  function toggleVipLineMenu(force) {
    const menu = $('#vipLineMenu');
    const pill = $('#vipLinePill');
    if (!menu || !pill) return;
    const open = typeof force === 'boolean' ? force : !state.vipLineMenuOpen;
    if (open) {
      toggleSourceMenu(false);
      closeAccountMenu();
    }
    state.vipLineMenuOpen = open;
    menu.classList.toggle('is-open', open);
    menu.setAttribute('aria-hidden', String(!open));
    pill.setAttribute('aria-expanded', String(open));
    if (!open) return;
    const list = $('#vipLineMenuList');
    if (list) list.innerHTML = vipLineMenuRows(pill.dataset.activeVipLine || currentVipLineId());
    placeVipLineMenu(menu, pill);
  }

  function changeVipLine(lineId) {
    const next = String(lineId || '');
    if (!isVipSource(next)) return;
    closeVipLineMenu();
    const r = parseRoute();
    if (r.parts[0] === 'vip') {
      const vr = parseVipRoute(r.parts, r.q);
      if (vr.kind === 'search') {
        const hash = vipSearchHash(next, vr.q || '');
        if (location.hash === hash) return;
        location.hash = hash;
        return;
      }
    }
    const base = vipRouteBase(next);
    if (location.hash === base) return;
    location.hash = base;
  }

  function vipSearchFormHtml(q, lineId) {
    const line = vipLineInfo(lineId);
    const ph = '搜索全部 VIP 线路片名';
    return `<form class="vip-search-form" id="vipSearchForm" data-line="${esc(line.id)}" autocomplete="off">
      <svg aria-hidden="true"><use href="#i-search"/></svg>
      <input id="vipSearchInput" type="search" placeholder="${esc(ph)}" aria-label="${esc(ph)}" value="${esc(q || '')}">
      <button type="submit">搜索全 VIP</button>
    </form>`;
  }

  function parseVipRoute(parts, q) {
    let lineId = 'vip';
    let rest = parts.slice(1);
    if (rest[0] && rest[0] !== 'vip' && isVipSource(rest[0])) {
      lineId = String(rest[0]);
      rest = rest.slice(1);
    } else if (rest[0] === 'vip') {
      rest = rest.slice(1);
    }
    if (rest[0] === 'search') return { lineId, kind: 'search', q: ((q && q.get('q')) || '').trim() };
    if (rest[0] === 'c' && rest[1]) return { lineId, kind: 'browse', tid: rest[1] };
    return { lineId, kind: 'browse', tid: 'all' };
  }

  async function renderVipBrowse(t, lineId, tid) {
    if (!vipAuthed()) { renderVipGate(t); return; }
    lineId = isVipSource(lineId) ? String(lineId) : 'vip';
    tid = tid && tid !== 'all' ? String(tid) : 'all';
    const line = vipLineInfo(lineId);
    const lineName = line.name || '维密';
    stopVipWatch();
    stopVipLazy();
    state.vip = null;
    state.vipSearch = null;
    view.innerHTML = vipPageSkeleton();
    let meta, page;
    try {
      [meta, page] = await Promise.all([Api.vipMeta(lineId), Api.vipList(lineId, tid, 1)]);
    } catch (e) {
      if (t !== state.token) return;
      view.innerHTML = vipErrorView('VIP 片库暂时加载失败', '检查网络后再试一次。');
      return;
    }
    if (t !== state.token) return;
    const cats = Array.isArray(meta.categories) ? meta.categories : [];
    const active = cats.find((c) => String(c.id) === tid) || null;
    if (tid !== 'all' && !active) {
      view.innerHTML = vipErrorView('找不到这个 VIP 分类', '返回 VIP 片库重新选择分类。');
      return;
    }
    const title = active ? active.name : `全部${lineName}影片`;
    updateCrumb(active ? lineName + ' · ' + active.name : lineName, 'PRIVATE ARCHIVE');
    remember(page.items);
    state.vip = { lineId, cat: tid, page: page.page, pages: page.pages, total: page.total, loading: false, meta, cats };
    const base = vipRouteBase(lineId);
    const chipHtml = [
      `<a class="vip-chip${tid === 'all' ? ' is-on' : ''}" href="${base}">全部<small>${esc(num(meta.total))}</small></a>`,
      ...cats.map((c) => `<a class="vip-chip${String(c.id) === tid ? ' is-on' : ''}" href="${base}/c/${esc(c.id)}">${esc(c.name)}<small>${esc(num(c.count))}</small></a>`),
    ].join('');
    const heroTitle = `${lineName} · VIP 片库`;
    const heroDesc = `独立片库 · ${lineName}原始分类 · 搜索与播放自动匹配全部 VIP 线路`;
    view.innerHTML = `<section class="vip-page" data-vip-line="${esc(lineId)}">
      ${vipHeroHtml(meta, { title: heroTitle, desc: heroDesc })}
      ${vipLineSwitcherHtml(lineId)}
      ${vipSearchFormHtml('', lineId)}
      <div class="vip-block-head">
        <span class="vip-block-kicker">${esc((line.en || 'VIP') + ' CATEGORIES')}</span>
        <h2>${esc(lineName + ' 独立分类')}</h2>
        <p>分类完全按照${esc(lineName)}原始分类</p>
      </div>
      <div class="vip-chips" role="navigation" aria-label="VIP 分类">${chipHtml}</div>
      <div class="vip-grid-head"><h2>${esc(title)}</h2><span>共 ${esc(num(page.total))} 部</span></div>
      <div class="poster-grid vip-grid" id="vipGrid">${page.items.map((it) => posterCard(it, { lazy: true })).join('')}</div>
      <div class="vip-load" id="vipLoadMore">${page.pages > 1 ? '<button type="button" class="vip-more-btn" data-loadmore="vip">加载更多</button>' : `<span class="vip-end">已显示全部 ${esc(num(page.total))} 部</span>`}</div>
    </section>`;
    setupVipLazy($('#vipGrid'));
    if (page.pages > 1) watchVipMore(t);
  }

  function watchVipMore(t) {
    const el = $('#vipLoadMore');
    if (!el || !('IntersectionObserver' in window)) return;
    stopVipWatch();
    const ob = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (en.isIntersecting) loadMoreVip(t);
      }
    }, { rootMargin: '500px 0px' });
    ob.observe(el);
    state.vipWatch = ob;
  }

  async function loadMoreVip(t) {
    const s = state.vip;
    if (!s || s.loading || s.page >= s.pages) { if (s && s.page >= s.pages) stopVipWatch(); return; }
    s.loading = true;
    const btn = $('[data-loadmore="vip"]');
    if (btn) { btn.disabled = true; btn.textContent = '正在加载…'; }
    const next = s.page + 1;
    try {
      const data = await Api.vipList(s.lineId, s.cat, next);
      if (t !== state.token || state.vip !== s) return;
      s.page = data.page;
      s.pages = data.pages;
      s.total = data.total;
      remember(data.items);
      const grid = $('#vipGrid');
      if (grid) {
        grid.insertAdjacentHTML('beforeend', data.items.map((it) => posterCard(it, { lazy: true })).join(''));
        watchVipLazyImages(grid);
      }
      s.loading = false;
      if (s.page >= s.pages) {
        stopVipWatch();
        const wrap = $('#vipLoadMore');
        if (wrap) wrap.innerHTML = `<span class="vip-end">已显示全部 ${esc(num(s.total))} 部</span>`;
      } else if (btn) {
        btn.disabled = false;
        btn.textContent = '加载更多';
      }
    } catch (e) {
      if (t !== state.token || state.vip !== s) return;
      s.loading = false;
      if (btn) { btn.disabled = false; btn.textContent = '加载失败，点击重试'; }
    }
  }

  async function renderVipSearch(t, lineId, q) {
    if (!vipAuthed()) { renderVipGate(t); return; }
    lineId = isVipSource(lineId) ? String(lineId) : 'vip';
    const line = vipLineInfo(lineId);
    const lineName = line.name || '维密';
    const allNames = VIP_LINES.map((x) => x.name || x.short || 'VIP').join('、');
    stopVipWatch();
    stopVipLazy();
    state.vip = null;
    state.vipSearch = null;
    const query = String(q || '').trim();
    updateCrumb(query ? '全 VIP 搜索' : 'VIP 片库', 'PRIVATE SEARCH');
    const recent = vipRecent(lineId);
    const recentHtml = (list) => list.length ? `<div class="vip-recent"><span>最近搜索</span>${list.map((x) => `<a href="${esc(vipSearchHash(lineId, x))}">${esc(x)}</a>`).join('')}</div>` : '';
    const searchDesc = `同时搜索全部 VIP 线路（${allNames}），只搜 VIP 专属片库，不混入普通线路`;
    if (!query) {
      view.innerHTML = `<section class="vip-page vip-search-page">
        ${vipHeroHtml(null, { kicker: 'VIP ALL-LINES SEARCH', title: 'VIP 全库搜索', desc: searchDesc })}
        ${vipLineSwitcherHtml(lineId)}
        ${vipSearchFormHtml('', lineId)}
        <div class="vip-search-empty">
          <div class="vip-search-mark"><svg><use href="#i-search"/></svg></div>
          <h2>搜索全部 VIP 线路片库</h2>
          <p>输入片名，结果来自 ${esc(allNames)} 全部 VIP 线路；点进详情会自动匹配同片的其它 VIP 线路。</p>
          ${recentHtml(recent)}
        </div>
      </section>`;
      return;
    }
    const recentBefore = recent.filter((x) => x !== query);
    view.innerHTML = `<section class="vip-page vip-search-page" data-vip-line="${esc(lineId)}">
      ${vipHeroHtml(null, { kicker: 'VIP ALL-LINES SEARCH', title: 'VIP 全库搜索', desc: searchDesc })}
      ${vipLineSwitcherHtml(lineId)}
      ${vipSearchFormHtml(query, lineId)}
      <div class="vip-search-head"><h2>“${esc(query)}”的全 VIP 搜索结果</h2><span id="vipSearchStatus" class="vip-search-status">正在扫描全部 VIP 线路…</span></div>
      ${recentHtml(recentBefore)}
      <div id="vipSearchResults" class="s-local-list vip-search-results"></div>
    </section>`;
    let res;
    try {
      res = await Api.vipSearchAll(query, (prog) => {
        if (t !== state.token) return;
        const st = $('#vipSearchStatus');
        if (st) st.textContent = `正在扫描 ${VIP_LINES.length} 条 VIP 线路 ${prog.done}/${prog.chunks} · 已命中 ${num(prog.total)} 部`;
      });
    } catch (e) {
      if (t !== state.token) return;
      const st = $('#vipSearchStatus');
      if (st) st.innerHTML = 'VIP 搜索暂时不可用，<button type="button" class="vip-inline-retry" data-retry>重试</button>';
      return;
    }
    if (t !== state.token) return;
    vipAddRecent(query, lineId);
    state.vipSearch = { lineId, q: query, ...res };
    remember(res.items);
    const box = $('#vipSearchResults');
    const st = $('#vipSearchStatus');
    if (!box) return;
    if (!res.items.length) {
      if (st) st.textContent = '没有找到匹配的 VIP 影片';
      box.innerHTML = `<div class="vip-no-result"><p>全部 VIP 线路片库中没有找到“${esc(query)}”。</p><span>换个片名或减少关键词再试</span></div>`;
      return;
    }
    if (st) {
      st.textContent = `共 ${num(res.total)} 部 · 合并去重 ${num(res.truncated ? res.merged : res.items.length)} 部`
        + (res.truncated ? ` · 显示前 ${num(res.items.length)} 部` : '')
        + (res.partial ? ' · 结果较多，已抽样扫描' : '')
        + (res.failed ? ` · ${res.failed} 条 VIP 线路未返回` : '');
    }
    box.innerHTML = res.items.map((it) => localSearchRow(it, { lazy: true })).join('');
    setupVipLazy(box);
  }

  /* ---------------- detail ---------------- */
  function detailSkeleton() {
    return `<section class="detail"><div class="detail-wrap">
      <div class="detail-grid"><div class="sk sk-detail-poster"></div><div class="detail-main"><div class="sk sk-kicker"></div><div class="sk sk-title"></div><div class="sk sk-line"></div><div class="sk sk-line short"></div></div></div>
    </div></section>`;
  }

  async function renderDetail(t, sourceId, id) {
    if (!SOURCE_MAP[sourceId]) { view.innerHTML = errorView('找不到这部片', '链接可能已经失效。', 'home'); return; }
    if (isVipSource(sourceId) && !vipAuthed()) { renderVipGate(t); return; }
    let item = Api.getCached(sourceId, id);
    if (!item || !item.groups || !item.groups.length) {
      view.innerHTML = detailSkeleton();
      try {
        item = await Api.detail(sourceId, id);
      } catch (e) {
        if (t !== state.token) return;
        if (item) {
          // keep the cached meta even when the detail request failed
        } else {
          view.innerHTML = errorView('这部片没有收录地址', '当前线路的静态片库里没有它的播放地址，换一条线路或换个片名再试。', 'back');
          return;
        }
      }
    }
    if (t !== state.token) return;
    if (!item) { view.innerHTML = errorView('找不到这部片', '链接可能已经失效。', 'home'); return; }
    remember([item]);
    state.detail = {
      item,
      groups: (item.groups || []).map((g) => ({ ...g, source: item.source, sourceName: item.sourceName })),
      active: 0,
      range: 0,
      enrichPromise: null,
    };
    renderDetailView(item);
    autoEnrich(t);
  }

  // 自动匹配其它线路（多线路选集）：普通线路走公共匹配索引，VIP 只在 VIP 线路之间匹配
  function autoEnrich(t) {
    const d = state.detail;
    if (!d || d.autoEnriched) return;
    d.autoEnriched = true;
    if (isVipSource(d.item.source)) {
      // VIP 详情立即开始跨 VIP 线路匹配，起播时可以等它拿到完整片源
      d.enrichPromise = enrichDetail(t, true);
      return;
    }
    setTimeout(() => {
      const cur = state.detail;
      if (!cur || cur !== d) return;
      d.enrichPromise = enrichDetail(t, true);
    }, 80);
  }

  function shortDate(s) {
    const t = String(s || '').trim();
    const m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) return m[1] + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[3]).padStart(2, '0');
    return t;
  }

  function detailLineChipsHtml() {
    const d = state.detail;
    if (!d || !d.groups || !d.groups.length) return '';
    const seen = new Set();
    const out = [];
    d.groups.forEach((g) => {
      const meta = SOURCE_MAP[g.source] || {};
      const label = meta.short || g.sourceName || '线路';
      if (seen.has(label)) return;
      seen.add(label);
      out.push(`<span class="detail-line-chip">${esc(label)}</span>`);
    });
    return out.join('');
  }

  function renderDetailView(item) {
    const d = state.detail;
    const isVip = isVipSource(item.source);
    const pic = Api.imgUrl(item.pic);
    const meta = [item.year, item.area, item.lang, item.typeName].filter(Boolean);
    const hist = Store.history().find((h) => h.key === item.key);
    const descRaw = (item.desc || '').trim();
    const hasDesc = descRaw.replace(/[.。…·\s]+/g, '').length > 2;
    const updated = shortDate(item.updatedAt);
    const lineChips = detailLineChipsHtml();
    const hasCredits = !!(item.director || item.actor);
    view.innerHTML = `<section class="detail">
      <div class="detail-bg" style="${pic ? `background-image:url(&quot;${esc(cssUrl(pic))}&quot;)` : ''}"></div>
      <div class="detail-veil"></div>
      <div class="detail-wrap">
        <div class="detail-topbar"><a class="detail-back" href="${isVip ? vipRouteBase(item.source) : '#/home'}"><svg><use href="#i-arrow-left"/></svg><span>${isVip ? '返回 ' + esc(vipLineInfo(item.source).name || 'VIP') : '返回'}</span></a></div>
        <div class="detail-grid">
          <div class="detail-poster">${imgBox(item, true)}<span class="detail-poster-note">${esc(item.remarks || 'XIAOYAO ARCHIVE')}</span></div>
          <div class="detail-main">
            <div class="detail-kicker"><span>${isVip ? 'VIP ARCHIVE' : 'XIAOYAO ARCHIVE'}</span><span>${esc(item.typeName || '影片')}</span></div>
            <h1>${esc(item.name)}</h1>
            ${item.sub ? `<p class="detail-sub">${esc(item.sub)}</p>` : ''}
            <div class="detail-meta">
              ${item.score ? `<span class="detail-score">★ ${esc(item.score)}</span>` : ''}
              ${meta.map((x) => `<span>${esc(x)}</span>`).join('')}
              ${item.remarks ? `<span class="meta-note">${esc(item.remarks)}</span>` : ''}
            </div>
            ${(updated || lineChips) ? `<div class="detail-subline">${updated ? `<span class="detail-updated">更新于 ${esc(updated)}</span>` : ''}<span class="detail-lines" id="detailLines">${lineChips}</span></div>` : ''}
            <div class="detail-actions">
              <button class="btn btn-primary detail-play-main" type="button" data-play-key="${item.key}" ${d.groups.length ? '' : 'disabled'}><svg><use href="#i-play"/></svg><span>${hist ? '继续观看' : '立即播放'}</span></button>
              ${d.groups.length ? `<button class="detail-alt-btn" type="button" data-enrich><svg><use href="#i-spark"/></svg><span>匹配其它线路</span></button>` : ''}
            </div>
            ${hasDesc ? `<div class="detail-desc-wrap">
              <p class="detail-desc" id="detailDesc">${esc(descRaw).replace(/\n/g, '<br>')}</p>
              ${descRaw.length > 90 ? `<button type="button" class="desc-toggle" data-desc-toggle>展开简介 <span>＋</span></button>` : ''}
            </div>` : ''}
            ${hasCredits ? `<dl class="detail-credits">
              ${item.director ? `<div><dt>导演</dt><dd>${esc(item.director)}</dd></div>` : ''}
              ${item.actor ? `<div><dt>主演</dt><dd>${esc(item.actor)}</dd></div>` : ''}
            </dl>` : ''}
          </div>
        </div>
      </div>
    </section>
    <div class="detail-body"><div class="detail-play" id="detailPlay">${detailPlayHtml()}</div></div>`;
  }

  function detailPlayHtml() {
    const d = state.detail;
    if (!d) return '';
    if (!d.groups.length) {
      if (isVipSource(d.item.source)) return `<div class="play-empty"><p>当前 VIP 线路暂无播放地址。</p><button class="btn btn-ghost" type="button" data-enrich><svg><use href="#i-refresh"/></svg><span>匹配其它 VIP 线路</span></button></div>`;
      return `<div class="play-empty"><p>当前线路暂无播放地址。</p><button class="btn btn-ghost" type="button" data-enrich><svg><use href="#i-refresh"/></svg><span>去其它线路找片</span></button></div>`;
    }
    const g = d.groups[d.active] || d.groups[0];
    const ranges = [];
    for (let i = 0; i < g.episodes.length; i += 50) ranges.push({ start: i, end: Math.min(i + 50, g.episodes.length) });
    if (d.range >= ranges.length) d.range = 0;
    const range = ranges[d.range] || ranges[0];
    const eps = g.episodes.slice(range.start, range.end);
    const hist = Store.history().find((h) => h.key === d.item.key);
    return `<div class="play-head">
        <h2>选集 <em>EPISODES</em></h2>
      </div>
      <div class="group-tabs">
        ${d.groups.map((x, i) => {
          const meta = SOURCE_MAP[x.source];
          const label = (meta && meta.short) || x.sourceName || '线路';
          return `<button type="button" data-group-tab="${i}" class="${i === d.active ? 'is-on' : ''}"><span>${esc(label)}</span></button>`;
        }).join('')}
      </div>
      ${ranges.length > 1 ? `<div class="range-tabs">${ranges.map((r, i) => `<button type="button" data-range="${i}" class="${i === d.range ? 'is-on' : ''}">${r.start + 1}–${r.end}</button>`).join('')}</div>` : ''}
      <div class="ep-grid">
        ${eps.map((ep, i) => {
          const idx = range.start + i;
          const active = hist && hist.groupIndex === d.active && hist.epIndex === idx;
          return `<button type="button" class="ep-btn${active ? ' is-watched' : ''}" data-ep="${idx}" title="${esc(ep.name)}"${active ? ' aria-current="true"' : ''}><span>${esc(ep.name)}</span></button>`;
        }).join('')}
      </div>
      <p class="play-note"><svg><use href="#i-info"/></svg> ${isVipSource(d.item.source) ? 'VIP 线路之间自动匹配片源，当前线路不可用时会切到其它已匹配的 VIP 线路；不会混入普通线路。' : '只直连上游片源，不支持直连的线路会自动跳到下一条；也可点「匹配其它线路」补充片源。'}</p>`;
  }

  function refreshDetailPlay() {
    const box = $('#detailPlay');
    if (box) box.innerHTML = detailPlayHtml();
    // 同步 Hero 区：线路小标签 + 匹配按钮状态（匹配到新线路后立即体现）
    const linesEl = $('#detailLines');
    if (linesEl) linesEl.innerHTML = detailLineChipsHtml();
    let altBtn = $('.detail-alt-btn[data-enrich]');
    if (!altBtn && state.detail && state.detail.groups.length) {
      // 首屏没有可用线路时 Hero 区不会渲染匹配按钮，等自动匹配到线路后再补上
      const actions = $('.detail-actions');
      if (actions) {
        altBtn = document.createElement('button');
        altBtn.type = 'button';
        altBtn.className = 'detail-alt-btn';
        altBtn.setAttribute('data-enrich', '');
        altBtn.innerHTML = '<svg><use href="#i-spark"/></svg><span>匹配其它线路</span>';
        actions.appendChild(altBtn);
      }
    }
    if (altBtn) {
      altBtn.disabled = false;
      const sp = altBtn.querySelector('span');
      if (sp) sp.textContent = '匹配其它线路';
    }
    const playBtn = $('[data-play-key]');
    if (playBtn && state.detail && state.detail.groups.length) playBtn.disabled = false;
  }

  async function enrichDetail(t, silent) {
    const d = state.detail;
    if (!d || d.enriching) return;
    d.enriching = true;
    const vipMode = isVipSource(d.item.source);
    const btn = $('[data-enrich]');
    if (btn && !silent) { btn.disabled = true; btn.querySelector('span').textContent = '正在匹配…'; }
    let added = 0;
    const titleK = Api.titleKey(d.item.name);
    const sameTitle = (x) => Api.titleKey(x.name) === titleK && (!d.item.year || !x.year || x.year === d.item.year);
    const addGroups = (src, full) => {
      (full.groups || []).forEach((g) => {
        const key = src.id + '|' + g.from + '|' + (g.episodes[0] ? g.episodes[0].url : '');
        if (d.groups.some((x) => x._uid === key)) return;
        d.groups.push({ ...g, source: src.id, sourceName: src.name, _uid: key });
        added += 1;
      });
    };
    // 先用本会话本地已加载的条目直接匹配（零请求、立即出线路），其余线路再查对应线路索引补齐
    // VIP 与普通线路严格隔离：VIP 只匹配 VIP 线路，普通线路只匹配普通线路
    const localMatched = new Set();
    Api.allCached().forEach((x) => {
      if (x.source === d.item.source || !x.groups || !x.groups.length) return;
      if (isVipSource(x.source) !== vipMode) return;
      if (!sameTitle(x)) return;
      const meta = SOURCE_MAP[x.source] || { id: x.source, name: x.sourceName || x.source };
      addGroups(meta, x);
      localMatched.add(x.source);
    });
    if (added) refreshDetailPlay();
    let mIdx = null;
    let targets = [];
    let vipTargets = [];
    // 已经通过本地缓存/上一轮自动匹配加进来的线路也算“存在其它线路”，手动按钮再点时提示已全部匹配而不是“没找到”
    let hasMatch = d.groups.length > 1;
    if (vipMode) {
      // 搜索结果里已经合并好的同片 VIP 片源优先直接使用，避免年份缺失/不一致或标题带符号时匹配索引漏掉
      const mergedSources = Array.isArray(d.item.lineSources) ? d.item.lineSources : [];
      const seenTargets = new Set();
      const addVipTarget = (lineId, id) => {
        const lid = String(lineId || '');
        const sid = String(id || '');
        if (!lid || !sid || !SOURCE_MAP[lid]) return;
        if (lid === String(d.item.source) && sid === String(d.item.id)) return;
        const k = lid + ':' + sid;
        if (seenTargets.has(k)) return;
        seenTargets.add(k);
        vipTargets.push({ lineId: lid, id: sid });
      };
      mergedSources.forEach((x) => addVipTarget(x.lineId, x.id));
      // 没在本次搜索里出现的线路，再走 VIP-only 轻量匹配索引补齐（一次小请求，不碰普通线路）
      const coveredLines = new Set([String(d.item.source)]);
      vipTargets.forEach((x) => coveredLines.add(String(x.lineId)));
      try {
        const matches = await Api.vipMatches(d.item.source, d.item);
        (matches || []).forEach((m) => {
          if (coveredLines.has(String(m.lineId))) return;
          addVipTarget(m.lineId, m.id);
          coveredLines.add(String(m.lineId));
        });
      } catch (_) {}
      if (vipTargets.length) hasMatch = true;
    } else {
      // 匹配索引是构建期从全量 detail 桶生成的，search:false 的线路（如优质）同样能匹配，不再排除
      targets = SOURCES.filter((src) => src.id !== d.item.source && !localMatched.has(src.id));
      try { mIdx = await Api.matchIndex(d.item.name); } catch (_) { mIdx = null; }
    }
    const y4 = (v) => { const m = String(v || '').match(/\d{4}/); return m ? m[0] : ''; };
    const myYear = y4(d.item.year);
    const yearOk = (c) => { const cy = y4(c.year); return !myYear || !cy || cy === myYear; };
    if (mIdx) {
      SOURCES.forEach((src) => {
        if (src.id === d.item.source) return;
        if ((mIdx[src.id] || []).some(yearOk)) hasMatch = true;
      });
    }
    if (vipMode) {
      await Promise.allSettled(vipTargets.map(async (m) => {
        try {
          const src = VIP_LINES.find((x) => String(x.id) === String(m.lineId));
          if (!src) return;
          const full = await Api.detail(src.id, m.id);
          addGroups(src, full);
        } catch (_) {}
      }));
    } else {
      await Promise.allSettled(targets.map(async (src) => {
        try {
          const cands = (mIdx && mIdx[src.id]) || [];
          if (!cands.length) return;
          const match = cands.find(yearOk);
          if (!match) return;
          const full = await Api.detail(src.id, match.id);
          addGroups(src, full);
        } catch (_) {}
      }));
    }
    d.enriching = false;
    d.matchedOnce = true;
    if (t !== state.token || !state.detail) return;
    if (added) {
      refreshDetailPlay();
      const playBtn = $('[data-play-key]');
      if (playBtn) playBtn.disabled = false;
      toast((silent ? '已自动匹配 ' : '已找到 ') + added + ' 条线路', '选集上方可直接切换');
    } else if (!silent) {
      if (btn) { btn.disabled = false; btn.querySelector('span').textContent = '匹配其它线路'; }
      if (hasMatch) toast('其它线路已全部匹配', '当前已列出所有可用片源');
      else toast('没有找到其它线路', '当前片源可能只在一条线路上有');
    }
  }

  /* ---------------- history ---------------- */
  function renderHistory(t) {
    let list = Store.history();
    if (!vipAuthed()) list = list.filter((h) => h && !isVipSource(h.source) && !VIP_LINE_IDS.some((id) => String(h.key || '').indexOf(id + ':') === 0) && !(h.snapshot && isVipSource(h.snapshot.source)));
    if (!list.length) {
      view.innerHTML = emptyPage('HISTORY', '还没有观看记录', '看过的影片会自动出现在这里，并记住播放进度。', '#/home', '回首页看看');
      return;
    }
    view.innerHTML = `<section class="simple-page">
      <div class="page-head"><div class="page-kicker"><span>WATCH HISTORY</span><span>${list.length} 条</span></div><div class="page-title-row"><h1>观看<em>记录</em></h1><button class="text-btn danger" type="button" data-clear-history>清空全部</button></div></div>
      <div class="history-list">
        ${list.map((h) => {
          const item = h.snapshot || {};
          const pic = Api.imgUrl(item.pic);
          return `<article class="hrow" data-resume="${esc(h.key)}" data-g="${h.groupIndex || 0}" data-e="${h.epIndex || 0}" data-time="${h.time || 0}">
            <div class="hrow-img img-box"><span class="img-ph" aria-hidden="true"></span>${pic ? `<img src="${esc(pic)}" data-orig="${esc(item.pic)}" alt="${esc(item.name)}" loading="eager" referrerpolicy="no-referrer" onerror="MJ.imgFail(this)">` : ''}</div>
            <div class="hrow-main"><h3>${esc(item.name || h.name)}</h3><p>${esc(h.epName || '')} · ${esc(item.typeName || '')} ${item.year ? '· ' + esc(item.year) : ''}</p><div class="hrow-bar"><i style="width:${pct(h.time, h.duration)}%"></i></div><small>${Math.round(pct(h.time, h.duration))}% · ${ago(h.updatedAt)}</small></div>
            <button class="hrow-play" type="button" aria-label="继续观看"><svg><use href="#i-play"/></svg></button>
            <button class="hrow-del" type="button" data-history-del="${esc(h.key)}" aria-label="删除记录"><svg><use href="#i-close"/></svg></button>
          </article>`;
        }).join('')}
      </div>
    </section>`;
  }

  function emptyPage(kicker, title, desc, href, label) {
    return `<section class="empty-state page-empty"><span>${esc(kicker)}</span><h2>${esc(title)}</h2><p>${esc(desc)}</p><a class="btn btn-primary" href="${href}">${esc(label)}</a></section>`;
  }
  function errorView(title, msg, retry) {
    return `<section class="empty-state page-empty"><span>OFFLINE / 线路异常</span><h2>${esc(title)}</h2><p>${esc(msg)}</p><div class="empty-actions"><button class="btn btn-primary" type="button" data-retry="${retry}">重新加载</button><button class="btn btn-ghost" type="button" data-open-sources>切换线路</button></div></section>`;
  }

  /* ---------------- player ---------------- */
  async function playItem(item, gi, ei, startTime) {
    if (!item) return;
    // VIP 详情首屏的自动匹配还在跑时，稍等它拿到其它 VIP 线路再起播，这样线路失败能自动切换
    if (state.detail && isVipSource(state.detail.item && state.detail.item.source) && item.key && state.detail.item && state.detail.item.key === item.key && state.detail.enrichPromise) {
      try {
        await Promise.race([
          state.detail.enrichPromise,
          new Promise((resolve) => setTimeout(resolve, 2500)),
        ]);
      } catch (_) {}
      if (state.detail && state.detail.item && state.detail.item.key === item.key && state.detail.groups && state.detail.groups.length) {
        item = { ...item, groups: state.detail.groups };
      }
    }
    if (!item.groups || !item.groups.length) {
      toast('正在获取播放地址…');
      try {
        const full = await Api.detail(item.source, item.id);
        item = full;
      } catch (_) {
        toast('暂时无法获取播放地址', '请切换线路或稍后重试');
        return;
      }
    }
    if (!item.groups || !item.groups.length) { toast('这部片暂时没有播放地址'); return; }
    if (state.player) return;
    const root = document.createElement('div');
    root.id = 'playerRoot';
    overlayRoot.appendChild(root);
    state.player = new MJ.Player(root, {
      item,
      groupIndex: gi || 0,
      epIndex: ei || 0,
      startTime: startTime || 0,
      onClose: () => {
        state.player = null;
        if (state.route === 'history') renderHistory(state.token);
        if (state.route === 'home') {
          const row = $('#continueRow');
          if (row && Store.history().length) row.innerHTML = Store.history().slice(0, 8).map(continueCard).join('');
        }
      },
    });
  }
  function closePlayer() {
    if (!state.player) return;
    const p = state.player;
    state.player = null;
    p.close();
  }

  /* ---------------- source menu ---------------- */
  function sourceMenuRows() {
    return SOURCES.map((s) => {
      const st = Api.status[s.id] || {};
      let label = '待连接', cls = 'idle';
      if (st.state === 'ok') { label = st.local ? '开挂' : (st.slow ? Math.round(st.ms / 1000) + 's' : Math.round(st.ms) + 'ms'); cls = st.slow && !st.local ? 'slow' : 'ok'; }
      else if (st.state === 'error') { label = '超时'; cls = 'err'; }
      return `<button class="src-option${s.id === state.source ? ' is-on' : ''}" type="button" role="menuitem" data-source="${s.id}">
        <i class="dot ${cls}" style="--c:${s.color}"></i>
        <span class="src-info"><b>${esc(s.name)}</b><small>${esc(s.en)} · ${esc(s.note)}</small></span>
        <span class="src-lat">${esc(label)}</span>
        ${s.id === state.source ? '<svg class="src-check"><use href="#i-check"/></svg>' : ''}
      </button>`;
    }).join('');
  }

  function toggleSourceMenu(force) {
    const menu = $('#sourceMenu');
    const open = typeof force === 'boolean' ? force : !state.sourceMenuOpen;
    closeAccountMenu();
    state.sourceMenuOpen = open;
    menu.classList.toggle('is-open', open);
    menu.setAttribute('aria-hidden', String(!open));
    $('#sourcePill').setAttribute('aria-expanded', String(open));
    if (open) {
      paintStatus();
      // 手机端 pill 是隐藏的，锚到可见的 mini 按钮
      const anchor = innerWidth <= 900
        ? ($('#railSource') || $('#sourcePill'))
        : ($('#sourcePill') || $('#railSource'));
      placeMenu(menu, anchor);
    }
  }
  function toggleAccountMenu(force) {
    const menu = $('#accountMenu');
    const open = typeof force === 'boolean' ? force : !state.accountOpen;
    toggleSourceMenu(false);
    state.accountOpen = open;
    menu.classList.toggle('is-open', open);
    menu.setAttribute('aria-hidden', String(!open));
    const anchor = $('#avatarBtn');
    if (open && anchor) placeMenu(menu, anchor);
  }
  function closeAccountMenu() {
    state.accountOpen = false;
    const menu = $('#accountMenu');
    if (menu) { menu.classList.remove('is-open'); menu.setAttribute('aria-hidden', 'true'); }
  }
  function placeMenu(menu, anchor) {
    if (!anchor) return;
    // 手机端：贴底弹出，避免被隐藏的锚点算到屏幕外
    if (innerWidth <= 900) {
      menu.style.width = 'auto';
      menu.style.left = '10px';
      menu.style.right = '10px';
      menu.style.top = 'auto';
      menu.style.bottom = 'calc(78px + env(safe-area-inset-bottom))';
      menu.style.maxHeight = '62vh';
      menu.style.overflowY = 'auto';
      menu.style.borderRadius = '18px';
      return;
    }
    const r = anchor.getBoundingClientRect();
    const w = Math.min(560, innerWidth - 24);
    menu.style.width = w + 'px';
    menu.style.bottom = 'auto';
    menu.style.borderRadius = '';
    menu.style.top = Math.max(8, Math.min(innerHeight - 80, r.bottom + 10)) + 'px';
    menu.style.right = Math.max(12, innerWidth - r.right) + 'px';
    menu.style.left = 'auto';
    // 双列紧凑弹层：限制在视口内；只有屏幕特别矮时才在弹层内部滚动
    const top = parseFloat(menu.style.top) || 0;
    menu.style.maxHeight = Math.max(160, innerHeight - top - 14) + 'px';
    menu.style.overflowX = 'hidden';
    menu.style.overflowY = 'auto';
  }

  function changeSource(id) {
    if (!SOURCES.some((s) => s.id === id)) return;
    state.source = id;
    Store.setSource(id);
    toggleSourceMenu(false);
    paintStatus();
    if (state.route === 'home' || state.route === 'browse') {
      router();
    } else {
      toast('已切换为 ' + SOURCE_MAP[id].name, '返回首页或片库后生效');
    }
  }

  /* ---------------- routing ---------------- */
  function parseRoute() {
    const raw = location.hash.replace(/^#/, '') || '/home';
    const [path, qs] = raw.split('?');
    const parts = path.split('/').filter(Boolean);
    return { parts, q: new URLSearchParams(qs || '') };
  }
  function router() {
    closePlayer();
    toggleSourceMenu(false);
    closeAccountMenu();
    closeVipLineMenu();
    closeRocketDock();
    clearHero();
    if (searchWatch) { searchWatch.disconnect(); searchWatch = null; }
    stopVipWatch();
    stopVipLazy();
    const r = parseRoute();
    const t = ++state.token;
    const seg = r.parts[0] || 'home';
    state.route = seg;
    const isVipMode = seg === 'vip' || (seg === 'detail' && isVipSource(r.parts[1]));
    document.body.classList.toggle('is-vip', isVipMode);
    const vipAuthedMode = isVipMode && vipAuthed();
    const gsi = $('#globalSearchInput');
    if (gsi) {
      gsi.placeholder = vipAuthedMode ? '搜索 VIP 片库' : '搜索片名 / 演员 / 导演';
      gsi.setAttribute('aria-label', vipAuthedMode ? '搜索 VIP 片库' : '搜索影片');
    }
    updateNav(seg, r.parts[1] || 'all');
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (state.syncToTop) state.syncToTop();
    view.focus({ preventScroll: true });

    if (seg === 'home') { updateCrumb('首页', 'HOME'); renderHome(t); }
    else if (seg === 'browse') { updateCrumb('片库', 'LIBRARY'); renderBrowse(t, r.parts[1] || 'all', r.parts[2] || ''); }
    else if (seg === 'search') {
      updateCrumb('搜索', 'SEARCH');
      const q = (r.q.get('q') || '').trim();
      renderSearch(t, q);
    }
    else if (seg === 'history') { updateCrumb('记录', 'HISTORY'); renderHistory(t); }
    else if (seg === 'vip') {
      const vr = parseVipRoute(r.parts, r.q);
      const line = vipLineInfo(vr.lineId);
      if (vr.kind === 'search') {
        updateCrumb((line.name || '维密') + ' 搜索', 'PRIVATE SEARCH');
        renderVipSearch(t, vr.lineId, vr.q);
      } else {
        updateCrumb(line.name || '维密', 'PRIVATE ARCHIVE');
        renderVipBrowse(t, vr.lineId, vr.tid);
      }
    }
    else if (seg === 'detail') {
      if (isVipSource(r.parts[1])) updateCrumb('VIP 影片', 'PRIVATE ARCHIVE');
      else updateCrumb('影片', 'DETAIL');
      renderDetail(t, r.parts[1], r.parts[2]);
    }
    else { location.hash = '#/home'; }
    paintStatus();
  }
  function updateNav(seg, cat) {
    const NAV_CATS = ['movie', 'tv', 'anime', 'variety', 'short'];
    $$('[data-nav]').forEach((a) => {
      let on = false;
      if (a.dataset.nav === 'cat') on = seg === 'browse' && a.dataset.cat === cat;
      else on = a.dataset.nav === seg && seg !== 'browse';
      a.classList.toggle('is-on', on);
    });
    $$('.mobile-tabs [data-mnav]').forEach((a) => {
      const k = a.dataset.mnav;
      let on = false;
      if (k === 'home') on = seg === 'home';
      else if (k === 'browse') on = seg === 'browse';
      else if (k === 'vip') on = seg === 'vip' && vipAuthed();
      else on = k === seg;
      a.classList.toggle('is-on', on);
    });
    $$('.subbar-links a').forEach((a) => {
      const h = (a.getAttribute('href') || '').replace('#', '');
      let on;
      if (h === '/browse/all') on = seg === 'browse' && NAV_CATS.indexOf(cat) < 0;
      else on = ('/' + seg) === h;
      a.classList.toggle('is-on', on);
    });
  }
  function updateCrumb(main, sub) {
    const a = $('#crumbMain'), b = $('#crumbSub');
    if (a) a.textContent = main;
    if (b) b.textContent = sub;
    document.title = main + ' · 逍遥 XIAOYAO';
  }

  /* ---------------- events ---------------- */
  function bind() {
    window.addEventListener('hashchange', router);
    document.addEventListener('visibilitychange', vipHandleVisibility);
    window.addEventListener('pagehide', vipHandlePageHide);
    window.addEventListener('pageshow', vipHandlePageShow);

    const rocketDock = $('#rocketDock');
    const rocketFab = $('#rocketFab');
    if (rocketDock && rocketFab) {
      rocketFab.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = !rocketDock.classList.contains('is-open');
        rocketDock.classList.toggle('is-open', open);
        rocketFab.setAttribute('aria-expanded', open ? 'true' : 'false');
        rocketFab.setAttribute('aria-label', open ? '关闭快捷导航' : '打开快捷导航');
      });
      document.addEventListener('click', (e) => {
        if (rocketDock.classList.contains('is-open') && !e.target.closest('#rocketDock')) closeRocketDock();
      });
      rocketDock.querySelectorAll('[data-mnav]').forEach((el) => el.addEventListener('click', closeRocketDock));
    }

    const mobileTop = $('.mobile-tabs [data-mnav="top"]');
    if (mobileTop) mobileTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

    /* 回到顶部：顶栏滚出屏幕后出现（移动端已改为底部导航「向上」，不再显示悬浮按钮） */
    const toTop = $('#toTop');
    if (toTop) {
      const topH = () => {
        const tb = $('.topbar');
        return (tb ? tb.offsetHeight : 64) + 24;
      };
      const syncToTop = () => {
        const mobile = window.matchMedia && window.matchMedia('(max-width: 900px)').matches;
        toTop.classList.toggle('is-on', !mobile && window.scrollY > topH());
      };
      window.addEventListener('scroll', syncToTop, { passive: true });
      window.addEventListener('resize', syncToTop);
      toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
      setTimeout(syncToTop, 120);
      state.syncToTop = syncToTop;
    }

    $('#globalSearch').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = $('#globalSearchInput').value.trim();
      const vipCtx = inVipLocation() && vipAuthed();
      const vipLine = currentVipLineId();
      if (q) location.hash = vipCtx ? vipSearchHash(vipLine, q) : '#/search?q=' + encodeURIComponent(q);
      else location.hash = vipCtx ? vipSearchHash(vipLine, '') : '#/search';
    });
    $('#globalSearchInput').addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.target.value = ''; e.target.blur(); }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeRocketDock(); closeVipLineMenu(); }
      if (e.key === '/' && !e.target.matches('input,textarea')) {
        e.preventDefault();
        $('#globalSearchInput').focus();
      }
    });

    $('#sourcePill').addEventListener('click', (e) => { e.stopPropagation(); toggleSourceMenu(); });
    $('#railSource').addEventListener('click', (e) => { e.stopPropagation(); toggleSourceMenu(); });
    const avatarBtn = $('#avatarBtn');
    if (avatarBtn) avatarBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleAccountMenu(); });
    $('#logoutBtn').addEventListener('click', logout);
    $('#accountLogout').addEventListener('click', logout);

    $('#sourceMenu').addEventListener('click', (e) => {
      const b = e.target.closest('[data-source]');
      if (b) changeSource(b.dataset.source);
    });

    document.addEventListener('click', (e) => {
      const vipPill = e.target.closest('#vipLinePill');
      if (vipPill) {
        e.preventDefault();
        e.stopPropagation();
        toggleVipLineMenu();
        return;
      }
      const vipOpt = e.target.closest('[data-vip-line-option]');
      if (vipOpt) {
        e.preventDefault();
        changeVipLine(vipOpt.dataset.vipLineOption);
        return;
      }
      if (!e.target.closest('#sourceMenu, #sourcePill, #railSource')) toggleSourceMenu(false);
      if (!e.target.closest('#accountMenu, #avatarBtn')) closeAccountMenu();
      if (state.vipLineMenuOpen && !e.target.closest('#vipLineMenu')) closeVipLineMenu();
    });

    document.addEventListener('click', (e) => {
      const signinToggle = e.target.closest('[data-vip-signin-toggle]');
      if (signinToggle) {
        e.preventDefault();
        const form = $('#vipLoginForm');
        if (form) {
          form.hidden = !form.hidden;
          signinToggle.setAttribute('aria-expanded', form.hidden ? 'false' : 'true');
          signinToggle.textContent = form.hidden ? '签到' : '收起';
          if (!form.hidden) setTimeout(() => { const a = $('#vipAccount'); if (a) a.focus(); }, 60);
        }
        return;
      }
      const hdelEarly = e.target.closest('[data-history-del]');
      if (hdelEarly) {
        e.preventDefault(); e.stopPropagation();
        Store.removeHistory(hdelEarly.dataset.historyDel);
        renderHistory(state.token);
        return;
      }
      const play = e.target.closest('[data-play]');
      if (play) {
        e.preventDefault();
        const item = findItem(play.dataset.play);
        if (item) playItem(item);
        return;
      }
      const playKey = e.target.closest('[data-play-key]');
      if (playKey) {
        e.preventDefault();
        const d = state.detail;
        if (!d) return;
        const hist = Store.history().find((h) => h.key === d.item.key);
        // 用合并后的线路列表起播，否则「匹配其它线路」加进来的片源在播放器里看不到
        const item = { ...d.item, groups: d.groups };
        playItem(item, hist ? hist.groupIndex : 0, hist ? hist.epIndex : 0, hist ? hist.time : 0);
        return;
      }
      const resume = e.target.closest('[data-resume]');
      if (resume) {
        e.preventDefault();
        const key = resume.dataset.resume;
        const entry = Store.history().find((h) => h.key === key);
        const item = entry && entry.snapshot ? entry.snapshot : findItem(key);
        if (item && isVipSource(item.source) && !vipAuthed()) { location.hash = vipRouteBase(item.source); return; }
        if (item) playItem(item, Number(resume.dataset.g) || 0, Number(resume.dataset.e) || 0, Number(resume.dataset.time) || 0);
        return;
      }
      const heroDir = e.target.closest('[data-hero-dir]');
      if (heroDir) { setHero(state.hero + Number(heroDir.dataset.heroDir)); startHeroTimer($$('.hero-slide').length); return; }
      const heroDot = e.target.closest('[data-hero-dot]');
      if (heroDot) { setHero(Number(heroDot.dataset.heroDot)); startHeroTimer($$('.hero-slide').length); return; }
      const retry = e.target.closest('[data-retry]');
      if (retry) { router(); return; }
      const sources = e.target.closest('[data-open-sources]');
      if (sources) { toggleSourceMenu(true); return; }
      const more = e.target.closest('[data-loadmore]');
      if (more) {
        if (more.dataset.loadmore === 'browse') loadMoreBrowse(state.token);
        else if (more.dataset.loadmore === 'search') loadMoreSearch(state.token);
        else if (more.dataset.loadmore === 'vip') loadMoreVip(state.token);
        return;
      }
      const copy = e.target.closest('[data-copy]');
      if (copy) {
        navigator.clipboard.writeText(location.href).then(() => toast('链接已复制')).catch(() => toast('复制失败'));
        return;
      }
      const enrich = e.target.closest('[data-enrich]');
      if (enrich) { enrichDetail(state.token); return; }
      const groupTab = e.target.closest('[data-group-tab]');
      if (groupTab) { state.detail.active = Number(groupTab.dataset.groupTab); state.detail.range = 0; refreshDetailPlay(); return; }
      const range = e.target.closest('[data-range]');
      if (range) { state.detail.range = Number(range.dataset.range); refreshDetailPlay(); return; }
      const ep = e.target.closest('[data-ep]');
      if (ep) {
        const d = state.detail;
        if (!d) return;
        const groups = d.groups.map((g) => ({ ...g }));
        const item = { ...d.item, groups };
        playItem(item, d.active, Number(ep.dataset.ep), 0);
        return;
      }
      const descToggle = e.target.closest('[data-desc-toggle]');
      if (descToggle) {
        const wrap = $('.detail-desc-wrap');
        wrap.classList.toggle('is-open');
        descToggle.innerHTML = wrap.classList.contains('is-open') ? '收起简介 <span>－</span>' : '展开简介 <span>＋</span>';
        return;
      }
      const yr = e.target.closest('[data-year]');
      if (yr) {
        ensureBrowse().year = yr.dataset.year || '';
        loadBrowse(state.token);
        window.scrollTo({ top: 0, behavior: 'instant' });
        return;
      }
      const ar = e.target.closest('[data-area]');
      if (ar) {
        ensureBrowse().area = ar.dataset.area || '';
        loadBrowse(state.token);
        window.scrollTo({ top: 0, behavior: 'instant' });
        return;
      }
      const reset = e.target.closest('[data-reset-filter]');
      if (reset) {
        const b = ensureBrowse();
        b.sub = ''; b.year = ''; b.area = '';
        loadBrowse(state.token);
        window.scrollTo({ top: 0, behavior: 'instant' });
        return;
      }
      const clearRecent = e.target.closest('[data-clear-recent]');
      if (clearRecent) { Store.clearRecent(); renderSearch(state.token, ''); return; }
      const chip = e.target.closest('[data-search-chip]');
      if (chip) { location.hash = '#/search?q=' + encodeURIComponent(chip.dataset.searchChip); return; }
      const clearSearch = e.target.closest('[data-clear-search]');
      if (clearSearch) { location.hash = '#/search'; return; }
      const clearHistory = e.target.closest('[data-clear-history]');
      if (clearHistory) {
        Store.clearHistory();
        renderHistory(state.token);
        toast('观看记录已清空');
        return;
      }
    });

    // page search form (delegated submit)
    document.addEventListener('submit', (e) => {
      if (e.target.id === 'vipLoginForm') {
        e.preventDefault();
        vipHandleLogin(e.target);
        return;
      }
      if (e.target.id === 'vipSearchForm') {
        e.preventDefault();
        const input = $('#vipSearchInput');
        const q = input ? input.value.trim() : '';
        const lineId = e.target.dataset.line || 'vip';
        location.hash = vipSearchHash(lineId, q);
        return;
      }
      if (e.target.id === 'pageSearchForm') {
        e.preventDefault();
        const input = $('#pageSearchInput');
        const q = input ? input.value.trim() : '';
        if (q) location.hash = '#/search?q=' + encodeURIComponent(q);
        else location.hash = '#/search';
      }
    });

    // scroll row arrows if any (not used yet)
    document.addEventListener('click', (e) => {
      const sc = e.target.closest('[data-scroll]');
      if (!sc) return;
      const row = document.getElementById(sc.dataset.scrollTarget);
      if (row) row.scrollBy({ left: Number(sc.dataset.scroll) * 420, behavior: 'smooth' });
    });
  }

  function logout() {
    vipForgetSession();
    vipClearBackup();
    Api.vipClearCache();
    MJAuth.logout().finally(() => { location.replace('/'); });
  }

  function paintClock() {
    const el = $('#tbDate');
    if (!el) return;
    const d = new Date();
    const wd = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
    el.textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + wd;
  }

  /* 换肤后重渲染首页（仅新世代布局皮肤需要重建 DOM） */
  window.addEventListener('xy:skinchange', function () {
    const shell = $('#shell');
    if (!shell || !shell.classList.contains('is-ready')) return;
    const raw = (location.hash || '#/home').replace(/^#/, '');
    const seg = (raw.split('?')[0].split('/').filter(Boolean)[0] || 'home');
    if (seg === 'home') router();
  });

  /* ---------------- boot ---------------- */
  async function boot() {
    vipRestoreReloadSession();
    paintClock();
    setInterval(paintClock, 60e3);
    const ok = await MJAuth.hasSession();
    if (!ok) { location.replace('/?access=1'); return; }
    bind();
    const shell = $('#shell');
    if (shell) shell.classList.add('is-ready');
    const bootEl = $('#boot');
    if (bootEl) {
      setTimeout(() => {
        bootEl.classList.add('is-hidden');
        setTimeout(() => bootEl.remove(), 700);
      }, 260);
    }
    if (!location.hash) location.hash = '#/home';
    router();
    // 线路状态按需检测：默认只显示当前线路，避免启动时请求全部慢接口
  }

  boot();
})();
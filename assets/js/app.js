(function () {
  'use strict';

  const { SOURCES, SOURCE_MAP, CATEGORIES, CAT_MAP, MIGU_LIVE, LOCAL_LIVE, LIVE_SOURCES, Store, Api } = MJ;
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
    live: null,
    livePlayer: null,
    sourceMenuOpen: false,
    accountOpen: false,
  };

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

  MJ.imgFail = function (img) {
    const orig = img.getAttribute('data-orig');
    if (orig && img.dataset.fb !== '1') {
      img.dataset.fb = '1';
      img.src = Api.imgProxy(orig);
      return;
    }
    img.classList.add('is-dead');
    const box = img.closest('.img-box');
    if (box) box.classList.add('is-fallback');
  };

  function cssUrl(u) {
    return String(u || '').replace(/["\\\n\r]/g, encodeURIComponent);
  }
  function firstChar(name) { return String(name || '幕').trim().slice(0, 1); }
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
      <span class="img-ph">${esc(firstChar(item.name))}</span>
      ${pic ? `<img src="${esc(pic)}" data-orig="${esc(item.pic)}" alt="${esc(item.name)}" ${eager ? '' : 'loading="eager"'} decoding="async" referrerpolicy="no-referrer" onerror="MJ.imgFail(this)">` : ''}
    </div>`;
  }

  /* ---------------- cards ---------------- */
  function posterCard(item, opts) {
    const o = opts || {};
    const pic = Api.imgUrl(item.pic);
    const sub = [item.year, item.typeName].filter(Boolean).join(' · ');
    const hist = o.progress != null ? o.progress : null;
    const watched = Store.history().find((h) => h.key === item.key);
    return `<article class="pcard${o.extra ? ' ' + o.extra : ''}">
      <a class="pcard-media" href="#/detail/${item.source}/${item.id}" aria-label="${esc(item.name)}">
        <div class="img-box">
          <span class="img-ph">${esc(firstChar(item.name))}</span>
          ${pic ? `<img src="${esc(pic)}" data-orig="${esc(item.pic)}" alt="${esc(item.name)}" loading="eager" decoding="async" referrerpolicy="no-referrer" onerror="MJ.imgFail(this)">` : ''}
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
        <span class="img-ph">${esc(firstChar(item.name))}</span>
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
          <span class="img-ph">${esc(firstChar(item.name))}</span>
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
      // 优先用 data/home-<源>.json + counts.json 渲染首页，不依赖上游实时接口
      let sections = null;
      try {
        const [local, counts] = await Promise.all([Api.localHome(state.source), Api.localCounts()]);
        const sc = (counts && counts[state.source]) || {};
        sections = ORDER.map((k) => {
          const cat = CAT_MAP[k];
          const list = (local.cats[k] || []).filter((x) => x.pic).slice(0, 12);
          return { cat, list, total: Number(sc[k]) || 0, local: true };
        });
        if (!sections.some((sec) => sec.list.length)) sections = null;
      } catch (_) { sections = null; }
      // 静态数据缺失/为空时回退到原来的上游实时接口
      if (!sections) sections = await Promise.all(ORDER.map((k) => fetchSection(CAT_MAP[k])));
      if (t !== state.token) return;
      state.home = { items: sections.flatMap((x) => x.list) };
      renderHomeView(sections);
    } catch (e) {
      if (t !== state.token) return;
      view.innerHTML = errorView('线路暂时没有响应', '第三方接口可能正在维护，或当前网络无法访问。可以切换线路，或稍后重试。', 'home');
      paintStatus();
    }
  }

  // 首页单个分类区块：按配置里该主分类的 tid 列表聚合，取前 12 张有海报的
  async function fetchSection(cat) {
    const tids = tidsFor(cat);
    try {
      const data = tids.length > 1
        ? await Api.byTypes(state.source, tids, 1, {})
        : await Api.byType(state.source, tids[0] || 0, 1, {});
      const list = (data.items || []).filter((x) => x.pic).slice(0, 12);
      return { cat, list, total: Number(data.total) || 0 };
    } catch (_) {
      return { cat, list: [], total: 0 };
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

  function renderHomeView(sections) {
    const pool = sections.flatMap((x) => x.list);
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

  function appendHomeGrid(more) {
    const grid = $('#latestGrid');
    if (!grid) return;
    const html = more.slice(0, 18).map((x) => posterCard(x)).join('');
    grid.insertAdjacentHTML('beforeend', html);
    const btn = $('[data-loadmore="home"]');
    if (btn && more.length < 18) btn.textContent = '已加载全部';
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
        page: 0, pagecount: 1, items: [], total: 0, loading: false,
      };
    }
    return state.browse;
  }

  function subFor(cat, subKey) {
    return (cat.subs || []).find((x) => x.key === subKey) || null;
  }
  function tidsFor(cat, subKey) {
    const sub = subFor(cat, subKey);
    const ids = (sub ? sub.ids : cat.ids)[state.source] || [];
    return ids.map(Number).filter(Boolean);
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
        page: 0, pagecount: 1, items: [], total: 0, loading: false };
    }
    view.innerHTML = browseSkeleton();
    await loadBrowse(t);
  }

  /* 实际请求的类型 id：选了二级就只查二级，否则查该主分类下全部配置 tid */
  function queryTids(cat) {
    return tidsFor(cat, ensureBrowse().sub);
  }

  async function loadBrowse(t) {
    const b = ensureBrowse();
    const cat = CAT_MAP[b.cat] || CAT_MAP.all;
    const tids = queryTids(cat);
    const opts = { year: b.year, area: b.area, order: b.order };
    b.loading = true;
    try {
      let data;
      if (cat.key !== 'all' && !tids.length) {
        data = { items: [], page: 1, pagecount: 1, total: 0 };
      } else {
        // 无筛选、按最新排序时，首屏优先读 data/topcat/<源>/<分类>.json（最新 120 条 + 真实总数）
        let localOk = false;
        if (!b.year && !b.area && b.order !== 'hits') {
          try {
            const loc = await Api.localTopcat(state.source, cat.key, b.sub);
            data = {
              items: loc.items,
              page: 1,
              total: loc.total,
              pagecount: Math.max(1, Math.ceil((loc.total || loc.items.length) / 20)),
              local: true,
            };
            localOk = true;
          } catch (_) { localOk = false; }
        }
        if (!localOk) {
          data = tids.length > 1
            ? await Api.byTypes(state.source, tids, 1, opts)
            : await Api.byType(state.source, tids[0] || 0, 1, opts);
        }
      }
      if (t !== state.token) return;
      b.page = 1;
      b.pagecount = data.pagecount || 1;
      b.total = data.total || data.items.length;
      b.items = data.items || [];
      b.staticFirst = !!data.local;
      remember(b.items);
      renderBrowseView(cat, b);
      paintStatus();
    } catch (e) {
      if (t !== state.token) return;
      view.innerHTML = errorView('片库加载失败', '当前线路没有响应。切换线路或稍后重试。', 'browse');
      paintStatus();
    } finally {
      b.loading = false;
    }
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
        <div class="sort-tabs">
          <button type="button" data-order="time" class="${b.order === 'time' ? 'is-on' : ''}">最新</button>
          <button type="button" data-order="hits" class="${b.order === 'hits' ? 'is-on' : ''}">最热</button>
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
    const tids = queryTids(cat);
    const opts = { year: b.year, area: b.area, order: b.order };
    b.loading = true;
    const btn = $('[data-loadmore="browse"]');
    if (btn) { btn.disabled = true; btn.innerHTML = '正在加载…'; }
    try {
      const fetchPage = (pg) => (tids.length > 1
        ? Api.byTypes(state.source, tids, pg, opts)
        : Api.byType(state.source, tids[0] || 0, pg, opts));
      let add = [];
      if (b.staticFirst) {
        // 首屏来自 topcat 的全局最新 120 条：
        // - 单 tid 子分类：本地 120 条 ≈ 上游前 6 页，续页从第 7 页起取；
        // - 多 tid 合并分类：上游每页是各 tid 各自一段合并，前几页里仍可能有
        //   本地 120 条之外的条目，必须从第 1 页起逐页补，否则会漏片。
        const multi = tids.length > 1;
        let page = multi ? 1 : Math.max(2, Math.floor((b.items.length || 0) / 20) + 1);
        let last = null;
        for (let i = 0; i < 8; i++) {
          const d = await fetchPage(page);
          if (t !== state.token) return;
          last = d;
          const exist = new Set(b.items.map((x) => x.key));
          add = (d.items || []).filter((x) => !exist.has(x.key));
          b.page = page;
          b.pagecount = d.pagecount || b.pagecount;
          if (!multi) {
            // 上游页大小不是 20 时重新对齐，避免跨页漏片
            const per = Math.max(1, Math.round((d.total || 0) / Math.max(1, d.pagecount || 1)));
            const ideal = Math.max(2, Math.floor((b.items.length || 0) / per) + 1);
            if (page > ideal) { page = ideal; b.page = page; continue; }
          }
          if (add.length || page >= b.pagecount) break;
          page += 1;
        }
        if (!last) return;
        b.staticFirst = false;
      } else {
        const next = b.page + 1;
        const data = await fetchPage(next);
        if (t !== state.token) return;
        b.page = next;
        b.pagecount = data.pagecount || b.pagecount;
        const exist = new Set(b.items.map((x) => x.key));
        add = (data.items || []).filter((x) => !exist.has(x.key));
      }
      b.items = b.items.concat(add);
      remember(add);
      const grid = $('#browseGrid');
      if (grid) grid.insertAdjacentHTML('beforeend', add.map((x) => posterCard(x)).join(''));
      if (btn) {
        if (b.page >= b.pagecount) {
          $('.load-wrap').innerHTML = '<span class="end-note">— 已到达片库尽头 —</span>';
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
        <div class="search-note"><svg><use href="#i-spark"/></svg><p>先查片库目录，直接返回集数和线路数；没有收录或结果较少时，自动用在线接口补充，速度更快也更稳。</p></div>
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
      <div class="search-online" id="onlineSection" hidden>
        <div class="search-online-head"><b>在线接口补充</b><span id="onlineStatus"></span></div>
        <div class="poster-grid" id="onlineResults"></div>
      </div>
    </section>`;
  }

  function localSearchRow(it) {
    const src = SOURCE_MAP[it.source] || { id: it.source, short: it.source, color: '#999' };
    const cached = Api.getCached(it.source, it.id);
    const pic = cached && cached.pic ? Api.imgUrl(cached.pic) : '';
    const meta = [];
    if (it.year) meta.push(it.year);
    if (it.typeName) meta.push(it.typeName);
    if (it.episodes) meta.push(it.episodes + '集');
    if (it.lines) meta.push(it.lines + '条线路');
    return `<a class="s-row" href="#/detail/${esc(it.source)}/${esc(it.id)}" data-item-key="${esc(it.source + ':' + it.id)}">
      <span class="img-box s-poster">
        <span class="img-ph">${esc(firstChar(it.name))}</span>
        ${pic ? `<img src="${esc(pic)}" data-orig="${esc(cached.pic)}" alt="" loading="eager" decoding="async" referrerpolicy="no-referrer" onerror="MJ.imgFail(this)">` : ''}
      </span>
      <span class="s-row-dot" style="--c:${src.color}"></span>
      <span class="s-row-main"><b>${esc(it.name)}</b><small>${esc(meta.join(' · ') || '影片')}</small></span>
      <span class="s-row-src">${esc(src.short || it.source)}</span>
      <span class="s-row-go" aria-hidden="true">→</span>
    </a>`;
  }

  async function loadLocalPosters(t, s, only) {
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
      status.innerHTML = `目录服务暂时不可用，已切换在线接口查询${s.onlineFinished ? '' : '…'}`;
      return;
    }
    if (!s.local) {
      status.textContent = '正在搜索片库…';
      return;
    }
    if (s.local.total) {
      let text = `片库命中 ${num(s.local.total)} 部 · 已显示 ${num(s.local.items.length)} 部`;
      if (s.local.partial) text += ' · 结果较多，已按分类均匀抽样';
      if (s.onlineStarted && !s.onlineFinished) text += ' · 在线接口补充中…';
      status.innerHTML = `<span>${esc(text)}</span>${!s.onlineStarted ? ' <button type="button" class="s-supp-btn" data-online-supplement>在线接口补充</button>' : ''}`;
    } else {
      status.textContent = s.onlineDone < SOURCES.length
        ? `片库没有找到“${s.q}”，正在用在线接口补充查询…`
        : `片库没有找到“${s.q}”`;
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
        ? '<div class="s-local-empty">目录搜索失败，下面用在线接口继续查。</div>'
        : `<div class="s-local-empty">片库没有找到“${esc(s.q)}”${s.onlineStarted && !s.onlineFinished ? '，正在等待在线接口补充…' : ''}</div>`;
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

  function renderOnlineStatus(s) {
    const st = $('#onlineStatus');
    if (!st) return;
    const parts = SOURCES.map((src) => {
      const c = s.counts[src.id];
      let text = '查询中…';
      if (c === 'error') text = '超时';
      else if (c === 'unsupported') text = '无搜索';
      else if (typeof c === 'number') text = c + ' 条';
      return `<span class="search-src ${c === 'error' ? 'err' : typeof c === 'number' ? 'ok' : ''}"><i style="--c:${src.color}"></i>${src.short} <b>${text}</b></span>`;
    }).join('');
    let head = '正在查询在线接口…';
    if (s.onlineFinished) {
      head = s.onlineAll && s.onlineAll.length
        ? `补充 ${num(Api.mergeItems(s.onlineAll).length)} 部（已去重）`
        : '在线接口没有找到更多结果';
    }
    st.innerHTML = `<span class="s-online-note">${esc(head)}</span><span class="s-srcs">${parts}</span>`;
  }

  function startOnlineSupplement(t, s) {
    if (!s || s.onlineStarted) return;
    s.onlineStarted = true;
    s.onlineAll = [];
    s.onlineKeys = new Set();
    s.counts = {};
    s.onlineDone = 0;
    s.onlineFinished = false;
    const sec = $('#onlineSection');
    if (sec) sec.hidden = false;
    const grid = $('#onlineResults');
    if (grid) grid.innerHTML = Array.from({ length: 6 }).map(() => '<div class="sk-card"><div class="sk sk-poster"></div><div class="sk sk-line"></div></div>').join('');
    updateSearchStatus(s);
    renderOnlineStatus(s);
    Promise.resolve(Api.searchAll(s.q, (src, r) => {
      if (t !== state.token || state.search !== s) return;
      s.onlineDone += 1;
      if (r.error) { s.counts[src.id] = 'error'; renderOnlineStatus(s); return; }
      if (r.unsupported) { s.counts[src.id] = 'unsupported'; renderOnlineStatus(s); return; }
      const items = (r.items || []).filter((x) => x.name);
      s.counts[src.id] = items.length;
      remember(items);
      items.forEach((x) => {
        const key = Api.titleKey(x.name) + '|' + (x.year || '');
        if (s.localKeys.has(key)) return;
        if (!s.onlineKeys.has(key)) { s.onlineKeys.add(key); s.onlineAll.push(x); }
      });
      const merged = Api.mergeItems(s.onlineAll);
      const g = $('#onlineResults');
      if (g) g.innerHTML = merged.map((x) => posterCard(x)).join('');
      renderOnlineStatus(s);
    })).then(() => {
      if (t !== state.token || state.search !== s) return;
      finishOnlineSupplement(s);
    });
  }

  function finishOnlineSupplement(s) {
    if (!s || s.onlineFinished) return;
    s.onlineFinished = true;
    renderOnlineStatus(s);
    updateSearchStatus(s);
    if (s.local && s.local.total) return;
    if (s.onlineAll && s.onlineAll.length) return;
    const sec = $('#onlineSection');
    if (sec) sec.hidden = true;
    const box = $('#localResults');
    if (box) {
      box.innerHTML = `<div class="empty-state search-empty"><span>NO RESULT</span><h2>没有找到这部片</h2><p>片库和在线接口都没有结果，换一个关键词试试。</p><button type="button" data-clear-search>重新搜索</button></div>`;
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
      onlineStarted: false, onlineFinished: false, onlineAll: [], onlineKeys: new Set(),
      counts: {}, onlineDone: 0,
    };
    state.search = s;
    Store.addSearch(q);
    let resp = null;
    try {
      resp = await Api.localCatalogSearch(q, SEARCH_PAGE, 0);
    } catch (e) {
      if (t !== state.token || state.search !== s) return;
      s.localError = true;
    }
    if (t !== state.token || state.search !== s) return;
    if (resp && resp.ok) {
      const items = (resp.items || []).slice();
      s.local = {
        total: resp.total || 0,
        items,
        partial: !!resp.partial,
        hasMore: !!resp.hasMore,
        offset: (resp.offset || 0) + items.length,
        loading: false,
        errorMore: false,
      };
      items.forEach((it) => {
        s.localKeys.add(Api.titleKey(it.name) + '|' + (it.year || ''));
      });
    } else if (resp) {
      s.localError = true;
    }
    renderLocalSearch(s);
    loadLocalPosters(t, s);
    updateSearchStatus(s);
    if (!s.local || !s.local.total || s.local.total < 12) {
      startOnlineSupplement(t, s);
    }
  }

  /* ---------------- detail ---------------- */
  function detailSkeleton() {
    return `<section class="detail"><div class="detail-wrap">
      <div class="detail-grid"><div class="sk sk-detail-poster"></div><div class="detail-main"><div class="sk sk-kicker"></div><div class="sk sk-title"></div><div class="sk sk-line"></div><div class="sk sk-line short"></div></div></div>
    </div></section>`;
  }

  async function renderDetail(t, sourceId, id) {
    if (!SOURCE_MAP[sourceId]) { view.innerHTML = errorView('找不到这部片', '链接可能已经失效。', 'home'); return; }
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
          view.innerHTML = errorView('影片详情加载失败', '当前线路没有响应，或这部片已被移除。', 'back');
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
    };
    renderDetailView(item);
    autoEnrich(t);
  }

  // 自动匹配其它线路（多线路选集）
  function autoEnrich(t) {
    const d = state.detail;
    if (!d || d.autoEnriched) return;
    d.autoEnriched = true;
    setTimeout(() => enrichDetail(t, true), 80);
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
        <div class="detail-topbar"><a class="detail-back" href="#/home"><svg><use href="#i-arrow-left"/></svg><span>返回</span></a></div>
        <div class="detail-grid">
          <div class="detail-poster">${imgBox(item, true)}<span class="detail-poster-note">${esc(item.remarks || 'XIAOYAO ARCHIVE')}</span></div>
          <div class="detail-main">
            <div class="detail-kicker"><span>XIAOYAO ARCHIVE</span><span>${esc(item.typeName || '影片')}</span></div>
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
          return `<button type="button" data-group-tab="${i}" class="${i === d.active ? 'is-on' : ''}"><span>${esc(label)}</span><small>共 ${x.episodes.length} 集</small></button>`;
        }).join('')}
      </div>
      ${ranges.length > 1 ? `<div class="range-tabs">${ranges.map((r, i) => `<button type="button" data-range="${i}" class="${i === d.range ? 'is-on' : ''}">${r.start + 1}–${r.end}</button>`).join('')}</div>` : ''}
      <div class="ep-grid">
        ${eps.map((ep, i) => {
          const idx = range.start + i;
          const active = hist && hist.groupIndex === d.active && hist.epIndex === idx;
          return `<button type="button" class="ep-btn${active ? ' is-watched' : ''}" data-ep="${idx}" title="${esc(ep.name)}"><span>${esc(ep.name)}</span>${active ? '<i>继续</i>' : ''}</button>`;
        }).join('')}
      </div>
      <p class="play-note"><svg><use href="#i-info"/></svg> 若当前线路播放失败，可点击「匹配其它线路」查找备用片源。</p>`;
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
    // 先用本会话本地已加载的条目直接匹配（零请求），其余线路再并发查询
    const localMatched = new Set();
    Api.allCached().forEach((x) => {
      if (x.source === d.item.source || !x.groups || !x.groups.length) return;
      if (!sameTitle(x)) return;
      const meta = SOURCE_MAP[x.source] || { id: x.source, name: x.sourceName || x.source };
      addGroups(meta, x);
      localMatched.add(x.source);
    });
    if (added) refreshDetailPlay();
    const targets = SOURCES.filter((src) => src.id !== d.item.source && src.search !== false && !localMatched.has(src.id));
    await Promise.allSettled(targets.map(async (src) => {
      try {
        const r = await Api.search(src.id, d.item.name, 1);
        const match = (r.items || []).find(sameTitle);
        if (!match) return;
        let full = match;
        if (!full.groups || !full.groups.length) full = await Api.detail(src.id, match.id);
        addGroups(src, full);
      } catch (_) {}
    }));
    d.enriching = false;
    if (t !== state.token || !state.detail) return;
    if (added) {
      refreshDetailPlay();
      const playBtn = $('[data-play-key]');
      if (playBtn) playBtn.disabled = false;
      toast((silent ? '已自动匹配 ' : '已找到 ') + added + ' 条线路', '选集上方可直接切换');
    } else if (!silent) {
      if (btn) { btn.disabled = false; btn.querySelector('span').textContent = '匹配其它线路'; }
      toast('没有找到其它线路', '当前片源可能只在一条线路上有');
    }
  }

  /* ---------------- history ---------------- */
  function renderHistory(t) {
    const list = Store.history();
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
            <div class="hrow-img img-box"><span class="img-ph">${esc(firstChar(item.name))}</span>${pic ? `<img src="${esc(pic)}" data-orig="${esc(item.pic)}" alt="${esc(item.name)}" loading="eager" referrerpolicy="no-referrer" onerror="MJ.imgFail(this)">` : ''}</div>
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

  /* ---------------- live tv ---------------- */
  const liveCache = new Map();
  const LIVE_GROUP_ORDER = ['央视频道', '央视高清', '央视备用', '卫视频道', '卫视高清', '卫视备用', '地方频道', '数字频道', '电影频道', '儿童频道'];

  function guessLiveGroup(name) {
    const s = String(name || '');
    if (/CCTV|CGTN|CETV|央视/i.test(s)) return '央视频道';
    if (/卫视|TVB|凤凰|翡翠|明珠|本港|澳视/i.test(s)) return '卫视频道';
    if (/广播|radio|FM\b/i.test(s)) return '电台广播';
    return '其他频道';
  }

  function parseLiveAttrs(line) {
    const attrs = {};
    const re = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
    let m;
    while ((m = re.exec(line))) attrs[m[1]] = m[2];
    return attrs;
  }

  function parseLiveTitle(line) {
    let quote = '';
    let cut = -1;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quote) { if (ch === quote) quote = ''; continue; }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === ',') { cut = i; break; }
    }
    return cut > -1 ? line.slice(cut + 1).trim() : '';
  }

  function sortLiveGroups(entries) {
    return entries.sort((a, b) => {
      const ai = LIVE_GROUP_ORDER.indexOf(a.name);
      const bi = LIVE_GROUP_ORDER.indexOf(b.name);
      if (ai > -1 || bi > -1) return (ai > -1 ? ai : 999) - (bi > -1 ? bi : 999);
      return b.count - a.count;
    });
  }

  function cleanLiveGroup(g) {
    return String(g || '').replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  }

  function parseLiveM3u(text) {
    const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
    const items = [];
    const itemMap = new Map();
    let cur = null;
    lines.forEach((raw) => {
      const line = raw.trim();
      if (!line) return;
      if (line.startsWith('#EXTINF')) {
        const attrs = parseLiveAttrs(line);
        const title = parseLiveTitle(line) || attrs['tvg-name'] || '未命名频道';
        cur = {
          name: title.replace(/\s+/g, ' ').trim().slice(0, 80),
          group: cleanLiveGroup(attrs['group-title']),
          logo: attrs['tvg-logo'] || '',
        };
        return;
      }
      if (line.startsWith('#')) return;
      if (!cur) return;
      if (/^https?:\/\//i.test(line)) {
        const group = cur.group || guessLiveGroup(cur.name);
        // 某些优选源会把「更新时间」伪造成一个频道条目，跳过它
        if (group !== '更新时间' && !/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(cur.name)) {
          const key = group + '|' + cur.name;
          let item = itemMap.get(key);
          if (!item) {
            item = {
              name: cur.name,
              group,
              logo: /^https?:\/\//i.test(cur.logo) ? cur.logo : '',
              urls: [],
            };
            itemMap.set(key, item);
            items.push(item);
          }
          if (!item.urls.includes(line)) item.urls.push(line);
          if (!item.logo && /^https?:\/\//i.test(cur.logo)) item.logo = cur.logo;
        }
      }
      cur = null;
    });
    const counts = new Map();
    items.forEach((x) => counts.set(x.group, (counts.get(x.group) || 0) + 1));
    const groups = sortLiveGroups([...counts.entries()].map(([name, count]) => ({ name, count })));
    return { items, groups };
  }

  async function fetchLiveText(src, force) {
    let firstErr = null;
    try {
      const proxy = Api.proxyUrl(src.url) + (force ? '&_=' + Date.now() : '');
      const r = await fetch(proxy, { credentials: 'same-origin', headers: { accept: '*/*' } });
      if (r.status === 401) { location.replace('/?access=1'); throw new Error('登录已过期'); }
      if (r.ok) return await r.text();
      firstErr = new Error('HTTP ' + r.status);
    } catch (e) { firstErr = e; }
    try {
      const r = await fetch(src.url + (force ? '?_=' + Date.now() : ''), { headers: { accept: '*/*' } });
      if (r.ok) return await r.text();
      throw new Error('HTTP ' + r.status);
    } catch (e) { throw firstErr || e; }
  }

  function liveProxyUrl(url) {
    const binary = /\.(ts|m4s|mp4|m4v|aac|vtt|srt|jpg|jpeg|png|webp|gif|avif|svg|ico)(\?|$)/i.test(url);
    return binary ? Api.proxyUrl(url) : '/api/proxy?live=1&u=' + encodeURIComponent(url);
  }

  function miguGroups() { return (MIGU_LIVE && MIGU_LIVE.groups) || []; }
  function miguGroup(id) { return miguGroups().find((g) => g.id === id) || miguGroups()[0]; }
  function miguChannel(group, id) { return (group.channels || []).find((c) => c[0] === id) || group.channels[0]; }
  function miguUrl(id) { return MIGU_LIVE.base + encodeURIComponent(id) + MIGU_LIVE.query; }
  function miguSelection() {
    const saved = Store.read(MJ.KEYS.miguLive, null);
    const group = miguGroup(saved && saved.group);
    if (!group || !group.channels || !group.channels.length) return null;
    const ch = miguChannel(group, saved && saved.id);
    return { group: group.id, id: ch[0], name: ch[1] };
  }
  function miguChannelChipsHtml(group, activeId) {
    return group.channels.map((c) => `<button type="button" class="migu-ch${c[0] === activeId ? ' is-on' : ''}" data-migu-channel="${esc(c[0])}" role="tab" aria-selected="${c[0] === activeId}">${esc(c[1])}</button>`).join('');
  }
  function miguLiveHtml() {
    const sel = miguSelection();
    if (!sel) return '';
    const group = miguGroup(sel.group);
    const ch = miguChannel(group, sel.id);
    const url = miguUrl(ch[0]);
    return `<section class="migu-live" id="miguLive">
      <div class="migu-live-top">
        <div class="migu-live-title"><span class="migu-live-k">MIGU LIVE</span><h2>咪咕电视直播</h2></div>
        <span class="migu-live-note">官方直播画面 · 只截取播放器</span>
      </div>
      <div class="migu-groups" role="tablist" aria-label="直播频道分类">
        ${miguGroups().map((g) => `<button type="button" class="migu-group${g.id === group.id ? ' is-on' : ''}" data-migu-group="${esc(g.id)}" role="tab" aria-selected="${g.id === group.id}">${esc(g.name)}</button>`).join('')}
      </div>
      <div class="migu-frame">
        <div class="migu-loading" id="miguLoading"><i></i><span>正在加载 ${esc(ch[1])} 直播画面…</span></div>
        <iframe id="miguFrame" class="migu-iframe" src="${esc(url)}" title="咪咕视频 ${esc(ch[1])} 直播" loading="eager" scrolling="no" allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowfullscreen referrerpolicy="no-referrer"></iframe>
      </div>
      <div class="migu-now">
        <span class="migu-live-badge"><i></i>LIVE</span>
        <b id="miguNowName">${esc(ch[1])}</b>
        <span class="migu-now-tip">点画面中间的播放键开播（30 秒广告后进直播）</span>
        <button class="migu-reload" type="button" data-migu-reload title="重新加载咪咕播放器"><svg><use href="#i-refresh"/></svg><span>刷新</span></button>
        <a class="migu-open" id="miguOpenLink" href="${esc(url)}" target="_blank" rel="noopener noreferrer">咪咕原页 ↗</a>
      </div>
      <div class="migu-channels" id="miguChannels" role="tablist" aria-label="${esc(group.name)}频道">${miguChannelChipsHtml(group, ch[0])}</div>
    </section>`;
  }
  function bindMiguFrame() {
    const f = $('#miguFrame');
    if (!f) return;
    f.addEventListener('load', () => {
      const ld = $('#miguLoading');
      if (ld) ld.classList.add('is-off');
    });
  }
  function selectMiguChannel(groupId, channelId) {
    const group = miguGroup(groupId);
    if (!group || !group.channels || !group.channels.length) return;
    const ch = miguChannel(group, channelId);
    const url = miguUrl(ch[0]);
    Store.write(MJ.KEYS.miguLive, { group: group.id, id: ch[0] });
    const frame = $('#miguFrame');
    if (frame) { frame.src = url; frame.title = '咪咕视频 ' + ch[1] + ' 直播'; }
    const loading = $('#miguLoading');
    if (loading) {
      loading.classList.remove('is-off');
      const sp = loading.querySelector('span');
      if (sp) sp.textContent = '正在加载 ' + ch[1] + ' 直播画面…';
    }
    const open = $('#miguOpenLink');
    if (open) open.href = url;
    const now = $('#miguNowName');
    if (now) now.textContent = ch[1];
    $$('#miguLive [data-migu-group]').forEach((b) => {
      const on = b.dataset.miguGroup === group.id;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const box = $('#miguChannels');
    if (box) {
      box.innerHTML = miguChannelChipsHtml(group, ch[0]);
      box.setAttribute('aria-label', group.name + '频道');
    }
  }

  function localIsMobile() { return !!(window.matchMedia && window.matchMedia('(max-width: 900px)').matches); }
  function localChannels() {
    const all = (LOCAL_LIVE && LOCAL_LIVE.channels) || [];
    return localIsMobile() ? all.filter((c) => c && c.m) : all.filter((c) => c && c.d);
  }
  function localChannel(id) { return localChannels().find((c) => c.id === id) || null; }
  function localSelection() {
    const saved = Store.read(MJ.KEYS.localLive, null);
    return saved && saved.id ? localChannel(saved.id) : null;
  }
  function localCrop(ch) { return localIsMobile() && ch.m ? ch.m : ch.d; }
  function localUrl(ch) { return localIsMobile() && ch.mobileUrl ? ch.mobileUrl : ch.url; }
  function localChannelChipsHtml(activeId) {
    return localChannels().map((c) => `<button type="button" class="migu-ch${c.id === activeId ? ' is-on' : ''}" data-local-channel="${esc(c.id)}" role="tab" aria-selected="${c.id === activeId}">${esc(c.name)}</button>`).join('');
  }
  function localLiveHtml() {
    const list = localChannels();
    const sel = localSelection();
    const url = sel ? localUrl(sel) : '';
    return `<section class="migu-live local-live" id="localLive">
      <div class="migu-live-top">
        <div class="migu-live-title"><span class="migu-live-k">LOCAL LIVE</span><h2>官方地方台</h2></div>
        <span class="migu-live-note">${num(list.length)} 路官网画面 · 已筛稳定源</span>
      </div>
      <div class="local-frame${sel ? '' : ' is-empty'}" id="localFrameWrap">
        <div class="local-empty" id="localEmpty"${sel ? ' hidden' : ''}>选择一个官方地方台频道开始播放</div>
        <iframe id="localFrame" data-channel="${sel ? esc(sel.id) : ''}"${sel ? ` src="${esc(url)}"` : ''} title="${sel ? esc('官方地方台 ' + sel.name + ' 直播') : '官方地方台直播'}" allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowfullscreen scrolling="no"></iframe>
      </div>
      <div class="migu-now" id="localNow"${sel ? '' : ' hidden'}>
        <span class="migu-live-badge"><i></i>LIVE</span>
        <b id="localNowName">${sel ? esc(sel.name) : ''}</b>
        <span class="migu-now-tip">官网直播画面</span>
        <a class="migu-open" id="localOpenLink" href="${sel ? esc(url) : '#'}" target="_blank" rel="noopener noreferrer">官网原页 ↗</a>
      </div>
      <div class="migu-channels" id="localChannels" role="tablist" aria-label="官方地方台频道">${localChannelChipsHtml(sel && sel.id)}</div>
    </section>`;
  }
  function layoutLocalFrame() {
    const wrap = $('#localFrameWrap');
    const frame = $('#localFrame');
    const sel = localSelection();
    if (!wrap || !frame || !sel) return;
    const crop = localCrop(sel);
    const width = wrap.clientWidth;
    if (!crop || !width) return;
    const scale = width / crop.w;
    const vw = localIsMobile() && sel.mvw ? sel.mvw : sel.vw;
    const vh = localIsMobile() && sel.mvh ? sel.mvh : sel.vh;
    wrap.style.aspectRatio = crop.w + ' / ' + crop.h;
    frame.style.width = vw + 'px';
    frame.style.height = vh + 'px';
    frame.style.transform = `scale(${scale}) translate(${-crop.x}px, ${-crop.y}px)`;
  }
  function selectLocalChannel(id) {
    const ch = localChannel(id);
    if (!ch) return;
    Store.write(MJ.KEYS.localLive, { id: ch.id });
    const wrap = $('#localFrameWrap');
    const frame = $('#localFrame');
    if (!wrap || !frame) return;
    const url = localUrl(ch);
    if (frame.dataset.channel !== ch.id) {
      frame.src = url;
      frame.dataset.channel = ch.id;
      frame.title = '官方地方台 ' + ch.name + ' 直播';
    }
    wrap.classList.remove('is-empty');
    const empty = $('#localEmpty');
    if (empty) empty.hidden = true;
    const now = $('#localNow');
    if (now) now.hidden = false;
    const name = $('#localNowName');
    if (name) name.textContent = ch.name;
    const link = $('#localOpenLink');
    if (link) link.href = url;
    const box = $('#localChannels');
    if (box) box.innerHTML = localChannelChipsHtml(ch.id);
    layoutLocalFrame();
  }

  function liveSourceGridHtml(activeId) {
    return LIVE_SOURCES.map((s) => {
      const c = liveCache.get(s.id);
      return `<button class="live-src${s.id === activeId ? ' is-on' : ''}" type="button" data-live-source="${s.id}" style="--c:${s.color}">
        <i class="live-src-dot"></i>
        <span class="live-src-main"><b>${esc(s.name)}</b><small>${esc(s.note)}</small></span>
        <em>${c ? num(c.items.length) + ' 频道' : esc(s.en)}</em>
      </button>`;
    }).join('');
  }

  function liveGridSkeleton() {
    return `<div class="live-grid">${Array.from({ length: 12 }).map(() => `<div class="live-sk"><i></i><span><b></b><em></em></span></div>`).join('')}</div>`;
  }

  function liveTabId() {
    const saved = Store.read(MJ.KEYS.liveTab, 'migu');
    if (saved === 'local' && localChannels().length) return 'local';
    return 'migu';
  }

  function livePanelHtml(tab) {
    return tab === 'local' ? localLiveHtml() : miguLiveHtml();
  }

  function liveTabsHtml(active) {
    const miguCount = miguGroups().reduce((n, g) => n + (g.channels ? g.channels.length : 0), 0);
    const localCount = localChannels().length;
    return `<div class="live-tabs" role="tablist" aria-label="电视直播切换">
      <button type="button" class="live-tab${active === 'migu' ? ' is-on' : ''}" data-live-tab="migu" role="tab" aria-selected="${active === 'migu'}">
        <span>咪咕电视直播</span><small>${num(miguCount)} 频道</small>
      </button>
      <button type="button" class="live-tab${active === 'local' ? ' is-on' : ''}" data-live-tab="local" role="tab" aria-selected="${active === 'local'}">
        <span>官方地方台</span><small>${num(localCount)} 路画面</small>
      </button>
    </div>`;
  }

  function unloadLiveFrames() {
    ['#miguFrame', '#localFrame'].forEach((sel) => {
      const f = $(sel);
      if (!f) return;
      try { f.src = 'about:blank'; } catch (_) {}
    });
  }

  function switchLiveTab(tab) {
    const next = tab === 'local' && localChannels().length ? 'local' : 'migu';
    const cur = liveTabId();
    if (next === cur && $('#livePanel')) return;
    Store.write(MJ.KEYS.liveTab, next);
    unloadLiveFrames();
    const panel = $('#livePanel');
    if (panel) panel.innerHTML = livePanelHtml(next);
    $$('[data-live-tab]').forEach((b) => {
      const on = b.dataset.liveTab === next;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (next === 'local') layoutLocalFrame();
    else if (next === 'migu') bindMiguFrame();
  }

  function livePageHtml() {
    const miguCount = miguGroups().reduce((n, g) => n + (g.channels ? g.channels.length : 0), 0);
    const localCount = localChannels().length;
    const active = liveTabId();
    return `<section class="live-page">
      <div class="page-head">
        <div class="page-kicker"><span>LIVE TV / 直播</span><span>MIGU + LOCAL</span></div>
        <div class="page-title-row"><h1>电视<em>直播</em></h1><p id="liveMeta">${num(miguCount)} 个咪咕频道 · ${num(localCount)} 路官方地方台</p></div>
      </div>
      ${liveTabsHtml(active)}
      <div class="live-panel" id="livePanel">${livePanelHtml(active)}</div>
    </section>`;
  }

  function renderLive() {
    state.live = null;
    view.innerHTML = livePageHtml();
    if (liveTabId() === 'local') layoutLocalFrame();
    else bindMiguFrame();
  }

  async function loadLiveSource(t, sourceId, force) {
    const src = LIVE_SOURCES.find((x) => x.id === sourceId) || LIVE_SOURCES[0];
    if (!state.live || state.live.sourceId !== src.id) return;
    state.live.loading = true;
    state.live.error = '';
    if (force) {
      liveCache.delete(src.id);
      const wrap = $('#liveGridWrap');
      if (wrap) wrap.innerHTML = liveGridSkeleton();
      const meta = $('#liveMeta');
      if (meta) meta.textContent = '正在刷新备用直播源…';
    }
    try {
      let data = liveCache.get(src.id);
      if (!data) {
        const text = await fetchLiveText(src, force);
        data = parseLiveM3u(text);
        if (!data.items.length) throw new Error('直播源里没有可用频道');
        data.loadedAt = Date.now();
        liveCache.set(src.id, data);
      }
      if (t !== state.token || !state.live || state.live.sourceId !== src.id) return;
      state.live.data = data;
      state.live.loading = false;
      state.live.group = 'all';
      state.live.limit = 120;
      renderLiveBody();
    } catch (e) {
      if (t !== state.token || !state.live || state.live.sourceId !== src.id) return;
      state.live.loading = false;
      state.live.error = String(e && e.message || e);
      const meta = $('#liveMeta');
      if (meta) meta.textContent = '备用直播源读取失败';
      const wrap = $('#liveGridWrap');
      if (wrap) wrap.innerHTML = `<div class="live-error"><span>SOURCE OFFLINE</span><h2>备用直播源暂时读取失败</h2><p>${esc(state.live.error)} · 上方咪咕直播不受影响，也可重新加载或切换其它 M3U 源。</p><button class="btn btn-primary" type="button" data-live-retry>重新加载</button></div>`;
    }
  }

  function liveCardHtml(ch, i) {
    const logo = ch.logo ? Api.imgUrl(ch.logo) : '';
    const n = ch.urls ? ch.urls.length : 0;
    return `<button class="live-card" type="button" data-live-channel="${i}">
      <span class="live-logo"><b>${esc(firstChar(ch.name))}</b>${logo ? `<img src="${esc(logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display='none'">` : ''}</span>
      <span class="live-card-main"><b>${esc(ch.name)}</b><small>${esc(ch.group)}</small></span>
      ${n > 1 ? `<em class="live-alt" title="该频道有 ${n} 条可用线路">${n} 路</em>` : ''}
      <span class="live-play"><svg><use href="#i-play"/></svg></span>
    </button>`;
  }

  function renderLiveBody() {
    const live = state.live;
    if (!live || !live.data) return;
    const data = live.data;
    const src = LIVE_SOURCES.find((x) => x.id === live.sourceId) || LIVE_SOURCES[0];
    const srcGrid = $('#liveSrcGrid');
    if (srcGrid) srcGrid.innerHTML = liveSourceGridHtml(src.id);
    const meta = $('#liveMeta');
    const miguCount = miguGroups().reduce((n, g) => n + (g.channels ? g.channels.length : 0), 0);
    if (meta) meta.textContent = `咪咕 ${num(miguCount)} 频道 + 备用源 ${num(data.items.length)} 个频道 · ${src.name}`;
    const q = String(live.query || '').trim().toLowerCase();
    const byQuery = data.items.filter((x) => !q || x.name.toLowerCase().includes(q) || x.group.toLowerCase().includes(q));
    const counts = new Map();
    byQuery.forEach((x) => counts.set(x.group, (counts.get(x.group) || 0) + 1));
    const groups = sortLiveGroups([...counts.entries()].map(([name, count]) => ({ name, count })));
    const groupBar = $('#liveGroupBar');
    if (groupBar) {
      groupBar.innerHTML = `<button type="button" class="live-chip${live.group === 'all' ? ' is-on' : ''}" data-live-group="all">全部 <em>${num(byQuery.length)}</em></button>` +
        groups.map((g) => `<button type="button" class="live-chip${live.group === g.name ? ' is-on' : ''}" data-live-group="${esc(g.name)}">${esc(g.name)} <em>${num(g.count)}</em></button>`).join('');
    }
    const list = byQuery.filter((x) => live.group === 'all' || x.group === live.group);
    live.viewList = list;
    const wrap = $('#liveGridWrap');
    if (!wrap) return;
    if (!list.length) {
      wrap.innerHTML = `<div class="live-empty"><span>NO CHANNEL</span><h2>没有找到匹配的频道</h2><p>换个关键词，或者切换分类 / 直播源试试。</p><button type="button" class="btn btn-ghost" data-live-clearfilter>清空筛选</button></div>`;
      return;
    }
    const shown = list.slice(0, live.limit);
    wrap.innerHTML = `<div class="live-count">当前显示 <b>${num(shown.length)}</b> / ${num(list.length)} 个频道${live.group !== 'all' ? ' · ' + esc(live.group) : ''}</div>
      <div class="live-grid">${shown.map((ch, i) => liveCardHtml(ch, i)).join('')}</div>
      ${list.length > shown.length ? `<div class="live-more-wrap"><button type="button" class="btn btn-ghost" data-live-more>加载更多频道 <span>↓</span></button></div>` : ''}`;
  }

  function syncLiveModeBtn(lp) {
    const top = lp.root.querySelector('.lp-top [data-lp="toggle"]');
    if (top) {
      top.textContent = lp.usingProxy ? '代理' : '直连';
      top.classList.toggle('is-on', lp.usingProxy);
      top.title = lp.usingProxy ? '当前通过本站代理播放，点击切回直连' : '当前直连播放，点击切换代理';
    }
    const errBtn = lp.root.querySelector('.lp-error [data-lp="toggle"]');
    if (errBtn) errBtn.textContent = lp.usingProxy ? '切换直连' : '切换代理';
  }

  function destroyLiveHls(lp) {
    if (!lp) return;
    clearTimeout(lp.watchdog);
    lp.watchdog = 0;
    if (lp.nativeCleanup) { try { lp.nativeCleanup(); } catch (_) {} lp.nativeCleanup = null; }
    if (lp.hls) { try { lp.hls.destroy(); } catch (_) {} lp.hls = null; }
  }

  function liveError(lp, msg) {
    if (state.livePlayer !== lp) return;
    destroyLiveHls(lp);
    lp.root.classList.remove('is-loading');
    lp.root.classList.add('is-error');
    const em = lp.root.querySelector('.lp-error-msg');
    if (em) em.textContent = msg || '可能已失效或被网络限制';
    syncLiveModeBtn(lp);
  }

  async function playLiveStream(lp, useProxy) {
    if (state.livePlayer !== lp) return;
    destroyLiveHls(lp);
    lp.usingProxy = !!useProxy || /^http:\/\//i.test(lp.url);
    syncLiveModeBtn(lp);
    const video = lp.video;
    try { video.pause(); } catch (_) {}
    video.removeAttribute('src');
    try { video.load(); } catch (_) {}
    lp.root.classList.remove('is-error');
    lp.root.classList.add('is-loading');
    const st = lp.root.querySelector('.lp-status span');
    if (st) st.textContent = lp.usingProxy ? '正在通过代理连接直播源…' : '正在连接直播源…';
    const target = lp.usingProxy ? liveProxyUrl(lp.url) : lp.url;
    let done = false;
    const ok = () => {
      if (state.livePlayer !== lp || done) return;
      done = true;
      clearTimeout(lp.watchdog);
      lp.root.classList.remove('is-loading', 'is-error');
      video.play().catch(() => {});
    };
    const fail = () => {
      if (state.livePlayer !== lp || done) return;
      if (!lp.usingProxy) { playLiveStream(lp, true); return; }
      liveError(lp, '直播流加载失败，可重试或切换模式');
    };
    lp.watchdog = setTimeout(() => { if (state.livePlayer === lp && !done) fail(); }, 15000);
    const isHls = /m3u8/i.test(lp.url) || !/\.(mp4|webm|flv)(\?|$)/i.test(lp.url);
    if (isHls) {
      try { await MJ.loadHls(); } catch (_) { if (state.livePlayer === lp && !done) liveError(lp, '播放内核加载失败'); return; }
      if (state.livePlayer !== lp) return;
      const Hls = window.Hls;
      if (Hls && Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true, lowLatencyMode: false, backBufferLength: 30,
          maxBufferLength: 20, maxMaxBufferLength: 40,
          manifestLoadingTimeOut: 15000, levelLoadingTimeOut: 15000, fragLoadingTimeOut: 20000,
        });
        lp.hls = hls;
        let parsed = false;
        hls.on(Hls.Events.MANIFEST_PARSED, () => { if (lp.hls === hls) { parsed = true; ok(); } });
        hls.on(Hls.Events.ERROR, (ev, d) => {
          if (!d || !d.fatal || lp.hls !== hls) return;
          if (!parsed && !lp.usingProxy) { playLiveStream(lp, true); return; }
          if (state.livePlayer === lp) liveError(lp, '直播流加载失败，可重试或切换模式');
        });
        hls.loadSource(target);
        hls.attachMedia(video);
        return;
      }
    }
    const onMeta = () => { video.removeEventListener('loadedmetadata', onMeta); ok(); };
    const onErr = () => { video.removeEventListener('error', onErr); fail(); };
    video.addEventListener('loadedmetadata', onMeta);
    video.addEventListener('error', onErr);
    lp.nativeCleanup = () => {
      video.removeEventListener('loadedmetadata', onMeta);
      video.removeEventListener('error', onErr);
    };
    video.src = target;
    video.play().catch(() => {});
  }

  function closeLivePlayer() {
    const lp = state.livePlayer;
    if (!lp) return;
    state.livePlayer = null;
    destroyLiveHls(lp);
    try { lp.video.pause(); } catch (_) {}
    try { lp.video.removeAttribute('src'); lp.video.load(); } catch (_) {}
    if (lp.root) lp.root.remove();
    if (lp.keyHandler) document.removeEventListener('keydown', lp.keyHandler);
    document.body.classList.remove('is-live-playing');
  }

  function openLivePlayer(channel, src) {
    const urls = ((channel && channel.urls && channel.urls.length) ? channel.urls : [channel && channel.url]).filter(Boolean);
    if (!urls.length) return;
    closeLivePlayer();
    const multi = urls.length > 1;
    const root = document.createElement('div');
    root.id = 'livePlayerRoot';
    root.className = 'lp-root';
    root.innerHTML = `<div class="lp-top">
        <button type="button" class="pl-icon pl-back" data-lp="close" aria-label="关闭直播"><svg><use href="#i-arrow-left"/></svg><span>返回</span></button>
        <div class="pl-heading"><h2>${esc(channel.name)}</h2><p><span class="pl-src">${esc(src.name)}</span><span> · ${esc(channel.group)}</span></p></div>
        <div class="lp-actions">
          ${multi ? `<button type="button" class="lp-mode lp-switch" data-lp="next" title="切换该频道的备用直播线路">换源 1/${urls.length}</button>` : ''}
          <button type="button" class="lp-mode" data-lp="toggle">直连</button>
          <button type="button" class="lp-mode" data-lp="retry">重试</button>
          <button type="button" class="pl-icon" data-lp="full" aria-label="全屏"><svg><use href="#i-full"/></svg></button>
        </div>
      </div>
      <div class="lp-stage">
        <video playsinline webkit-playsinline controls preload="metadata"></video>
        <div class="lp-status"><i></i><span>正在连接直播源…</span></div>
        <div class="lp-error"><svg><use href="#i-info"/></svg><h3>直播源暂时无法播放</h3><p class="lp-error-msg">可能已失效或被网络限制</p><div><button type="button" data-lp="retry">重试</button><button type="button" data-lp="toggle">切换代理</button>${multi ? '<button type="button" data-lp="next">换源</button>' : ''}</div></div>
      </div>
      <div class="lp-foot"><span><i class="lp-live-dot"></i> LIVE</span><span>${esc(channel.name)}</span><span>卡顿时可切换顶部「代理」或「换源」</span></div>`;
    overlayRoot.appendChild(root);
    const lp = {
      root,
      video: root.querySelector('video'),
      channel,
      src,
      urls,
      idx: 0,
      url: urls[0],
      usingProxy: false,
      hls: null,
      watchdog: 0,
      nativeCleanup: null,
      keyHandler: null,
    };
    state.livePlayer = lp;
    document.body.classList.add('is-live-playing');
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-lp]');
      if (!b) return;
      const act = b.dataset.lp;
      if (act === 'close') closeLivePlayer();
      else if (act === 'retry') playLiveStream(lp, lp.usingProxy);
      else if (act === 'toggle') playLiveStream(lp, !lp.usingProxy);
      else if (act === 'next') {
        lp.idx = (lp.idx + 1) % lp.urls.length;
        lp.url = lp.urls[lp.idx];
        const sw = root.querySelector('.lp-switch');
        if (sw) sw.textContent = `换源 ${lp.idx + 1}/${lp.urls.length}`;
        playLiveStream(lp, false);
      }
      else if (act === 'full') {
        if (!document.fullscreenElement) {
          const req = root.requestFullscreen ? root.requestFullscreen() : null;
          if (req && req.catch) req.catch(() => {});
        } else document.exitFullscreen().catch(() => {});
      }
    });
    lp.keyHandler = (e) => {
      if (e.key === 'Escape') {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        else closeLivePlayer();
      }
    };
    document.addEventListener('keydown', lp.keyHandler);
    playLiveStream(lp, false);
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
    const w = Math.min(340, innerWidth - 24);
    menu.style.width = w + 'px';
    menu.style.bottom = 'auto';
    menu.style.maxHeight = '';
    menu.style.overflowY = '';
    menu.style.borderRadius = '';
    menu.style.top = Math.min(innerHeight - 80, r.bottom + 10) + 'px';
    menu.style.right = Math.max(12, innerWidth - r.right) + 'px';
    menu.style.left = 'auto';
  }

  function changeSource(id) {
    if (!SOURCE_MAP[id]) return;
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
    closeLivePlayer();
    toggleSourceMenu(false);
    closeAccountMenu();
    closeRocketDock();
    clearHero();
    if (searchWatch) { searchWatch.disconnect(); searchWatch = null; }
    const r = parseRoute();
    const t = ++state.token;
    const seg = r.parts[0] || 'home';
    state.route = seg;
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
    else if (seg === 'detail') { updateCrumb('影片', 'DETAIL'); renderDetail(t, r.parts[1], r.parts[2]); }
    else if (seg === 'live') { updateCrumb('电视', 'LIVE'); renderLive(t, (r.q.get('src') || '').trim()); }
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

    let localMobileMode = window.matchMedia('(max-width: 900px)').matches;
    window.addEventListener('resize', () => {
      const nowMobile = window.matchMedia('(max-width: 900px)').matches;
      if (nowMobile !== localMobileMode) {
        localMobileMode = nowMobile;
        if (state.route === 'live' && liveTabId() === 'local') {
          unloadLiveFrames();
          const panel = $('#livePanel');
          if (panel) panel.innerHTML = localLiveHtml();
          layoutLocalFrame();
          return;
        }
      }
      if (state.route === 'live' && liveTabId() === 'local') layoutLocalFrame();
    });

    /* 电视直播页事件委托 */
    document.addEventListener('click', (e) => {
      const ltab = e.target.closest('[data-live-tab]');
      if (ltab) { switchLiveTab(ltab.dataset.liveTab); return; }
      const mgroup = e.target.closest('[data-migu-group]');
      if (mgroup) { selectMiguChannel(mgroup.dataset.miguGroup, ''); return; }
      const mch = e.target.closest('[data-migu-channel]');
      if (mch) {
        const cur = miguSelection();
        if (cur) selectMiguChannel(cur.group, mch.dataset.miguChannel);
        return;
      }
      const mreload = e.target.closest('[data-migu-reload]');
      if (mreload) {
        const sel = miguSelection();
        const f = $('#miguFrame');
        if (sel && f) {
          const ld = $('#miguLoading');
          if (ld) ld.classList.remove('is-off');
          const url = miguUrl(sel.id);
          f.src = 'about:blank';
          setTimeout(() => { f.src = url; }, 60);
        }
        return;
      }
      const llocal = e.target.closest('[data-local-channel]');
      if (llocal) { selectLocalChannel(llocal.dataset.localChannel); return; }
      const lsrc = e.target.closest('[data-live-source]');
      if (lsrc) {
        const id = lsrc.dataset.liveSource;
        const href = '#/live?src=' + id;
        if (location.hash === href) { if (state.live) loadLiveSource(state.token, id, true); }
        else location.hash = href;
        return;
      }
      const lgroup = e.target.closest('[data-live-group]');
      if (lgroup && state.live) { state.live.group = lgroup.dataset.liveGroup; state.live.limit = 120; renderLiveBody(); return; }
      const lch = e.target.closest('[data-live-channel]');
      if (lch && state.live && state.live.viewList) {
        const ch = state.live.viewList[Number(lch.dataset.liveChannel)];
        const src = LIVE_SOURCES.find((x) => x.id === state.live.sourceId);
        if (ch && src) openLivePlayer(ch, src);
        return;
      }
      const lmore = e.target.closest('[data-live-more]');
      if (lmore && state.live) { state.live.limit += 120; renderLiveBody(); return; }
      const lref = e.target.closest('[data-live-refresh]');
      if (lref && state.live) { loadLiveSource(state.token, state.live.sourceId, true); toast('正在刷新直播源'); return; }
      const lretry = e.target.closest('[data-live-retry]');
      if (lretry && state.live) { loadLiveSource(state.token, state.live.sourceId, true); return; }
      const lclear = e.target.closest('[data-live-clearfilter]');
      if (lclear && state.live) {
        state.live.query = '';
        state.live.group = 'all';
        state.live.limit = 120;
        const inp = $('#liveSearchInput');
        if (inp) inp.value = '';
        renderLiveBody();
        return;
      }
    });
    document.addEventListener('input', (e) => {
      if (e.target && e.target.id === 'liveSearchInput' && state.live) {
        state.live.query = e.target.value || '';
        state.live.group = 'all';
        state.live.limit = 120;
        renderLiveBody();
      }
    });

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
      if (q) location.hash = '#/search?q=' + encodeURIComponent(q);
      else location.hash = '#/search';
    });
    $('#globalSearchInput').addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.target.value = ''; e.target.blur(); }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeRocketDock();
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
      if (!e.target.closest('#sourceMenu, #sourcePill, #railSource')) toggleSourceMenu(false);
      if (!e.target.closest('#accountMenu, #avatarBtn')) closeAccountMenu();
    });

    document.addEventListener('click', (e) => {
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
        else if (more.dataset.loadmore === 'home') {
          const h = state.home;
          if (!h) return;
          more.disabled = true; more.innerHTML = '正在加载…';
          Api.feed(state.source, 3).then((d) => {
            const add = (d.items || []).filter((x) => !h.items.some((i) => i.key === x.key));
            remember(add);
            h.items = h.items.concat(add);
            appendHomeGrid(add);
            more.disabled = false; more.innerHTML = '加载更多 <span>↓</span>';
          }).catch(() => { more.disabled = false; more.innerHTML = '加载失败，点击重试'; });
        }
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
      const order = e.target.closest('[data-order]');
      if (order) {
        ensureBrowse().order = order.dataset.order;
        loadBrowse(state.token);
        window.scrollTo({ top: 0, behavior: 'instant' });
        return;
      }
      const sub = e.target.closest('[data-sub]');
      if (sub) {
        ensureBrowse().sub = Number(sub.dataset.sub) || 0;
        loadBrowse(state.token);
        window.scrollTo({ top: 0, behavior: 'instant' });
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
      const supp = e.target.closest('[data-online-supplement]');
      if (supp && state.search) { startOnlineSupplement(state.token, state.search); return; }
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
      const refresh = e.target.closest('[data-refresh-status]');
      if (refresh) {
        paintStatus();
        Promise.allSettled(SOURCES.map((s) => Api.feed(s.id, 1))).then(() => paintStatus());
        toast('正在检测线路…');
        return;
      }
    });

    // page search form (delegated submit)
    document.addEventListener('submit', (e) => {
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
    MJAuth.logout().finally(() => { location.replace('/'); });
  }

  function paintClock() {
    const el = $('#tbDate');
    if (!el) return;
    const d = new Date();
    const wd = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
    el.textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + wd;
  }

  /* ---------------- boot ---------------- */
  async function boot() {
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
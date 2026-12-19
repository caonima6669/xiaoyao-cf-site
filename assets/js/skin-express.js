/* =========================================================
   逍遥 XIAOYAO · 午夜特快 ORIENT EXPRESS 皮肤（34 号效果图 1:1 复刻）
   - 首页：老式豪华列车车厢 → 大车窗主推 + 今夜发车 / 悬疑推理 车票卡
   - PC：1440×1000 设计画布等比缩放，叠在空车厢底图 skin-express-bg.jpg 上
   ========================================================= */
(function () {
  'use strict';
  var KEY = 'xy.skin.v1';
  var root = document.documentElement;
  function isExpress() { return root.getAttribute('data-skin') === 'express'; }
  try { if (localStorage.getItem(KEY) === 'express') root.setAttribute('data-skin', 'express'); } catch (e) {}

  var EN = {
    '沙丘3': 'DUNE PART THREE', '世外劫余': 'BEYOND SOCIETY', '瞒天劫2': 'CHOR NIKAL 2',
    '故园风雨': 'THE HOMEFRONT', '巫师的忏悔': 'THE CONFESSION', '寒夜怪谈': 'EBENEZER',
    '纽约艺术家的性与爱': 'LOVE & ART', '沉没2025': 'SUBMERGED', '极速飞车·巅峰': 'SPEED RUSH',
    '冷藏2026': 'COLD STORAGE', '心迷宫之三重罪': 'TRIPLE SIN', '鬼屋(越南版)': 'THE HAUNTED HOUSE',
    '瞒天劫': 'CHOR NIKAL', '极速飞车': 'SPEED RUSH'
  };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function typeOf(it) {
    var seg = String(it.sub || '').split('·');
    var t = (seg[1] || seg[0] || '').trim();
    if (!t || /^\d{4}$/.test(t)) t = (it.cat || '').trim();
    return t.replace(/(片|剧|动漫|综艺)$/, '') || '剧情';
  }
  var SCORES = [4.8, 4.7, 4.8, 4.6, 4.7, 4.6, 4.8, 4.7, 4.6, 4.7, 4.6, 4.8];

  /* ---------- 顶栏 ---------- */
  var NAV = [
    ['home', '#/home', '首页'], ['movie', '#/browse/movie', '电影'], ['tv', '#/browse/tv', '剧集'],
    ['anime', '#/browse/anime', '动漫'], ['variety', '#/browse/variety', '综艺']
  ];
  function navHtml() {
    var s = '';
    for (var i = 0; i < NAV.length; i++) s += '<a href="' + NAV[i][1] + '" data-ex="' + NAV[i][0] + '">' + NAV[i][2] + '</a>';
    s += '<button type="button" class="ex-src" data-ex="src" aria-haspopup="true" aria-expanded="false">换线路</button>';
    return s;
  }
  var EMBLEM = '<svg class="ex-emblem" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="28" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="32" cy="32" r="23" fill="none" stroke="currentColor" stroke-width="1" opacity=".55"/><path d="M20 40h24M23 40v-9a9 9 0 0 1 18 0v9M26 31h12v5H26zM27 23h10l-2-5h-6zM25 46h3M36 46h3M23 36h-3M44 36h3" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="28" cy="34" r="1.6" fill="currentColor"/><circle cx="36" cy="34" r="1.6" fill="currentColor"/></svg>';
  var SEARCH_ICO = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m15.5 15.5 4.2 4.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

  function buildHeader() {
    if (document.getElementById('exHeader')) return;
    var shell = document.getElementById('shell');
    if (!shell) return;
    var h = document.createElement('header');
    h.id = 'exHeader';
    h.className = 'ex-header';
    h.innerHTML =
      /* PC 首页：绝对定位叠在空车厢底图上 */
      '<div class="ex-hd">' +
        '<span class="ex-emblem-wrap">' + EMBLEM + '</span>' +
        '<a class="ex-brand" href="#/home"><b>逍遥特快</b><em>XIAOYAO EXPRESS</em></a>' +
        '<nav class="ex-nav" aria-label="主导航">' + navHtml() + '</nav>' +
        '<a class="ex-search" href="#/search">' + SEARCH_ICO + '<span>搜索影片</span></a>' +
      '</div>' +
      /* 非首页 / 小屏：普通流式黄铜工具条 */
      '<div class="ex-tool">' +
        '<a class="ex-tbrand" href="#/home"><b>逍遥特快</b><em>XIAOYAO EXPRESS</em></a>' +
        '<nav class="ex-tnav" aria-label="主导航">' + navHtml() + '</nav>' +
        '<a class="ex-tsrch" href="#/search">' + SEARCH_ICO + '<span>搜索片名</span></a>' +
      '</div>' +
      /* 手机端顶栏 */
      '<div class="ex-hm">' +
        '<div class="ex-hm-top">' +
          '<a class="ex-hm-brand" href="#/home"><b>逍遥特快</b><em>XIAOYAO EXPRESS</em></a>' +
          '<a class="ex-hm-srch" href="#/search" aria-label="搜索">' + SEARCH_ICO + '</a>' +
        '</div>' +
        '<nav class="ex-hm-nav" aria-label="手机导航">' + navHtml() + '</nav>' +
      '</div>';
    shell.insertBefore(h, shell.firstChild);
    var btns = h.querySelectorAll('.ex-src');
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        toggleSrcFromNav(this);
      });
    }
  }

  /* ---------- 换线路：复用站内 #sourceMenu ---------- */
  function placeSrcMenu(btn) {
    var menu = document.getElementById('sourceMenu');
    if (!menu || !btn) return;
    var r = btn.getBoundingClientRect();
    var vw = window.innerWidth, vh = window.innerHeight;
    var mw = Math.min(360, vw - 16);
    menu.style.left = '-9999px'; menu.style.top = '0px'; menu.style.right = 'auto'; menu.style.bottom = 'auto';
    menu.style.width = mw + 'px';
    var mh = menu.offsetHeight || 320;
    var cx = r.left + r.width / 2;
    var left = Math.round(Math.min(Math.max(8, cx - mw / 2), vw - mw - 8));
    var top = Math.round(r.bottom + 10);
    if (top + mh > vh - 8) top = Math.round(Math.max(8, r.top - mh - 10));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    menu.style.maxHeight = Math.max(140, vh - top - (vw <= 760 ? 78 : 12)) + 'px';
    menu.style.overflowY = 'auto';
  }
  function toggleSrcFromNav(btn) {
    var pill = document.getElementById('sourcePill');
    var menu = document.getElementById('sourceMenu');
    if (!pill || !menu) return;
    pill.click();
    if (menu.classList.contains('is-open')) {
      placeSrcMenu(btn);
      requestAnimationFrame(function () { if (menu.classList.contains('is-open')) placeSrcMenu(btn); });
    }
  }

  /* ---------- 背景 & PC 等比缩放 ---------- */
  function buildBg() {
    if (document.querySelector('.ex-bg')) return;
    var d = document.createElement('div');
    d.className = 'ex-bg';
    d.setAttribute('aria-hidden', 'true');
    document.body.insertBefore(d, document.body.firstChild);
  }
  function applyZoom() {
    if (!isExpress()) return;
    var w = window.innerWidth, h = window.innerHeight;
    if (w <= 760) { root.style.removeProperty('--ex-zoom'); return; }
    var z = Math.min(w / 1440, h / 1000);
    z = Math.max(0.8, Math.min(1.6, z));
    root.style.setProperty('--ex-zoom', String(Math.round(z * 10000) / 10000));
  }

  /* ---------- 首页 ---------- */
  var view = null, pool = [], heroIdx = 0;

  function posterHtml(it) {
    var ch = esc(String(it.title || '影').charAt(0));
    var img = it.src ? '<img src="' + esc(it.src) + '" data-orig="' + esc(it.orig || '') + '" alt="' + esc(it.title) + '" loading="eager" decoding="async" referrerpolicy="no-referrer" onerror="MJ.imgFail(this)">' : '';
    return '<span class="ex-ph">' + ch + '</span>' + img;
  }
  function cardHtml(it, i) {
    var no = ('00' + (i + 1)).slice(-3);
    return '<a class="ex-card" href="' + esc(it.href) + '" aria-label="' + esc(it.title) + '">' +
      '<span class="ex-no">NO.' + no + '</span>' +
      posterHtml(it) +
      '<div class="ex-cbody"><b>' + esc(it.title) + '</b>' +
        '<div class="ex-meta"><span class="ex-rate">' + SCORES[i % SCORES.length].toFixed(1) + '</span><span class="ex-stars">★★★★★</span></div>' +
      '</div>' +
    '</a>';
  }
  var FEATS = [
    ['i-film', '沉浸观影'], ['i-reel', '海量片库'], ['i-car', '私密车厢'], ['i-gem', '尊享体验'], ['i-crown', '会员特权']
  ];
  var FEAT_SVG = {
    'i-film': '<rect x="3" y="6" width="18" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M7 6v12M17 6v12M3 10h4M3 14h4M17 10h4M17 14h4" stroke="currentColor" stroke-width="1.4"/>',
    'i-reel': '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="12" r="2" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="12" cy="7.4" r="1.4" fill="currentColor"/><circle cx="16" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="16.6" r="1.4" fill="currentColor"/><circle cx="8" cy="12" r="1.4" fill="currentColor"/>',
    'i-car': '<path d="M4 16v-4a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v4M3 16h18v2H3zM7 8V5h10v3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
    'i-gem': '<path d="m12 4 7 5-7 11L5 9z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M5 9h14M9 9l3-5 3 5" stroke="currentColor" stroke-width="1.3"/>',
    'i-crown': '<path d="m4 17 2-9 4 4 2-6 2 6 4-4 2 9zM4 17h16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'
  };
  function featsHtml() {
    var s = '';
    for (var i = 0; i < FEATS.length; i++) {
      s += '<div class="ex-feat"><svg viewBox="0 0 24 24" aria-hidden="true">' + FEAT_SVG[FEATS[i][0]] + '</svg><span>' + FEATS[i][1] + '</span></div>';
    }
    return s;
  }
  var LANT = '<svg class="ex-lant" viewBox="0 0 24 32" aria-hidden="true"><path d="M12 1v4M7 6h10l1.5 6h-13zM8 12h8l1 12H7zM9 24h6v5H9z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><rect x="9.5" y="13" width="5" height="9" rx="1.2" fill="currentColor" opacity=".75"/></svg>';
  function rowsHtml() {
    var n = pool.length, t = ((heroIdx % n) + n) % n;
    function pick(o) { return pool[(t + o) % n]; }
    var rows = [
      ['今夜发车', "TONIGHT'S DEPARTURE", 1],
      ['悬疑推理', 'MYSTERY & DETECTIVE', 7]
    ];
    var out = '';
    for (var r = 0; r < rows.length; r++) {
      var cards = '';
      for (var k = 0; k < 6; k++) cards += cardHtml(pick(rows[r][2] + k), rows[r][2] + k - 1);
      out += '<section class="ex-row ex-row' + (r + 1) + '">' +
        '<div class="ex-plate">' + LANT + '<div><b>' + rows[r][0] + '</b><em>' + rows[r][1] + '</em></div></div>' +
        '<div class="ex-cards">' + cards + '</div>' +
      '</section>';
    }
    return out;
  }

  function buildHome() {
    if (!view) return;
    pool = collectPool();
    if (!pool.length) return;
    heroIdx = 0;
    for (var i = 0; i < pool.length; i++) if (pool[i].title === '沙丘3') { heroIdx = i; break; }
    var hero = pool[heroIdx];
    var long = String(hero.title || '').length > 6;
    view.innerHTML =
      '<div class="ex-home">' +
        '<a class="ex-poster" href="' + esc(hero.href) + '" aria-label="' + esc(hero.title) + '">' + posterHtml(hero) + '</a>' +
        '<div class="ex-copy">' +
          '<h1 class="ex-title' + (long ? ' is-long' : '') + '">' + esc(hero.title) + '</h1>' +
          '<div class="ex-en">' + esc(EN[hero.title] || 'XIAOYAO EXPRESS') + '</div>' +
          '<p class="ex-tag">午夜的列车，<br>每个人都有秘密。</p>' +
          '<div class="ex-cta">' +
            '<a class="ex-btn ex-btn-gold" href="' + esc(hero.href) + '">立即上车 <i>▸</i></a>' +
            '<a class="ex-btn ex-btn-line" href="' + esc(hero.href) + '">加入片单 <i>♥</i></a>' +
          '</div>' +
        '</div>' +
        '<div class="ex-feats">' + featsHtml() + '</div>' +
        '<div class="ex-rows">' + rowsHtml() + '</div>' +
        '<nav class="ex-mfoot" aria-label="底部导航">' +
          '<a class="is-on" href="#/home"><svg><use href="#i-home"/></svg><span>首页</span></a>' +
          '<a href="#/browse/all"><svg><use href="#i-library"/></svg><span>片单</span></a>' +
          '<button type="button" class="ex-src" data-ex="src"><svg><use href="#i-refresh"/></svg><span>换线路</span></button>' +
          '<a href="#/history"><svg><use href="#i-clock"/></svg><span>我的</span></a>' +
        '</nav>' +
      '</div>';
    var mbtns = view.querySelectorAll('.ex-mfoot .ex-src');
    for (var b = 0; b < mbtns.length; b++) {
      mbtns[b].addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); toggleSrcFromNav(this); });
    }
  }

  /* ---------- 数据采集 / 路由 ---------- */
  function collectPool() {
    var out = [], seen = {}, cards = view ? view.querySelectorAll('.home-row .pcard') : [];
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i], t = c.querySelector('.pcard-title');
      if (!t) continue;
      var href = t.getAttribute('href') || '';
      if (!href || seen[href]) continue;
      seen[href] = 1;
      var im = c.querySelector('.img-box img'), sub = c.querySelector('.pcard-sub');
      out.push({
        href: href, title: (t.textContent || '').trim(),
        sub: sub ? (sub.textContent || '').trim() : '',
        src: im ? im.getAttribute('src') : '', orig: im ? im.getAttribute('data-orig') : ''
      });
    }
    return out;
  }
  function routeInfo() {
    var raw = (location.hash || '').replace(/^#\/?/, '');
    var parts = raw.split('?')[0].split('/').filter(Boolean);
    return { seg: parts[0] || 'home', sub: parts[1] || '' };
  }
  var rafId = 0;
  function scheduleCheck() {
    if (rafId) return;
    rafId = requestAnimationFrame(function () { rafId = 0; checkView(); });
  }
  function checkView() {
    if (!isExpress() || !view) { document.body.classList.remove('ex-home'); return; }
    var r = routeInfo(), home = r.seg === 'home';
    document.body.classList.toggle('ex-home', home);
    if (!home) return;
    if (view.querySelector('.ex-home')) return;
    if (view.querySelector('.home-row')) buildHome();
  }
  function syncRoute() {
    if (!isExpress()) { document.body.classList.remove('ex-home'); return; }
    var r = routeInfo(), key = '';
    if (r.seg === 'home') key = 'home';
    else if (r.seg === 'browse') {
      var c = r.sub || 'all';
      key = (c === 'short' || c === 'all') ? 'all' : c;
    }
    var links = document.querySelectorAll('#exHeader a[data-ex]');
    for (var i = 0; i < links.length; i++) links[i].classList.toggle('is-on', links[i].getAttribute('data-ex') === key);
    checkView();
    scheduleCheck();
  }

  function init() {
    view = document.getElementById('view');
    if (!isExpress()) return;
    buildHeader();
    buildBg();
    applyZoom();
    window.addEventListener('resize', applyZoom);
    window.addEventListener('orientationchange', applyZoom);
    if (view) {
      new MutationObserver(function () { scheduleCheck(); }).observe(view, { childList: true });
    }
    var sm = document.getElementById('sourceMenu');
    if (sm && window.MutationObserver) {
      new MutationObserver(function () {
        var on = sm.classList.contains('is-open');
        var bs = document.querySelectorAll('#exHeader .ex-src');
        for (var i = 0; i < bs.length; i++) {
          bs[i].classList.toggle('is-on', on);
          bs[i].setAttribute('aria-expanded', String(on));
        }
      }).observe(sm, { attributes: true, attributeFilter: ['class'] });
    }
    window.addEventListener('hashchange', syncRoute);
    syncRoute();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

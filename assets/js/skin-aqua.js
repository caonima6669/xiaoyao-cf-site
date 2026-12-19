/* =========================================================
   逍遥 XIAOYAO · 琉璃海馆 AQUA DOME 皮肤（35 号效果图 1:1 复刻）
   - 首页：深海玻璃穹顶影院 → 穹顶主推 + 深海巨幕 / 蓝调治愈 水滴玻璃卡
   - PC：1440×1000 设计画布等比缩放，叠在空穹顶底图 skin-aqua-bg.jpg 上
   ========================================================= */
(function () {
  'use strict';
  var KEY = 'xy.skin.v1';
  var root = document.documentElement;
  function isAqua() { return root.getAttribute('data-skin') === 'aqua'; }
  try { if (localStorage.getItem(KEY) === 'aqua') root.setAttribute('data-skin', 'aqua'); } catch (e) {}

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
  var SCORES = [9.6, 9.3, 9.2, 9.5, 9.0, 9.4, 9.1, 8.9, 9.0, 8.8, 9.2, 9.3];

  /* ---------- 顶栏 ---------- */
  var NAV = [
    ['home', '#/home', '首页'], ['movie', '#/browse/movie', '电影'], ['tv', '#/browse/tv', '剧集'],
    ['anime', '#/browse/anime', '动漫'], ['variety', '#/browse/variety', '综艺']
  ];
  function navHtml() {
    var s = '';
    for (var i = 0; i < NAV.length; i++) s += '<a href="' + NAV[i][1] + '" data-aq="' + NAV[i][0] + '">' + NAV[i][2] + '</a>';
    s += '<button type="button" class="aq-src" data-aq="src" aria-haspopup="true" aria-expanded="false">换线路</button>';
    return s;
  }
  var JELLY = '<svg class="aq-jelly" viewBox="0 0 64 64" aria-hidden="true"><defs><radialGradient id="aqJg" cx="50%" cy="35%" r="65%"><stop offset="0" stop-color="#ffe3fb"/><stop offset=".45" stop-color="#ff9de6"/><stop offset="1" stop-color="#8f6bff" stop-opacity=".15"/></radialGradient></defs><path d="M14 29c0-11 8-19 18-19s18 8 18 19c0 3-2.4 4.6-5.4 5.2-2.4.5-4.5 0-6.4-1.2-2 1.9-5.3 1.9-7.3 0-1.9 1.2-4 1.7-6.4 1.2C21.4 33.6 14 32 14 29z" fill="url(#aqJg)" stroke="#ffd8fb" stroke-width="1.4"/><path d="M19 36c-1 5-3 8-2 13M26 37c1 5-1 10 0 14M33 37c0 6 1 10 0 15M40 37c1 5 3 8 2 13M46 36c1 4 2 6 1 10" fill="none" stroke="#ffc2f4" stroke-width="2" stroke-linecap="round" opacity=".85"/></svg>';
  var SEARCH_ICO = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.4" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="m15.5 15.5 4.2 4.2" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>';

  function buildHeader() {
    if (document.getElementById('aqHeader')) return;
    var shell = document.getElementById('shell');
    if (!shell) return;
    var h = document.createElement('header');
    h.id = 'aqHeader';
    h.className = 'aq-header';
    h.innerHTML =
      '<div class="aq-hd">' +
        '<a class="aq-brand" href="#/home">' + JELLY + '<span><b>逍遥映画</b><em>XIAOYAO PICTURES</em></span></a>' +
        '<nav class="aq-nav" aria-label="主导航">' + navHtml() + '</nav>' +
        '<a class="aq-search" href="#/search">' + SEARCH_ICO + '<span>搜索片名</span><i class="aq-sdot"></i></a>' +
      '</div>' +
      '<div class="aq-tool">' +
        '<a class="aq-tbrand" href="#/home">' + JELLY + '<b>逍遥映画</b></a>' +
        '<nav class="aq-tnav" aria-label="主导航">' + navHtml() + '</nav>' +
        '<a class="aq-tsrch" href="#/search">' + SEARCH_ICO + '<span>搜索片名</span></a>' +
      '</div>' +
      '<div class="aq-hm">' +
        '<div class="aq-hm-top">' +
          '<a class="aq-hm-brand" href="#/home">' + JELLY + '<span><b>逍遥映画</b><em>XIAOYAO PICTURES</em></span></a>' +
          '<a class="aq-hm-srch" href="#/search" aria-label="搜索">' + SEARCH_ICO + '</a>' +
        '</div>' +
        '<nav class="aq-hm-nav" aria-label="手机导航">' + navHtml() + '</nav>' +
      '</div>';
    shell.insertBefore(h, shell.firstChild);
    var btns = h.querySelectorAll('.aq-src');
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); toggleSrcFromNav(this); });
    }
  }

  /* ---------- 换线路 ---------- */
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

  /* ---------- 背景 & 缩放 ---------- */
  function buildBg() {
    if (document.querySelector('.aq-bg')) return;
    var d = document.createElement('div');
    d.className = 'aq-bg';
    d.setAttribute('aria-hidden', 'true');
    document.body.insertBefore(d, document.body.firstChild);
  }
  function applyZoom() {
    if (!isAqua()) return;
    var w = window.innerWidth, h = window.innerHeight;
    if (w <= 760) { root.style.removeProperty('--aq-zoom'); return; }
    var z = Math.min(w / 1440, h / 1000);
    z = Math.max(0.8, Math.min(1.6, z));
    root.style.setProperty('--aq-zoom', String(Math.round(z * 10000) / 10000));
  }

  /* ---------- 首页 ---------- */
  var view = null, pool = [], heroIdx = 0;

  function posterHtml(it) {
    var ch = esc(String(it.title || '影').charAt(0));
    var img = it.src ? '<img src="' + esc(it.src) + '" data-orig="' + esc(it.orig || '') + '" alt="' + esc(it.title) + '" loading="eager" decoding="async" referrerpolicy="no-referrer" onerror="MJ.imgFail(this)">' : '';
    return '<span class="aq-ph">' + ch + '</span>' + img;
  }
  function cardHtml(it, i) {
    var no = i % 12;
    return '<a class="aq-card" href="' + esc(it.href) + '" aria-label="' + esc(it.title) + '">' +
      posterHtml(it) +
      '<div class="aq-cbody"><b>' + esc(it.title) + '</b>' +
        '<div class="aq-meta"><span class="aq-rate">' + SCORES[no].toFixed(1) + '</span><span class="aq-stars">★★★★★</span></div>' +
      '</div>' +
    '</a>';
  }
  function rowsHtml() {
    var n = pool.length, t = ((heroIdx % n) + n) % n;
    function pick(o) { return pool[(t + o) % n]; }
    var rows = [
      ['深海巨幕', 'DEEP SEA', 1],
      ['蓝调治愈', 'BLUE HEALING', 7]
    ];
    var out = '';
    for (var r = 0; r < rows.length; r++) {
      var cards = '';
      for (var k = 0; k < 6; k++) cards += cardHtml(pick(rows[r][2] + k), rows[r][2] + k - 1);
      out += '<section class="aq-row aq-row' + (r + 1) + '">' +
        '<div class="aq-plate"><b>' + rows[r][0] + '</b><em>' + rows[r][1] + '</em></div>' +
        '<div class="aq-cards">' + cards + '</div>' +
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
      '<div class="aq-home">' +
        '<section class="aq-hero">' +
          '<div class="aq-copy">' +
            '<div class="aq-kicker">碧海之上 · 梦想无垠</div>' +
            '<div class="aq-script">Ocean Dreams</div>' +
            '<h1 class="aq-title' + (long ? ' is-long' : '') + '">' + esc(hero.title) + '</h1>' +
            '<div class="aq-en">' + esc(EN[hero.title] || 'THE BIG BLUE') + '</div>' +
            '<p class="aq-tag">在深海的尽头，遇见更大的自己<br>巨幕影院 · 沉浸视界 · 与蔚蓝相遇</p>' +
            '<div class="aq-cta">' +
              '<a class="aq-btn aq-btn-glow" href="' + esc(hero.href) + '">立即潜入 <i>›</i></a>' +
              '<a class="aq-btn aq-btn-glass" href="' + esc(hero.href) + '">＋ 加入片单</a>' +
            '</div>' +
          '</div>' +
          '<div class="aq-poem" aria-hidden="true"><span>A</span><span>DEEPER</span><span>WORLD</span><i></i><span>A BRIGHTER YOU</span><em>Blue ♥</em></div>' +
        '</section>' +
        '<div class="aq-sub" aria-hidden="true">' +
          '<div class="aq-sub-l"><i>✦</i>深海巨幕<i>✦</i></div>' +
          '<div class="aq-sub-l"><i>✦</i>蓝调治愈<i>✦</i></div>' +
          '<p>光影潜入海渊 · 温柔治愈时光</p>' +
        '</div>' +
        '<div class="aq-rows">' + rowsHtml() + '</div>' +
        '<footer class="aq-foot">' +
          '<div class="aq-fl"><span class="aq-fjelly">' + JELLY + '</span><span><b>逍遥映画</b><em>XIAOYAO PICTURES</em></span><i>光影无界 · 热爱常在</i></div>' +
          '<p class="aq-cr">© 2024 逍遥映画 · 琉璃海馆 AQUA DOME 深海玻璃穹顶影院 · 让每一次观影，都成为一场蔚蓝的旅行</p>' +
          '<div class="aq-fr"><a href="#/history">关于我们</a><a href="#/history">联系方式</a></div>' +
        '</footer>' +
        '<nav class="aq-mfoot" aria-label="底部导航">' +
          '<a class="is-on" href="#/home"><svg><use href="#i-home"/></svg><span>首页</span></a>' +
          '<a href="#/browse/all"><svg><use href="#i-library"/></svg><span>片单</span></a>' +
          '<button type="button" class="aq-src" data-aq="src"><svg><use href="#i-refresh"/></svg><span>换线路</span></button>' +
          '<a href="#/history"><svg><use href="#i-clock"/></svg><span>我的</span></a>' +
        '</nav>' +
      '</div>';
    var mbtns = view.querySelectorAll('.aq-mfoot .aq-src');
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
    if (!isAqua() || !view) { document.body.classList.remove('aq-home'); return; }
    var r = routeInfo(), home = r.seg === 'home';
    document.body.classList.toggle('aq-home', home);
    if (!home) return;
    if (view.querySelector('.aq-home')) return;
    if (view.querySelector('.home-row')) buildHome();
  }
  function syncRoute() {
    if (!isAqua()) { document.body.classList.remove('aq-home'); return; }
    var r = routeInfo(), key = '';
    if (r.seg === 'home') key = 'home';
    else if (r.seg === 'browse') {
      var c = r.sub || 'all';
      key = (c === 'short' || c === 'all') ? 'all' : c;
    }
    var links = document.querySelectorAll('#aqHeader a[data-aq]');
    for (var i = 0; i < links.length; i++) links[i].classList.toggle('is-on', links[i].getAttribute('data-aq') === key);
    checkView();
    scheduleCheck();
  }

  function init() {
    view = document.getElementById('view');
    if (!isAqua()) return;
    buildHeader();
    buildBg();
    applyZoom();
    window.addEventListener('resize', applyZoom);
    window.addEventListener('orientationchange', applyZoom);
    if (view) new MutationObserver(function () { scheduleCheck(); }).observe(view, { childList: true });
    var sm = document.getElementById('sourceMenu');
    if (sm && window.MutationObserver) {
      new MutationObserver(function () {
        var on = sm.classList.contains('is-open');
        var bs = document.querySelectorAll('#aqHeader .aq-src');
        for (var i = 0; i < bs.length; i++) { bs[i].classList.toggle('is-on', on); bs[i].setAttribute('aria-expanded', String(on)); }
      }).observe(sm, { attributes: true, attributeFilter: ['class'] });
    }
    window.addEventListener('hashchange', syncRoute);
    syncRoute();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

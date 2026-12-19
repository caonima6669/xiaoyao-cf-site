/* =========================================================
   逍遥 XIAOYAO · ARCADE 街机皮肤（15 号效果图 1:1 复刻）
   - 换肤：与「原版」两套皮肤切换，localStorage 记忆
   - 首页：SELECT YOUR MOVIE 街机选片台（角色选择框 / 今晚对战表）
   - 其他页面：沿用站内真实路由与数据，只做街机风外观
   ========================================================= */
(function () {
  'use strict';

  var KEY = 'xy.skin.v1';
  var root = document.documentElement;

  function readSkin() {
    try { return localStorage.getItem(KEY) === 'arcade' ? 'arcade' : 'orig'; }
    catch (e) { return 'orig'; }
  }
  function isArcade() { return root.getAttribute('data-skin') === 'arcade'; }

  // 头部先落地 data-skin，避免切页闪回原版配色
  if (readSkin() === 'arcade') root.setAttribute('data-skin', 'arcade');

  /* ---------- 统计英文副标题（没有时用兜底） ---------- */
  var EN = {
    '沙丘3': 'DUNE PART THREE',
    '世外劫余': 'BEYOND SOCIETY',
    '瞒天劫2': 'CHOR NIKAL 2',
    '故园风雨': 'THE HOMEFRONT',
    '巫师的忏悔': 'THE CONFESSION',
    '寒夜怪谈': 'EBENEZER',
    '纽约艺术家的性与爱': 'LOVE & ART',
    '沉没2025': 'SUBMERGED',
    '极速飞车·巅峰': 'SPEED RUSH',
    '冷藏2026': 'COLD STORAGE',
    '心迷宫之三重罪': 'TRIPLE SIN',
    '鬼屋(越南版)': 'THE HAUNTED HOUSE',
    '瞒天劫': 'CHOR NIKAL',
    '极速飞车': 'SPEED RUSH'
  };
  function enOf(it) {
    if (EN[it.title]) return EN[it.title];
    return 'XIAOYAO SELECT';
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function typeOf(it) {
    var seg = String(it.sub || '').split('·');
    var t = (seg[1] || seg[0] || '').trim();
    if (!t || /^\d{4}$/.test(t)) t = (it.cat || '').trim();
    return t.replace(/(片|剧|动漫|综艺)$/, '') || '动作';
  }

  var S_STARS = '<span class="ac-stars ac-stars-s"><i class="hot">★</i><i>★</i><i>★</i><i>★</i><i>★</i></span>';
  var Y_STARS = '<span class="ac-stars ac-stars-y"><i>★</i><i>★</i><i>★</i><i>★</i><i>★</i></span>';
  var D_STARS = '<span class="ac-stars ac-stars-d"><i>★</i><i>★</i><i>★</i><i>★</i></span>';

  /* =========================================================
     换肤按钮（左下角圆形衣服图标，随主题变色）+ 皮肤选择弹窗
     ========================================================= */
  var toggleBtn = null;
  var modal = null;
  var ICON_O = '<svg class="ico-o" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 3.8 4 6.1l-1.8 3.7 2.9 1.4v8.9h13.8v-8.9l2.9-1.4L20 6.1l-4.2-2.3c-.5 1.6-2 2.6-3.8 2.6s-3.3-1-3.8-2.6Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9.3 7.6c.8.9 1.7 1.3 2.7 1.3s1.9-.4 2.7-1.3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity=".72"/></svg>';
  var ICON_A = '<svg class="ico-a" viewBox="0 0 24 24" shape-rendering="crispEdges" aria-hidden="true"><g fill="currentColor"><rect x="8" y="0" width="8" height="2"/><rect x="6" y="2" width="12" height="2"/><rect x="4" y="4" width="16" height="2"/><rect x="2" y="6" width="20" height="2"/><rect x="0" y="8" width="24" height="2"/><rect x="0" y="10" width="4" height="2"/><rect x="6" y="10" width="12" height="2"/><rect x="20" y="10" width="4" height="2"/><rect x="6" y="12" width="12" height="2"/><rect x="6" y="14" width="12" height="2"/><rect x="6" y="16" width="12" height="2"/><rect x="6" y="18" width="12" height="2"/><rect x="6" y="20" width="12" height="2"/><rect x="6" y="22" width="12" height="2"/></g><rect x="11" y="2" width="2" height="4" fill="#2b1a78"/><rect x="9" y="13" width="6" height="2" fill="#ff7a1a"/><rect x="9" y="17" width="2" height="2" fill="#ff7a1a"/></svg>';

  function skinOptHtml(id, name, en, desc) {
    return '<button type="button" class="skin-opt" data-pick="' + id + '">' +
      '<span class="pv pv-' + id + '"><u></u><u></u><u></u></span>' +
      '<b>' + name + '<em>' + en + '</em></b>' +
      '<small>' + desc + '</small>' +
    '</button>';
  }
  function buildModal() {
    if (modal) return;
    modal = document.createElement('div');
    modal.id = 'skinModal';
    modal.className = 'skin-modal';
    modal.setAttribute('aria-hidden', 'true');
    modal.innerHTML =
      '<div class="skin-mask" data-skin-close></div>' +
      '<div class="skin-dialog" role="dialog" aria-modal="true" aria-labelledby="skinDlgTitle">' +
        '<div class="skin-dlg-head">' +
          '<div><b id="skinDlgTitle">选择皮肤</b><em>CHOOSE YOUR THEME</em></div>' +
          '<button type="button" class="skin-close" data-skin-close aria-label="关闭">×</button>' +
        '</div>' +
        '<div class="skin-opts">' +
          skinOptHtml('orig', '原版', 'ORIGINAL', '站点默认 · 暗炭深色 × 影院红') +
          skinOptHtml('arcade', '街机', 'ARCADE', '15 号效果图 · 全紫机柜 × 像素选片') +
        '</div>' +
        '<div class="skin-dlg-foot">选择后立即生效，并记住你的皮肤偏好</div>' +
      '</div>';
    document.body.appendChild(modal);
    modal.addEventListener('click', function (e) {
      if (e.target.closest('[data-skin-close]')) { toggleModal(false); return; }
      var opt = e.target.closest('[data-pick]');
      if (opt) pickSkin(opt.getAttribute('data-pick'));
    });
    document.addEventListener('keydown', function (e) {
      if ((e.key === 'Escape' || e.keyCode === 27) && modal && modal.classList.contains('is-open')) toggleModal(false);
    });
  }
  function toggleModal(open) {
    if (!modal) return;
    if (open) paintToggle();
    modal.classList.toggle('is-open', open);
    modal.setAttribute('aria-hidden', String(!open));
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', String(open));
    document.documentElement.classList.toggle('skin-modal-open', open);
  }
  function pickSkin(v) {
    if (v === readSkin()) { toggleModal(false); return; }
    try {
      if (v === 'arcade') localStorage.setItem(KEY, 'arcade');
      else localStorage.removeItem(KEY);
    } catch (e) {}
    if (v === 'arcade') root.setAttribute('data-skin', 'arcade'); else root.removeAttribute('data-skin');
    location.reload();
  }
  function buildToggle() {
    if (toggleBtn) return;
    toggleBtn = document.createElement('button');
    toggleBtn.id = 'skinToggle';
    toggleBtn.type = 'button';
    toggleBtn.className = 'skin-toggle';
    toggleBtn.setAttribute('aria-haspopup', 'dialog');
    toggleBtn.setAttribute('aria-expanded', 'false');
    toggleBtn.innerHTML = ICON_O + ICON_A;
    toggleBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (!modal) buildModal();
      toggleModal(!modal.classList.contains('is-open'));
    });
    document.body.appendChild(toggleBtn);
    buildModal();
    paintToggle();
  }
  function paintToggle() {
    if (!toggleBtn) return;
    var arc = isArcade();
    var name = arc ? '街机 ARCADE' : '原版';
    toggleBtn.setAttribute('aria-label', '切换皮肤（当前：' + name + '）');
    toggleBtn.setAttribute('title', '切换皮肤（当前：' + name + '）');
    if (modal) {
      var opts = modal.querySelectorAll('.skin-opt');
      for (var i = 0; i < opts.length; i++) {
        opts[i].classList.toggle('is-cur', opts[i].getAttribute('data-pick') === (arc ? 'arcade' : 'orig'));
      }
    }
  }

  /* =========================================================
     街机顶栏
     ========================================================= */
  function buildHeader() {
    if (document.getElementById('acHeader')) return;
    var shell = document.getElementById('shell');
    if (!shell) return;
    var h = document.createElement('header');
    h.id = 'acHeader';
    h.className = 'ac-header';
    h.innerHTML =
      '<div class="ac-hwrap">' +
        '<div class="ac-mq">' +
          '<div class="ac-p1box"><b>1P</b><span>逍遥</span></div>' +
          '<div class="ac-marquee"><span class="ac-mq-text">SELECT YOUR MOVIE</span></div>' +
          '<button type="button" class="ac-coin" id="acCoin" aria-label="搜索影片"><i class="ac-leds"></i><b>INSERT COIN</b></button>' +
        '</div>' +
        '<div class="ac-mqsub"><b>1P</b> <span>逍遥</span> <i>/</i> INSERT COIN</div>' +
        '<nav class="ac-nav" aria-label="街机导航">' +
          '<a href="#/home" data-ac="home">首页</a>' +
          '<a href="#/browse/movie" data-ac="movie">电影</a>' +
          '<a href="#/browse/tv" data-ac="tv">剧集</a>' +
          '<div class="ac-time" aria-hidden="true">TIME<b>99</b></div>' +
          '<a href="#/browse/anime" data-ac="anime">动漫</a>' +
          '<a href="#/browse/variety" data-ac="variety">综艺</a>' +
          '<button type="button" class="ac-srcbtn" id="acNavSrc" data-ac="src" aria-haspopup="true" aria-expanded="false">换线路</button>' +
        '</nav>' +
      '</div>';
    shell.insertBefore(h, shell.firstChild);
    var coin = document.getElementById('acCoin');
    if (coin) coin.addEventListener('click', function () { location.hash = '#/search'; });
    var srcBtn = document.getElementById('acNavSrc');
    if (srcBtn) srcBtn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      toggleSrcFromNav(srcBtn);
    });
  }

  /* ---------- 换线路：复用站内 #sourceMenu 线路切换菜单 ---------- */
  function placeSrcMenu(btn) {
    var menu = document.getElementById('sourceMenu');
    if (!menu || !btn) return;
    var r = btn.getBoundingClientRect();
    var vw = window.innerWidth, vh = window.innerHeight;
    var mw = Math.min(360, vw - 16);
    menu.style.left = '-9999px';
    menu.style.top = '0px';
    menu.style.right = 'auto';
    menu.style.bottom = 'auto';
    menu.style.width = mw + 'px';
    var mh = menu.offsetHeight || 320;
    var cx = r.left + r.width / 2;
    var left = Math.round(Math.min(Math.max(8, cx - mw / 2), vw - mw - 8));
    var top = Math.round(r.bottom + 10);
    if (top + mh > vh - 8) top = Math.round(Math.max(8, r.top - mh - 10));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    menu.style.maxHeight = Math.max(140, vh - top - (vw <= 760 ? 70 : 12)) + 'px';
    menu.style.overflowY = 'auto';
  }
  function toggleSrcFromNav(btn) {
    var pill = document.getElementById('sourcePill');
    var menu = document.getElementById('sourceMenu');
    if (!pill || !menu) return;
    pill.click(); // 站内原生逻辑：开关菜单 / 刷新延迟状态
    if (menu.classList.contains('is-open')) {
      placeSrcMenu(btn);
      requestAnimationFrame(function () { if (menu.classList.contains('is-open')) placeSrcMenu(btn); });
    }
  }

  /* ---------- 全紫街机机柜背景 + PC 端等比缩放（1440×1000 设计稿） ---------- */
  function buildCabBg() {
    if (document.querySelector('.ac-cab-bg')) return;
    var d = document.createElement('div');
    d.className = 'ac-cab-bg';
    d.setAttribute('aria-hidden', 'true');
    document.body.insertBefore(d, document.body.firstChild);
  }
  function applyZoom() {
    if (!isArcade()) return;
    var w = window.innerWidth, h = window.innerHeight;
    if (w <= 760) { root.style.removeProperty('--ac-zoom'); return; }
    var z = Math.min(w / 1440, h / 1000);
    z = Math.max(0.8, Math.min(1.6, z));
    root.style.setProperty('--ac-zoom', String(Math.round(z * 10000) / 10000));
  }

  /* =========================================================
     首页：街机选片台
     ========================================================= */
  var view = null;
  var heroIdx = -1;
  var poolCache = [];
  var SPARKS = [
    [5.5, 24, 15, 'y'], [12, 68, 9, 'c'], [21, 14, 13, 'w'], [28, 78, 8, 'p'],
    [36, 16, 18, 'y'], [62, 12, 16, 'w'], [71, 26, 10, 'y'], [79, 74, 8, 'c'],
    [87, 22, 15, 'w'], [94, 60, 10, 'y'], [46, 88, 9, 'c'], [58, 82, 11, 'p'],
    [16, 42, 6, 'p'], [67, 46, 6, 'w']
  ];

  function sparksHtml() {
    return SPARKS.map(function (s) {
      return '<i class="sp sp-' + s[3] + '" style="left:' + s[0] + '%;top:' + s[1] + '%;width:' + s[2] + 'px;height:' + s[2] + 'px;animation-delay:-' + (s[0] % 5) + 's"></i>';
    }).join('');
  }

  function posterHtml(it) {
    var ch = esc(String(it.title || '影').charAt(0));
    var img = it.src
      ? '<img src="' + esc(it.src) + '" data-orig="' + esc(it.orig || '') + '" alt="' + esc(it.title) + '" loading="eager" decoding="async" referrerpolicy="no-referrer" onerror="MJ.imgFail(this)">'
      : '';
    return '<div class="ac-poster"><span class="ac-ph">' + ch + '</span>' + img + '</div>';
  }

  function centerCard(it) {
    return '<a class="ac-card ac-center" href="' + esc(it.href) + '" aria-label="' + esc(it.title) + '">' +
      '<div class="ac-card-top"><span class="ac-plate">角色选择框</span><span class="ac-badge">1P</span></div>' +
      posterHtml(it) +
      '<div class="ac-info">' +
        '<div class="ac-irow ac-irow1"><b class="ac-name">' + esc(it.title) + '</b>' + S_STARS + '</div>' +
        '<div class="ac-irow ac-irow2"><span class="ac-en">' + esc(enOf(it)) + '</span><i class="ac-bar"></i></div>' +
        '<div class="ac-irow ac-irow3"><span class="ac-type">' + esc(typeOf(it)) + '</span>' + Y_STARS + '<i class="ac-sq"></i></div>' +
      '</div>' +
    '</a>';
  }

  function sideCard(it, idx) {
    return '<div class="ac-card ac-side" data-idx="' + idx + '" role="button" tabindex="0" aria-label="选择 ' + esc(it.title) + '">' +
      '<div class="ac-card-top"><span class="ac-plate">角色选择框</span><span class="ac-badge">1P</span></div>' +
      posterHtml(it) +
      '<div class="ac-mini">' +
        '<div class="ac-irow ac-irow1"><b class="ac-name">' + esc(it.title) + '</b>' + S_STARS + '</div>' +
        '<div class="ac-irow ac-irow2"><span class="ac-en">' + esc(enOf(it)) + '</span><i class="ac-bar"></i></div>' +
        '<div class="ac-irow ac-irow3"><span class="ac-type">' + esc(typeOf(it)) + '</span>' + Y_STARS + '</div>' +
      '</div>' +
    '</div>';
  }

  function rosterCard(it) {
    return '<a class="ac-card ac-rcard" href="' + esc(it.href) + '" aria-label="' + esc(it.title) + '">' +
      '<div class="ac-card-top"><span class="ac-plate">角色选择框</span><span class="ac-badge">1P</span></div>' +
      '<div class="ac-poster"><span class="ac-cpu">1P/CPU</span><span class="ac-ph">' + esc(String(it.title || '影').charAt(0)) + '</span>' +
        (it.src ? '<img src="' + esc(it.src) + '" data-orig="' + esc(it.orig || '') + '" alt="' + esc(it.title) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="MJ.imgFail(this)">' : '') +
      '</div>' +
      '<div class="ac-mini">' +
        '<div class="ac-irow ac-irow1"><b class="ac-name">' + esc(it.title) + '</b>' + D_STARS + '</div>' +
        '<div class="ac-irow ac-irow3"><span class="ac-type">' + esc(typeOf(it)) + '</span>' + Y_STARS + '</div>' +
      '</div>' +
    '</a>';
  }

  function reelHtml() {
    var n = poolCache.length;
    var t = ((heroIdx % n) + n) % n;
    function at(o) { return ((t + o) % n + n) % n; }
    return sideCard(poolCache[at(-3)], at(-3)) + sideCard(poolCache[at(-2)], at(-2)) + sideCard(poolCache[at(-1)], at(-1)) +
      centerCard(poolCache[t]) +
      sideCard(poolCache[at(1)], at(1)) + sideCard(poolCache[at(2)], at(2)) + sideCard(poolCache[at(3)], at(3));
  }

  function rosterHtml() {
    var n = poolCache.length;
    var t = ((heroIdx % n) + n) % n;
    var out = '';
    for (var k = 1; k <= 8; k++) out += rosterCard(poolCache[(t + k) % n]);
    return out;
  }

  function paintReel() {
    var home = view && view.querySelector('.ac-home');
    if (!home) return;
    var n = poolCache.length;
    var t = ((heroIdx % n) + n) % n;
    var hero = poolCache[t];
    var reel = home.querySelector('.ac-reel');
    if (reel) reel.innerHTML = reelHtml();
    var start = home.querySelector('.ac-start');
    var red = home.querySelector('.ac-red');
    if (start) start.setAttribute('href', hero.href);
    if (red) red.setAttribute('href', hero.href);
    var rg = home.querySelector('.ac-roster-grid');
    if (rg) rg.innerHTML = rosterHtml();
  }

  function bindReel() {
    if (!view || view._acBound) return;
    view._acBound = true;
    view.addEventListener('click', function (e) {
      var side = e.target.closest && e.target.closest('.ac-reel .ac-side');
      if (side) {
        e.preventDefault();
        var idx = parseInt(side.getAttribute('data-idx'), 10);
        if (!isNaN(idx) && idx !== heroIdx) {
          heroIdx = idx;
          paintReel();
        }
      }
    });
    view.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var side = e.target.closest && e.target.closest('.ac-reel .ac-side');
      if (side) { e.preventDefault(); side.click(); }
    });
  }

  function collectPool() {
    var out = [];
    var seen = {};
    if (!view) return out;
    var cards = view.querySelectorAll('.home-row .pcard');
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      var t = c.querySelector('.pcard-title');
      if (!t) continue;
      var href = t.getAttribute('href') || '';
      if (!href || seen[href]) continue;
      seen[href] = 1;
      var im = c.querySelector('.img-box img');
      var sub = c.querySelector('.pcard-sub');
      var row = c.closest('.home-row');
      var cat = row && row.querySelector('.sec-head h2');
      out.push({
        href: href,
        title: (t.textContent || '').trim(),
        sub: sub ? (sub.textContent || '').trim() : '',
        cat: cat ? (cat.textContent || '').trim() : '',
        src: im ? im.getAttribute('src') : '',
        orig: im ? im.getAttribute('data-orig') : ''
      });
    }
    return out;
  }

  function buildHome() {
    if (!view) return;
    poolCache = collectPool();
    if (!poolCache.length) return;
    // 主推：有《沙丘3》就居中，否则取第一部
    heroIdx = 0;
    for (var i = 0; i < poolCache.length; i++) {
      if (poolCache[i].title === '沙丘3') { heroIdx = i; break; }
    }
    var hero = poolCache[heroIdx];
    view.innerHTML =
      '<div class="ac-home">' +
        '<section class="ac-stage">' +
          '<div class="ac-screen">' +
            '<div class="ac-sparks" aria-hidden="true">' + sparksHtml() + '</div>' +
            '<div class="ac-floor" aria-hidden="true"></div>' +
            '<div class="ac-diamond" aria-hidden="true"><span>1P</span></div>' +
            '<div class="ac-reel">' + reelHtml() + '</div>' +
            '<div class="ac-actions">' +
              '<a class="ac-start" href="' + esc(hero.href) + '">PRESS START · 开始观影</a>' +
              '<a class="ac-red" href="' + esc(hero.href) + '">立即放映</a>' +
            '</div>' +
          '</div>' +
        '</section>' +
        '<section class="ac-roster">' +
          '<h2 class="ac-roster-title">今晚对战表 <span>· NOW SHOWING</span></h2>' +
          '<div class="ac-roster-grid">' + rosterHtml() + '</div>' +
        '</section>' +
      '</div>';
    bindReel();
  }

  function routeInfo() {
    var raw = (location.hash || '').replace(/^#\/?/, '');
    var parts = raw.split('?')[0].split('/').filter(Boolean);
    var seg = parts[0] || 'home';
    var sub = parts[1] || '';
    return { seg: seg, sub: sub };
  }

  var rafId = 0;
  function scheduleCheck() {
    if (rafId) return;
    rafId = requestAnimationFrame(function () {
      rafId = 0;
      checkView();
    });
  }

  function checkView() {
    if (!isArcade() || !view) {
      document.body.classList.remove('ac-home');
      return;
    }
    var r = routeInfo();
    var home = r.seg === 'home';
    document.body.classList.toggle('ac-home', home);
    if (!home) return;
    if (view.querySelector('.ac-home')) return;
    if (view.querySelector('.home-row')) buildHome();
  }

  function syncRoute() {
    if (!isArcade()) { document.body.classList.remove('ac-home'); return; }
    var r = routeInfo();
    var key = 'home';
    if (r.seg === 'browse') {
      var c = r.sub || 'all';
      key = (c === 'short' || c === 'all') ? 'all' : c;
    }
    var links = document.querySelectorAll('.ac-nav a');
    for (var i = 0; i < links.length; i++) {
      links[i].classList.toggle('is-on', links[i].getAttribute('data-ac') === key);
    }
    var mq = document.querySelector('.ac-mq-text');
    if (mq) {
      var txt = 'SELECT YOUR MOVIE';
      if (r.seg === 'detail') txt = 'NOW PLAYING';
      else if (r.seg === 'search') txt = 'SEARCH PLAYER';
      else if (r.seg === 'browse') txt = 'SELECT YOUR GENRE';
      else if (r.seg === 'history') txt = 'PLAYER HISTORY';
      else if (r.seg !== 'home') txt = 'XIAOYAO ARCADE';
      mq.textContent = txt;
    }
    checkView();
    scheduleCheck();
  }

  function init() {
    view = document.getElementById('view');
    buildToggle();
    if (!isArcade()) return;
    buildHeader();
    buildCabBg();
    applyZoom();
    window.addEventListener('resize', applyZoom);
    window.addEventListener('orientationchange', applyZoom);
    if (view) {
      var ob = new MutationObserver(function () { scheduleCheck(); });
      ob.observe(view, { childList: true });
    }
    var sm = document.getElementById('sourceMenu');
    if (sm && window.MutationObserver) {
      new MutationObserver(function () {
        var b = document.getElementById('acNavSrc');
        if (b) {
          var on = sm.classList.contains('is-open');
          b.classList.toggle('is-on', on);
          b.setAttribute('aria-expanded', String(on));
        }
      }).observe(sm, { attributes: true, attributeFilter: ['class'] });
    }
    window.addEventListener('hashchange', syncRoute);
    syncRoute();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
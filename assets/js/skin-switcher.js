/* =========================================================
   逍遥 XIAOYAO · 影院换肤（全站共用）
   - 导航条右侧「换肤」按钮 → 弹窗选皮肤
   - 十套皮肤：orig 原版黑炭 / 15 / 28 / 35 + 43 / 48 / 49 / 50 / 51 / 54
   - 每日轮换：按本地日期每天自动换一套；手动选定后本地记住，可随时切回「每日轮换」
   - 纯前端：不新增任何网络请求；首屏由 app.html <head> 内联脚本提前落地 data-skin，无闪屏
   - localStorage: xy_skin_v2（有值 = 手动选定；无值 = 跟随每日轮换）
   ========================================================= */
(function () {
  'use strict';
  var THEMES = [
    { id: 'orig', no: '00', name: '原版黑炭', en: 'CLASSIC', desc: '经典原版 · 黑炭顶栏 · 影院红', color: '#0f1216' },
    { id: '15', no: '15', name: '私人放映室', en: 'PROJECTION ROOM', desc: '胶片黑场 · 香槟金 · 衬线排印', color: '#0B0B0D' },
    { id: '28', no: '28', name: '暗夜流媒体', en: 'NOIR STREAM', desc: '纯黑暗场 · 流媒体红 · 圆角卡片', color: '#08080A' },
    { id: '35', no: '35', name: '极光渐变', en: 'AURORA FLUX', desc: '暗紫底 · 极光渐变 · 玻璃卡片', color: '#0F0B1A' },
    { id: '43', no: '43', name: '流光旗舰', en: 'STREAMING FLAGSHIP', desc: 'Apple TV+ 式 · 全屏电影感', color: '#081321' },
    { id: '48', no: '48', name: '假日流媒体', en: 'JOY STREAM', desc: 'Disney+ 式 · 明亮圆角流媒体', color: '#F5FAFF' },
    { id: '49', no: '49', name: '热榜影院', en: 'TOP 10', desc: 'Netflix 式 · 红色标识 + TOP10', color: '#FAFAF8' },
    { id: '50', no: '50', name: '蓝调剧场', en: 'HBO MAX', desc: 'HBO Max 式 · 靛紫光影', color: '#17103A' },
    { id: '51', no: '51', name: '蓝牌影院', en: 'PRIME VIDEO', desc: 'Prime Video 式 · 亮蓝分屏', color: '#ffffff' },
    { id: '54', no: '54', name: '流光电影感 PRO', en: 'APPLE TV+ 2.0', desc: 'Apple TV+ 式 · 白顶栏 + 居中电影感', color: '#F5F5F7' }
  ];
  var ORDER = ['orig', '15', '28', '35', '43', '48', '49', '50', '51', '54'];
  var KEY = 'xy_skin_v2';
  var root = document.documentElement;
  var btn = null, modal = null;

  function has(id) { return ORDER.indexOf(String(id)) >= 0; }
  function cfg(id) { for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === String(id)) return THEMES[i]; return THEMES[0]; }
  function dayNum() { var d = new Date(); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000); }
  function todayId() { return ORDER[((dayNum() % ORDER.length) + ORDER.length) % ORDER.length]; }
  function saved() { try { var v = localStorage.getItem(KEY); return (v && has(v)) ? String(v) : ''; } catch (e) { return ''; } }
  function store(v) { try { if (v) localStorage.setItem(KEY, String(v)); else localStorage.removeItem(KEY); } catch (e) {} }
  function querySkin() { try { var m = /[?&]skin=([a-z0-9]+)/i.exec(location.search); var v = m ? m[1].toLowerCase() : ''; return (v && has(v)) ? v : ''; } catch (e) { return ''; } }
  function curId() { return (root.getAttribute('data-skin') && has(root.getAttribute('data-skin'))) ? root.getAttribute('data-skin') : todayId(); }

  var ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2a8.8 8.8 0 1 0 0 17.6c1.1 0 1.8-.7 1.8-1.6 0-.5-.2-.8-.4-1.2-.2-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6h1.9a4.3 4.3 0 0 0 4.3-4.3c0-4.3-4-7.8-8.8-7.8Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="7.6" cy="11.4" r="1.15" fill="currentColor"/><circle cx="10.2" cy="7.6" r="1.15" fill="currentColor"/><circle cx="14.7" cy="7.4" r="1.15" fill="currentColor"/><circle cx="17.3" cy="10.9" r="1.15" fill="currentColor"/></svg>';

  /* ---------------- 弹窗 ---------------- */
  function buildModal() {
    if (modal) return;
    modal = document.createElement('div');
    modal.id = 'skinModal';
    modal.className = 'xy-sk-modal';
    modal.setAttribute('aria-hidden', 'true');
    var cards = THEMES.map(function (t) {
      return '<button type="button" class="xy-sk-card" data-pick="' + t.id + '" style="--sw:' + t.id + '">' +
        '<span class="xy-sk-pv" style="background-image:url(assets/img/skin-pv-' + t.id + '.jpg)">' +
          '<i class="xy-sk-today">今日</i><em class="xy-sk-cur">当前</em>' +
        '</span>' +
        '<span class="xy-sk-meta">' +
          '<b>' + t.no + ' · ' + t.name + '</b>' +
          '<small>' + t.en + '</small>' +
          '<p>' + t.desc + '</p>' +
        '</span>' +
      '</button>';
    }).join('');
    modal.innerHTML =
      '<div class="xy-sk-mask" data-sk-close></div>' +
      '<div class="xy-sk-dlg" role="dialog" aria-modal="true" aria-labelledby="skinDlgTitle">' +
        '<div class="xy-sk-head">' +
          '<div><span class="xy-sk-k">THEME · 换肤</span><h3 id="skinDlgTitle">选择皮肤</h3></div>' +
          '<button type="button" class="xy-sk-x" data-sk-close aria-label="关闭"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>' +
        '</div>' +
        '<button type="button" class="xy-sk-auto" id="skinAuto" aria-pressed="false">' +
          '<span class="xy-sk-auto-t"><b>每日轮换</b><i>按日期每天自动换一套 · 今日「' + cfg(todayId()).name + '」</i></span>' +
          '<em class="xy-sk-sw"><span></span></em>' +
        '</button>' +
        '<div class="xy-sk-grid">' + cards + '</div>' +
        '<p class="xy-sk-foot">选择后立即生效，并在本机记住；打开「每日轮换」则每天自动轮换一套。</p>' +
      '</div>';
    document.body.appendChild(modal);
    modal.addEventListener('click', function (e) {
      if (e.target.closest('[data-sk-close]')) { closeModal(); return; }
      var card = e.target.closest('[data-pick]');
      if (card) {
        var id = card.getAttribute('data-pick');
        pick(id);
        var c = cfg(id);
        closeModal();
        toast('已切换皮肤：' + c.name + ' ' + c.en);
        return;
      }
      var auto = e.target.closest('#skinAuto');
      if (auto) {
        store('');
        apply(todayId());
        closeModal();
        toast('每日轮换已开启 · 今日：' + cfg(todayId()).name);
      }
    });
    document.addEventListener('keydown', function (e) {
      if ((e.key === 'Escape' || e.keyCode === 27) && modal && modal.classList.contains('is-open')) closeModal();
    });
    if (window.MutationObserver) {
      /* 弹窗内容随皮肤切换同步 */
      new MutationObserver(paint).observe(root, { attributes: true, attributeFilter: ['data-skin'] });
    }
  }

  function openModal() {
    if (!modal) buildModal();
    paint();
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    if (btn) btn.setAttribute('aria-expanded', 'true');
    root.classList.add('xy-sk-open');
  }
  function closeModal() {
    if (!modal) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    root.classList.remove('xy-sk-open');
  }

  /* ---------------- 应用 / 绘制 ---------------- */
  function apply(id) {
    var tid = has(id) ? String(id) : (saved() || todayId());
    var prev = root.getAttribute('data-skin');
    root.setAttribute('data-skin', tid);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', cfg(tid).color);
    paint();
    if (prev !== tid) {
      try { window.dispatchEvent(new CustomEvent('xy:skinchange', { detail: { id: tid } })); } catch (e) {}
    }
  }
  function paint() {
    var cur = curId();
    var today = todayId();
    var auto = !saved();
    var c = cfg(cur);
    if (btn) {
      btn.setAttribute('aria-label', '切换皮肤（当前：' + c.name + '）');
      btn.setAttribute('title', '换肤 · 当前：' + c.name);
      var lab = btn.querySelector('.skin-btn-t');
      if (lab) lab.textContent = c.name;
    }
    if (!modal) return;
    var cards = modal.querySelectorAll('.xy-sk-card');
    for (var i = 0; i < cards.length; i++) {
      var id = cards[i].getAttribute('data-pick');
      cards[i].classList.toggle('is-cur', id === cur);
      cards[i].classList.toggle('is-today', id === today);
    }
    var autoRow = modal.querySelector('#skinAuto');
    if (autoRow) autoRow.setAttribute('aria-pressed', String(auto));
    var autoTxt = modal.querySelector('.xy-sk-auto-t i');
    if (autoTxt) autoTxt.textContent = auto ? ('按日期每天自动换一套 · 今日「' + cfg(today).name + '」') : ('当前已手动选定 · 今日轮换为「' + cfg(today).name + '」');
  }
  function pick(id) {
    if (!has(id)) return;
    store(id);
    apply(id);
  }

  /* ---------------- 轻提示 ---------------- */
  var toastEl = null, toastTimer = 0;
  function toast(msg) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'xy-sk-toast';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('is-on'); }, 2000);
  }

  /* ---------------- 导航条按钮 ---------------- */
  function buildButton() {
    if (btn || document.getElementById('skinBtn')) return;
    var host = document.querySelector('.tb-right');
    if (!host) return;
    btn = document.createElement('button');
    btn.id = 'skinBtn';
    btn.type = 'button';
    btn.className = 'skin-btn';
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = ICON + '<span class="skin-btn-t">换肤</span>';
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (modal && modal.classList.contains('is-open')) closeModal(); else openModal();
    });
    var first = document.getElementById('railSource') || document.getElementById('sourcePill');
    if (first && first.parentNode === host) host.insertBefore(btn, first); else host.insertBefore(btn, host.firstChild);
    paint();
  }

  function init() {
    buildButton();
    buildModal();
    var q = querySkin();
    apply(q || saved() || todayId());
    /* 跨零点自动换肤（仅「每日轮换」模式且没有 ?skin= 覆盖时） */
    setInterval(function () {
      try {
        if (!saved() && !querySkin()) {
          var t = todayId();
          if (curId() !== t) apply(t);
        }
      } catch (e) {}
    }, 60000);
    try {
      window.addEventListener('storage', function (e) {
        if (e.key === KEY) apply(saved() || todayId());
      });
    } catch (e) {}
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && !saved() && !querySkin()) apply(todayId());
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
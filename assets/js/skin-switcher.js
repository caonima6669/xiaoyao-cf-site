/* =========================================================
   逍遥 XIAOYAO · 皮肤切换器（全站共用）
   - 左下角圆形衣服图标按钮：图标随当前皮肤变化
   - 点击弹出「选择皮肤」弹窗：原版 / 街机 / 午夜特快 / 琉璃海馆
   - localStorage: xy.skin.v1  ('arcade' | 'express' | 'aqua'，缺省 = 原版)
   ========================================================= */
(function () {
  'use strict';
  var KEY = 'xy.skin.v1';
  var VALID = { arcade: 1, express: 1, aqua: 1 };
  var NAMES = { orig: '原版', arcade: '街机 ARCADE', express: '午夜特快 EXPRESS', aqua: '琉璃海馆 AQUA DOME' };
  var root = document.documentElement;
  var toggleBtn = null, modal = null;

  function readSkin() {
    try {
      var v = localStorage.getItem(KEY);
      return VALID[v] ? v : 'orig';
    } catch (e) { return 'orig'; }
  }
  // 头部先落地 data-skin，避免首屏闪回原版配色
  var current = readSkin();
  if (current !== 'orig') root.setAttribute('data-skin', current);

  var ICON_O = '<svg class="ico-o" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 3.8 4 6.1l-1.8 3.7 2.9 1.4v8.9h13.8v-8.9l2.9-1.4L20 6.1l-4.2-2.3c-.5 1.6-2 2.6-3.8 2.6s-3.3-1-3.8-2.6Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9.3 7.6c.8.9 1.7 1.3 2.7 1.3s1.9-.4 2.7-1.3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity=".72"/></svg>';
  var ICON_A = '<svg class="ico-a" viewBox="0 0 24 24" shape-rendering="crispEdges" aria-hidden="true"><g fill="currentColor"><rect x="8" y="0" width="8" height="2"/><rect x="6" y="2" width="12" height="2"/><rect x="4" y="4" width="16" height="2"/><rect x="2" y="6" width="20" height="2"/><rect x="0" y="8" width="24" height="2"/><rect x="0" y="10" width="4" height="2"/><rect x="6" y="10" width="12" height="2"/><rect x="20" y="10" width="4" height="2"/><rect x="6" y="12" width="12" height="2"/><rect x="6" y="14" width="12" height="2"/><rect x="6" y="16" width="12" height="2"/><rect x="6" y="18" width="12" height="2"/><rect x="6" y="20" width="12" height="2"/><rect x="6" y="22" width="12" height="2"/></g><rect x="11" y="2" width="2" height="4" fill="#2b1a78"/><rect x="9" y="13" width="6" height="2" fill="#ff7a1a"/><rect x="9" y="17" width="2" height="2" fill="#ff7a1a"/></svg>';
  var ICON_X = '<svg class="ico-x" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 3.8 4 6.1l-1.8 3.7 2.9 1.4v8.9h13.8v-8.9l2.9-1.4L20 6.1l-4.2-2.3c-.5 1.6-2 2.6-3.8 2.6s-3.3-1-3.8-2.6Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8.6 12.2h6.8M8.6 15h6.8" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" opacity=".78"/><circle cx="12" cy="9.1" r="1.15" fill="currentColor"/></svg>';
  var ICON_Q = '<svg class="ico-q" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 3.8 4 6.1l-1.8 3.7 2.9 1.4v8.9h13.8v-8.9l2.9-1.4L20 6.1l-4.2-2.3c-.5 1.6-2 2.6-3.8 2.6s-3.3-1-3.8-2.6Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8.3 16.7c1.25-1.1 2.45-1.1 3.7 0s2.45 1.1 3.7 0" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="16.4" cy="9" r="1" fill="currentColor" opacity=".85"/><circle cx="18.3" cy="6.8" r=".65" fill="currentColor" opacity=".7"/></svg>';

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
          skinOptHtml('express', '午夜特快', 'EXPRESS', '34 号效果图 · 胡桃木黄铜车厢') +
          skinOptHtml('aqua', '琉璃海馆', 'AQUA DOME', '35 号效果图 · 深海穹顶 × 冰蓝玻璃') +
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
    var cur = readSkin();
    if (v === cur) { toggleModal(false); return; }
    try {
      if (v === 'orig') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, v);
    } catch (e) {}
    if (v === 'orig') root.removeAttribute('data-skin'); else root.setAttribute('data-skin', v);
    location.reload();
  }
  function paintToggle() {
    var cur = readSkin();
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-label', '切换皮肤（当前：' + NAMES[cur] + '）');
      toggleBtn.setAttribute('title', '切换皮肤（当前：' + NAMES[cur] + '）');
    }
    if (modal) {
      var opts = modal.querySelectorAll('.skin-opt');
      for (var i = 0; i < opts.length; i++) {
        opts[i].classList.toggle('is-cur', opts[i].getAttribute('data-pick') === cur);
      }
    }
  }
  function buildToggle() {
    if (toggleBtn || document.getElementById('skinToggle')) return;
    toggleBtn = document.createElement('button');
    toggleBtn.id = 'skinToggle';
    toggleBtn.type = 'button';
    toggleBtn.className = 'skin-toggle';
    toggleBtn.setAttribute('aria-haspopup', 'dialog');
    toggleBtn.setAttribute('aria-expanded', 'false');
    toggleBtn.innerHTML = ICON_O + ICON_A + ICON_X + ICON_Q;
    toggleBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      toggleModal(!modal.classList.contains('is-open'));
    });
    document.body.appendChild(toggleBtn);
    buildModal();
    paintToggle();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildToggle);
  else buildToggle();
})();

/* =========================================================
   幕间 MUJIAN — HLS player
   ========================================================= */
(function () {
  'use strict';

  const { Store, Api } = MJ;
  let hlsPromise = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }
  function fmt(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const s = Math.floor(sec % 60);
    const m = Math.floor(sec / 60) % 60;
    const h = Math.floor(sec / 3600);
    const p = (n) => String(n).padStart(2, '0');
    return h > 0 ? h + ':' + p(m) + ':' + p(s) : p(m) + ':' + p(s);
  }
  // 分组线路名：优先线路短名 short，其次 sourceName，再兜底播放标志 from
  function groupLabel(g) {
    const meta = MJ.SOURCE_MAP[g && g.source];
    return (meta && meta.short) || g.sourceName || g.from || '';
  }
  function loadHls() {
    if (window.Hls) return Promise.resolve(window.Hls);
    if (hlsPromise) return hlsPromise;
    hlsPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'assets/vendor/hls.min.js';
      s.async = true;
      s.onload = () => resolve(window.Hls);
      s.onerror = () => reject(new Error('播放内核加载失败'));
      document.head.appendChild(s);
    });
    return hlsPromise;
  }

  class Player {
    constructor(root, opts) {
      this.root = root;
      this.item = opts.item;
      this.onClose = opts.onClose || function () {};
      this.groupIndex = opts.groupIndex || 0;
      this.epIndex = opts.epIndex || 0;
      this.startTime = opts.startTime || 0;
      this.hls = null;
      this.failedGroups = new Set();
      this.currentUrl = '';
      this.duration = 0;
      this.hideTimer = 0;
      this.saveTimer = 0;
      this.nextTimer = 0;
      this.menu = '';
      this.drawerOpen = false;
      this.levels = [];
      this.volume = Number(localStorage.getItem(MJ.KEYS.volume) || 0.8);
      this.muted = localStorage.getItem(MJ.KEYS.muted) === '1';
      this.speed = Number(localStorage.getItem(MJ.KEYS.speed) || 1);
      this.render();
      this.bind();
      this.load(this.groupIndex, this.epIndex, true, this.startTime);
      document.body.classList.add('is-playing');
    }

    render() {
      const it = this.item;
      const pic = Api.imgUrl(it.pic);
      this.root.className = 'pl-root';
      this.root.innerHTML = `
        <div class="pl-bg" style="${pic ? 'background-image:url(&quot;' + esc(pic) + '&quot;)' : ''}"></div>
        <header class="pl-top">
          <button class="pl-icon pl-back" type="button" data-act="close" aria-label="关闭播放器">
            <svg><use href="#i-arrow-left"/></svg><span>返回</span>
          </button>
          <div class="pl-heading">
            <h2>${esc(it.name)}</h2>
            <p><span class="pl-src">${esc(it.sourceName || '')}</span><span class="pl-epname"></span></p>
          </div>
          <button class="pl-epbtn" type="button" data-act="episodes">
            <svg><use href="#i-list"/></svg><span>选集</span>
          </button>
        </header>

        <div class="pl-stage">
          <video playsinline webkit-playsinline preload="metadata"></video>
          <div class="pl-center">
            <button type="button" class="pl-bigplay" data-act="toggle" aria-label="播放">
              <svg class="ic-play"><use href="#i-play"/></svg>
              <svg class="ic-pause"><use href="#i-pause"/></svg>
            </button>
          </div>
          <div class="pl-spinner"><i></i><span>LOADING</span></div>
          <div class="pl-error">
            <svg><use href="#i-info"/></svg>
            <p class="pl-error-msg">播放失败</p>
            <div><button type="button" data-act="retry">重试</button><button type="button" data-act="lines">换线路</button></div>
          </div>
          <div class="pl-next">
            <p>即将播放下一集</p>
            <span class="pl-next-name"></span>
            <div><button type="button" data-act="nextnow">立即播放</button><button type="button" data-act="cancelnext">取消</button></div>
          </div>

          <div class="pl-controls">
            <div class="pl-progress" data-progress>
              <div class="pl-buffer"></div>
              <div class="pl-played"><i></i></div>
              <div class="pl-tip">00:00</div>
            </div>
            <div class="pl-btns">
              <button class="pl-icon" type="button" data-act="toggle" aria-label="播放/暂停"><svg class="ic-pause"><use href="#i-pause"/></svg><svg class="ic-play"><use href="#i-play"/></svg></button>
              <button class="pl-icon" type="button" data-act="prev" aria-label="上一集"><svg><use href="#i-prev"/></svg></button>
              <button class="pl-icon" type="button" data-act="next" aria-label="下一集"><svg><use href="#i-next"/></svg></button>
              <span class="pl-time"><b>00:00</b><i>/</i><span>00:00</span></span>
              <span class="pl-spacer"></span>
              <div class="pl-volume">
                <button class="pl-icon" type="button" data-act="mute" aria-label="静音"><svg class="ic-vol"><use href="#i-volume"/></svg><svg class="ic-muted"><use href="#i-mute"/></svg></button>
                <input type="range" min="0" max="1" step="0.02" value="${this.volume}" aria-label="音量">
              </div>
              <div class="pl-pop-wrap">
                <button class="pl-textbtn" type="button" data-act="speed">1.0×</button>
                <div class="pl-pop" data-menu="speed"></div>
              </div>
              <div class="pl-pop-wrap">
                <button class="pl-textbtn" type="button" data-act="quality">画质</button>
                <div class="pl-pop" data-menu="quality"></div>
              </div>
              <button class="pl-icon" type="button" data-act="pip" aria-label="画中画"><svg><use href="#i-pip"/></svg></button>
              <button class="pl-icon" type="button" data-act="full" aria-label="全屏"><svg class="ic-full"><use href="#i-full"/></svg><svg class="ic-exitfull"><use href="#i-exitfull"/></svg></button>
            </div>
          </div>
        </div>

        <aside class="pl-drawer">
          <div class="pl-drawer-head"><div><span>选集</span><small>EPISODES</small></div><button type="button" data-act="episodes" aria-label="关闭选集"><svg><use href="#i-close"/></svg></button></div>
          <div class="pl-groups"></div>
          <div class="pl-eps"></div>
        </aside>
        <div class="pl-drawer-veil" data-act="episodes"></div>
      `;
      this.video = this.root.querySelector('video');
      this.progress = this.root.querySelector('[data-progress]');
      this.played = this.root.querySelector('.pl-played');
      this.buffer = this.root.querySelector('.pl-buffer');
      this.tip = this.root.querySelector('.pl-tip');
      this.timeNow = this.root.querySelector('.pl-time b');
      this.timeTotal = this.root.querySelector('.pl-time span');
      this.spinner = this.root.querySelector('.pl-spinner');
      this.errorBox = this.root.querySelector('.pl-error');
      this.errorMsg = this.root.querySelector('.pl-error-msg');
      this.nextBox = this.root.querySelector('.pl-next');
      this.nextName = this.root.querySelector('.pl-next-name');
      this.epNameEl = this.root.querySelector('.pl-epname');
      this.speedBtn = this.root.querySelector('[data-act="speed"]');
      this.qualityBtn = this.root.querySelector('[data-act="quality"]');
      this.volumeInput = this.root.querySelector('.pl-volume input');
      this.renderDrawer();
      this.renderSpeed();
    }

    bind() {
      this.root.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-act]');
        if (btn) {
          const act = btn.dataset.act;
          if (act === 'close') this.close();
          else if (act === 'toggle') this.toggle();
          else if (act === 'prev') this.step(-1);
          else if (act === 'next') this.step(1);
          else if (act === 'mute') this.toggleMute();
          else if (act === 'speed') this.toggleMenu('speed');
          else if (act === 'quality') this.toggleMenu('quality');
          else if (act === 'pip') this.pip();
          else if (act === 'full') this.fullscreen();
          else if (act === 'episodes') this.toggleDrawer();
          else if (act === 'retry') { this.failedGroups.delete(this.groupIndex); this.load(this.groupIndex, this.epIndex, true, this.video.currentTime, true); }
          else if (act === 'lines') this.toggleDrawer();
          else if (act === 'nextnow') this.step(1);
          else if (act === 'cancelnext') this.cancelNext();
          return;
        }
        // 选集抽屉：点空白/标题区也能收起（手机上抽屉铺满时尤其需要）
        if (e.target.closest('.pl-drawer') && !e.target.closest('.pl-eps, .pl-groups')) {
          this.toggleDrawer();
          return;
        }
        if (e.target.closest('[data-ep]')) {
          const b = e.target.closest('[data-ep]');
          this.load(Number(b.dataset.g), Number(b.dataset.e), true);
        }
        if (e.target.closest('[data-group]')) {
          const b = e.target.closest('[data-group]');
          this.setGroup(Number(b.dataset.group));
        }
        if (e.target.closest('[data-speed]')) {
          const b = e.target.closest('[data-speed]');
          this.setSpeed(Number(b.dataset.speed));
          this.closeMenu();
        }
        if (e.target.closest('[data-level]')) {
          const b = e.target.closest('[data-level]');
          this.setLevel(Number(b.dataset.level));
          this.closeMenu();
        }
      });

      this.video.addEventListener('loadedmetadata', () => {
        this.duration = this.video.duration || 0;
        this.timeTotal.textContent = fmt(this.duration);
        if (this.startTime > 1 && this.startTime < this.duration - 5) {
          this.video.currentTime = this.startTime;
          this.startTime = 0;
        }
        this.applyVolume();
        this.video.playbackRate = this.speed;
      });
      this.video.addEventListener('timeupdate', () => this.onTime());
      this.video.addEventListener('progress', () => this.onBuffer());
      this.video.addEventListener('waiting', () => {
        this.root.classList.remove('is-playing');
        this.root.classList.add('is-loading');
      });
      this.video.addEventListener('playing', () => {
        this.root.classList.remove('is-loading');
        this.root.classList.add('is-playing');
        this.root.classList.remove('is-paused');
        this.updatePlayIcons();
      });
      this.video.addEventListener('pause', () => {
        this.root.classList.add('is-paused');
        this.root.classList.remove('is-playing');
        this.updatePlayIcons();
        this.save(true);
        this.showControls();
      });
      this.video.addEventListener('ended', () => this.onEnded());
      this.video.addEventListener('error', () => {
        // 清空 src / 销毁 hls 触发的伪 error（currentSrc 为空）不算线路失败
        if (!this.currentUrl || !this.video.currentSrc) return;
        this.handleLineFail();
      });

      this.bindProgress();
      this.volumeInput.addEventListener('input', () => {
        this.volume = Number(this.volumeInput.value);
        this.muted = this.volume === 0;
        this.applyVolume();
        localStorage.setItem(MJ.KEYS.volume, String(this.volume));
      });

      this.root.addEventListener('mousemove', () => this.showControls());
      this.root.addEventListener('touchstart', () => this.showControls(), { passive: true });
      this.root.addEventListener('mouseleave', () => { if (!this.video.paused) this.hideControls(); });

      this.keyHandler = (e) => {
        if (e.target.matches('input,textarea')) return;
        if (e.key === ' ' || e.key === 'k') { e.preventDefault(); this.toggle(); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); this.seekBy(-10); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); this.seekBy(10); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); this.setVolume(Math.min(1, this.volume + 0.05)); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); this.setVolume(Math.max(0, this.volume - 0.05)); }
        else if (e.key === 'f' || e.key === 'F') this.fullscreen();
        else if (e.key === 'm' || e.key === 'M') this.toggleMute();
        else if (e.key === 'e' || e.key === 'E') this.toggleDrawer();
        else if (e.key === 'Escape') {
          if (this.menu) this.closeMenu();
          else if (this.drawerOpen) this.toggleDrawer();
          else if (document.fullscreenElement) document.exitFullscreen();
          else this.close();
        }
      };
      document.addEventListener('keydown', this.keyHandler);
      this.fsHandler = () => {
        const on = !!document.fullscreenElement;
        this.root.classList.toggle('is-fullscreen', on);
        this.root.querySelector('.ic-full').style.display = on ? 'none' : '';
        this.root.querySelector('.ic-exitfull').style.display = on ? '' : 'none';
      };
      document.addEventListener('fullscreenchange', this.fsHandler);
    }

    renderDrawer() {
      const groups = this.item.groups || [];
      const gwrap = this.root.querySelector('.pl-groups');
      const ew = this.root.querySelector('.pl-eps');
      if (!groups.length) {
        gwrap.innerHTML = '';
        ew.innerHTML = '<p class="pl-empty">暂无可用播放地址</p>';
        return;
      }
      gwrap.innerHTML = groups.map((g, i) => {
        const label = groupLabel(g) || ('线路 ' + (i + 1));
        return `
        <button type="button" data-group="${i}" class="${i === this.groupIndex ? 'is-on' : ''}">
          ${esc(label)}<small>${g.episodes.length} 集</small>
        </button>`;
      }).join('');
      this.renderEpisodes();
    }

    renderEpisodes() {
      const groups = this.item.groups || [];
      const g = groups[this.groupIndex];
      const ew = this.root.querySelector('.pl-eps');
      if (!g) { ew.innerHTML = ''; return; }
      ew.innerHTML = g.episodes.map((ep, i) => `
        <button type="button" data-g="${this.groupIndex}" data-e="${i}" class="${i === this.epIndex ? 'is-on' : ''}" title="${esc(ep.name)}">
          <span>${esc(ep.name)}</span>
        </button>`).join('');
      if (this.drawerOpen) this.scrollActiveEp(60);
    }

    scrollActiveEp(delay) {
      setTimeout(() => {
        const list = this.root.querySelector('.pl-eps');
        const active = list && list.querySelector('.is-on');
        if (!list || !active) return;
        list.scrollTop = Math.max(0, active.offsetTop - list.clientHeight / 2 + active.offsetHeight / 2);
      }, delay || 0);
    }

    setGroup(gi) {
      if (!this.item.groups[gi]) return;
      this.groupIndex = gi;
      this.epIndex = 0;
      [...this.root.querySelectorAll('[data-group]')].forEach((b) => b.classList.toggle('is-on', Number(b.dataset.group) === gi));
      this.renderEpisodes();
      this.load(gi, 0, true);
    }

    async load(gi, ei, autoplay, startTime, force) {
      const group = this.item.groups && this.item.groups[gi];
      if (!group || !group.episodes[ei]) {
        this.showError('该线路暂无可播放剧集');
        return;
      }
      this.groupIndex = gi;
      this.epIndex = ei;
      const ep = group.episodes[ei];
      this.currentUrl = ep.url;
      this.startTime = startTime || 0;
      this.epNameEl.textContent = ep.name;
      const srcEl = this.root.querySelector('.pl-src');
      if (srcEl) srcEl.textContent = groupLabel(group);
      this.renderEpisodes();
      this.errorBox.classList.remove('is-on');
      this.nextBox.classList.remove('is-on');
      this.cancelNext();
      this.root.classList.add('is-loading');
      this.root.classList.remove('is-paused');
      this.video.pause();
      this.destroyHls();
      this.levels = [];
      this.closeMenu();
      this.renderQuality();
      this.video.removeAttribute('src');
      this.video.load();
      this.updateMediaSession(ep.name);

      /* 纯直连：不再经 /api/proxy 代理播放（m3u8、分片、key 全部由浏览器直连上游 CDN）。
         http:// 在 https 页面会被当作混合内容拦掉；巨量（jimaoys*）校验 www Referer、浏览器直连必 403。
         这两类地址直接判定不可用，自动换下一条线路。 */
      if (/^http:\/\//i.test(ep.url) || /^https?:\/\/(?:[^/]*\.)?jimaoys\d+\.com\//i.test(ep.url)) {
        this.handleLineFail();
        return;
      }
      const url = ep.url;
      const isHls = /\.m3u8|m3u8/i.test(ep.url);

      if (isHls) {
        try {
          await loadHls();
          if (this.groupIndex !== gi || this.epIndex !== ei || this.currentUrl !== ep.url) return;
          if (!window.Hls || !window.Hls.isSupported()) {
            this.video.src = url;
            if (autoplay) this.safePlay();
            return;
          }
          const Hls = window.Hls;
          const hls = new Hls({
            enableWorker: true,
            lowLatencyMode: false,
            backBufferLength: 30,
            maxBufferLength: 32,
            maxMaxBufferLength: 60,
            manifestLoadingTimeOut: 12000,
            levelLoadingTimeOut: 12000,
            fragLoadingTimeOut: 20000,
          });
          this.hls = hls;
          hls.loadSource(url);
          hls.attachMedia(this.video);
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            this.levels = hls.levels || [];
            this.renderQuality();
            if (autoplay) this.safePlay();
          });
          hls.on(Hls.Events.ERROR, (evt, data) => {
            if (!data || !data.fatal) return;
            if (this.hls !== hls) return;
            this.handleLineFail();
          });
        } catch (err) {
          this.showError('播放内核加载失败');
        }
      } else {
        this.video.src = url;
        if (autoplay) this.safePlay();
      }
    }

    /* 直连失败：把当前线路记为不可用，自动换到下一条还没失败过的线路（同集数，越界取最后一集）；
       全部线路都失败才弹错误框。不再有代理回退。 */
    handleLineFail() {
      const groups = this.item.groups || [];
      if (!groups.length) { this.showError('该片源暂无可播放线路'); return; }
      this.failedGroups.add(this.groupIndex);
      let nextGi = -1;
      for (let k = 1; k < groups.length; k++) {
        const cand = (this.groupIndex + k) % groups.length;
        if (this.failedGroups.has(cand)) continue;
        const g = groups[cand];
        if (g && g.episodes && g.episodes.length) { nextGi = cand; break; }
      }
      if (nextGi === -1) {
        this.showError('已试过的线路都不支持直连播放，换一部或稍后再试');
        return;
      }
      const nextGroup = groups[nextGi];
      const label = groupLabel(nextGroup) || ('线路 ' + (nextGi + 1));
      if (MJ.toast) MJ.toast('当前线路不支持直连，已自动切换到「' + label + '」');
      this.groupIndex = nextGi;
      this.epIndex = Math.min(this.epIndex, nextGroup.episodes.length - 1);
      [...this.root.querySelectorAll('[data-group]')].forEach((b) => b.classList.toggle('is-on', Number(b.dataset.group) === nextGi));
      this.renderEpisodes();
      this.load(nextGi, this.epIndex, true);
    }

    destroyHls() {
      if (this.hls) {
        try { this.hls.destroy(); } catch (_) {}
        this.hls = null;
      }
    }

    safePlay() {
      const p = this.video.play();
      if (p && p.catch) p.catch(() => { this.root.classList.add('is-paused'); });
    }
    toggle() {
      if (this.video.paused) this.safePlay();
      else this.video.pause();
    }
    seekBy(d) {
      if (!this.video.duration) return;
      this.video.currentTime = Math.max(0, Math.min(this.video.duration, this.video.currentTime + d));
      this.showControls();
    }
    step(dir) {
      const groups = this.item.groups || [];
      let gi = this.groupIndex, ei = this.epIndex + dir;
      if (ei >= groups[gi].episodes.length) {
        if (gi + 1 < groups.length) { gi += 1; ei = 0; }
        else { ei = groups[gi].episodes.length - 1; }
      }
      if (ei < 0) {
        if (gi - 1 >= 0) { gi -= 1; ei = groups[gi].episodes.length - 1; }
        else ei = 0;
      }
      this.load(gi, ei, true);
    }

    bindProgress() {
      const bar = this.progress;
      let dragging = false;
      const ratio = (e) => {
        const r = bar.getBoundingClientRect();
        return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      };
      const preview = (e) => {
        if (!this.duration) return;
        const r = ratio(e);
        const t = r * this.duration;
        this.tip.textContent = fmt(t);
        this.tip.style.left = (r * 100) + '%';
      };
      bar.addEventListener('pointerdown', (e) => {
        dragging = true;
        bar.setPointerCapture(e.pointerId);
        preview(e);
        if (this.duration) this.video.currentTime = ratio(e) * this.duration;
      });
      bar.addEventListener('pointermove', (e) => {
        preview(e);
        if (dragging && this.duration) {
          this.video.currentTime = ratio(e) * this.duration;
        }
      });
      bar.addEventListener('pointerup', () => { dragging = false; });
      bar.addEventListener('pointercancel', () => { dragging = false; });
    }

    onTime() {
      const d = this.video.duration || this.duration || 0;
      const t = this.video.currentTime || 0;
      const r = d ? Math.min(100, (t / d) * 100) : 0;
      this.played.style.width = r + '%';
      this.timeNow.textContent = fmt(t);
      if (d) this.timeTotal.textContent = fmt(d);
      if (Date.now() - this.saveTimer > 5000) { this.saveTimer = Date.now(); this.save(); }
    }
    onBuffer() {
      const d = this.video.duration || 0;
      if (!d || !this.video.buffered.length) return;
      const end = this.video.buffered.end(this.video.buffered.length - 1);
      this.buffer.style.width = Math.min(100, (end / d) * 100) + '%';
    }
    setVolume(v) {
      this.volume = Math.max(0, Math.min(1, v));
      this.muted = this.volume === 0;
      this.volumeInput.value = this.volume;
      this.applyVolume();
      localStorage.setItem(MJ.KEYS.volume, String(this.volume));
    }
    toggleMute() {
      this.muted = !this.muted;
      this.applyVolume();
      localStorage.setItem(MJ.KEYS.muted, this.muted ? '1' : '0');
    }
    applyVolume() {
      this.video.volume = this.volume;
      this.video.muted = this.muted;
      this.root.classList.toggle('is-muted', this.muted || this.volume === 0);
    }
    setSpeed(s) {
      this.speed = s;
      this.video.playbackRate = s;
      this.speedBtn.textContent = s.toFixed(1) + '×';
      localStorage.setItem(MJ.KEYS.speed, String(s));
      this.renderSpeed();
    }
    renderSpeed() {
      const menu = this.root.querySelector('[data-menu="speed"]');
      menu.innerHTML = [0.5, 0.75, 1, 1.25, 1.5, 2].map((s) =>
        `<button type="button" data-speed="${s}" class="${s === this.speed ? 'is-on' : ''}">${s.toFixed(2).replace(/0$/, '')}×</button>`).join('');
      this.speedBtn.textContent = this.speed.toFixed(1) + '×';
    }
    renderQuality() {
      const menu = this.root.querySelector('[data-menu="quality"]');
      if (!this.levels || this.levels.length < 2) {
        this.qualityBtn.style.display = 'none';
        return;
      }
      this.qualityBtn.style.display = '';
      menu.innerHTML = `<button type="button" data-level="-1" class="is-on">自动</button>` +
        this.levels.map((l, i) => `<button type="button" data-level="${i}">${l.height ? l.height + 'P' : Math.round(l.bitrate / 1000) + 'K'}</button>`).join('');
    }
    setLevel(i) {
      if (!this.hls) return;
      this.hls.currentLevel = i;
      [...this.root.querySelectorAll('[data-level]')].forEach((b) => b.classList.toggle('is-on', Number(b.dataset.level) === i));
    }
    toggleMenu(name) {
      if (this.menu === name) { this.closeMenu(); return; }
      this.menu = name;
      this.root.querySelectorAll('.pl-pop').forEach((m) => m.classList.toggle('is-open', m.dataset.menu === name));
      this.showControls();
    }
    closeMenu() {
      this.menu = '';
      this.root.querySelectorAll('.pl-pop').forEach((m) => m.classList.remove('is-open'));
    }

    toggleDrawer() {
      this.drawerOpen = !this.drawerOpen;
      this.root.classList.toggle('is-drawer', this.drawerOpen);
      if (this.drawerOpen) {
        this.renderEpisodes();
        this.scrollActiveEp(100);
      }
    }

    async fullscreen() {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await this.root.requestFullscreen();
      } catch (_) {}
    }
    async pip() {
      try {
        if (document.pictureInPictureElement) await document.exitPictureInPicture();
        else await this.video.requestPictureInPicture();
      } catch (_) {
        MJ.toast && MJ.toast('当前浏览器不支持画中画');
      }
    }

    showControls() {
      this.root.classList.remove('is-idle');
      clearTimeout(this.hideTimer);
      if (!this.video.paused) {
        this.hideTimer = setTimeout(() => {
          if (!this.menu && !this.drawerOpen) this.root.classList.add('is-idle');
        }, 2800);
      }
    }
    hideControls() {
      if (!this.menu && !this.drawerOpen) this.root.classList.add('is-idle');
    }
    updatePlayIcons() {
      this.root.classList.toggle('is-paused', this.video.paused);
    }
    showError(msg) {
      this.root.classList.remove('is-loading');
      this.errorMsg.textContent = msg || '播放失败';
      this.errorBox.classList.add('is-on');
    }
    onEnded() {
      this.save(true);
      const groups = this.item.groups || [];
      const hasNext = this.epIndex + 1 < (groups[this.groupIndex] || { episodes: [] }).episodes.length || this.groupIndex + 1 < groups.length;
      if (!hasNext) return;
      let ni = this.epIndex + 1, ng = this.groupIndex;
      if (ni >= groups[ng].episodes.length) { ng += 1; ni = 0; }
      this.nextName.textContent = groups[ng].episodes[ni].name;
      this.nextBox.classList.add('is-on');
      let t = 6;
      const tick = () => {
        t -= 1;
        this.nextBox.querySelector('p').textContent = t > 0 ? t + ' 秒后播放下一集' : '正在播放…';
        if (t <= 0) { this.load(ng, ni, true); }
        else this.nextTimer = setTimeout(tick, 1000);
      };
      this.nextTimer = setTimeout(tick, 1000);
    }
    cancelNext() {
      clearTimeout(this.nextTimer);
      this.nextBox.classList.remove('is-on');
      this.nextBox.querySelector('p').textContent = '即将播放下一集';
    }

    updateMediaSession(epName) {
      if (!('mediaSession' in navigator)) return;
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: this.item.name + ' · ' + epName,
          artist: '逍遥 XIAOYAO',
          album: this.item.typeName || '',
          artwork: this.item.pic ? [{ src: Api.imgUrl(this.item.pic), sizes: '512x512', type: 'image/jpeg' }] : [],
        });
        navigator.mediaSession.setActionHandler('play', () => this.safePlay());
        navigator.mediaSession.setActionHandler('pause', () => this.video.pause());
        navigator.mediaSession.setActionHandler('previoustrack', () => this.step(-1));
        navigator.mediaSession.setActionHandler('nexttrack', () => this.step(1));
      } catch (_) {}
    }

    save(force) {
      if (!this.item.groups || !this.video.duration) return;
      const group = this.item.groups[this.groupIndex];
      if (!group) return;
      const ep = group.episodes[this.epIndex];
      Store.saveHistory({
        key: this.item.key,
        source: this.item.source,
        sourceName: this.item.sourceName,
        id: this.item.id,
        name: this.item.name,
        pic: this.item.pic,
        year: this.item.year,
        typeName: this.item.typeName,
        remarks: this.item.remarks,
        snapshot: Store.snapshot(this.item),
        groupIndex: this.groupIndex,
        epIndex: this.epIndex,
        epName: ep ? ep.name : '',
        time: this.video.currentTime || 0,
        duration: this.video.duration || 0,
      });
    }

    close() {
      this.save(true);
      clearTimeout(this.hideTimer);
      clearTimeout(this.nextTimer);
      document.removeEventListener('keydown', this.keyHandler);
      document.removeEventListener('fullscreenchange', this.fsHandler);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      this.video.pause();
      this.destroyHls();
      this.video.removeAttribute('src');
      this.video.load();
      this.root.remove();
      document.body.classList.remove('is-playing');
      this.onClose();
    }
  }

  MJ.Player = Player;
  MJ.loadHls = loadHls;
})();

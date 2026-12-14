/* =========================================================
   逍遥 XIAOYAO — HLS player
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
  const warmedHosts = new Set();
  function preconnect(rawUrl) {
    try {
      const u = new URL(rawUrl, location.href);
      if (warmedHosts.has(u.origin) || !/^https?:$/.test(u.protocol)) return;
      warmedHosts.add(u.origin);
      ['preconnect', 'dns-prefetch'].forEach((rel) => {
        const l = document.createElement('link');
        l.rel = rel; l.href = u.origin; l.crossOrigin = 'anonymous';
        document.head.appendChild(l);
      });
    } catch (_) {}
  }
  // HLS.js pulls fragments one at a time. Warm the coming segments over
  // parallel connections so the CDN edge, DNS and the browser cache are ready
  // before the player asks for them. Cheap and safe: failures are ignored.
  const warmed = new Set();
  function warmSegments(hls, details, limit) {
    if (!details || !details.fragments) return;
    const frags = details.fragments;
    const start = Math.max(0, frags.findIndex((f) => f.sn > 0));
    const list = frags.slice(start, start + (limit || 6));
    list.forEach((f) => {
      if (!f || !f.url || warmed.has(f.url)) return;
      warmed.add(f.url);
      preconnect(f.url);
      fetch(f.url, { mode: 'cors', cache: 'force-cache' }).catch(() => {});
    });
    if (warmed.size > 300) warmed.clear();
  }

  // Manifest pre-flight: start the m3u8 request while hls.js is still loading,
  // then read the playlist ourselves so the first segments can be warmed in
  // parallel instead of one after another.
  const manifestWarm = new Map();
  function fetchText(url, timeout) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout || 8000) : 0;
    return fetch(url, { mode: 'cors', cache: 'force-cache', signal: ctrl ? ctrl.signal : undefined })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error('http ' + r.status))))
      .finally(() => { if (timer) clearTimeout(timer); });
  }
  function warmManifest(url) {
    if (!url) return Promise.resolve('');
    if (manifestWarm.has(url)) return manifestWarm.get(url);
    const p = fetchText(url, 8000).then((text) => {
      warmPlaylist(text, url, 4);
      return text;
    }).catch(() => '');
    manifestWarm.set(url, p);
    if (manifestWarm.size > 60) manifestWarm.clear();
    return p;
  }
  function absUrl(u, base) {
    try { return new URL(u, base).href; } catch (_) { return ''; }
  }
  const timelineCache = new Map();
  function parseTimeline(text, baseUrl) {
    const lines = text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    const segs = [];
    let t = 0;
    let dur = 0;
    for (const line of lines) {
      const m = /^#EXTINF:([0-9.]+)/.exec(line);
      if (m) { dur = parseFloat(m[1]) || 0; continue; }
      if (line.startsWith('#')) continue;
      const u = absUrl(line, baseUrl);
      if (!u) continue;
      const d = dur || 4;
      segs.push({ t, d, u });
      t += d;
      dur = 0;
    }
    if (segs.length) {
      timelineCache.set(baseUrl, segs);
      if (timelineCache.size > 8) timelineCache.delete(timelineCache.keys().next().value);
    }
    return segs;
  }
  function prefetchUrl(u) {
    if (!u || warmed.has(u)) return;
    warmed.add(u);
    preconnect(u);
    fetch(u, { mode: 'cors', cache: 'force-cache' }).catch(() => {});
  }
  // Dragging the progress bar can pre-warm the segment the user is jumping to.
  function warmAtTime(url, time) {
    try {
      const segs = timelineCache.get(url) || [...timelineCache.values()].pop();
      if (!segs || !segs.length) return;
      let i = segs.findIndex((x) => time >= x.t && time < x.t + x.d);
      if (i < 0) i = segs.length - 1;
      segs.slice(Math.max(0, i - 1), i + 3).forEach((x) => prefetchUrl(x.u));
    } catch (_) {}
  }

  // Follow one master-playlist hop, then warm the leading media segments.
  function warmPlaylist(text, baseUrl, limit) {
    if (!text || typeof text !== 'string') return Promise.resolve(0);
    const lines = text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    const isMaster = /#EXT-X-STREAM-INF/i.test(text);
    if (isMaster) {
      const idx = lines.findIndex((l) => /#EXT-X-STREAM-INF/i.test(l));
      const variant = lines.slice(idx + 1).find((l) => l && !l.startsWith('#'));
      if (!variant) return Promise.resolve(0);
      const vurl = absUrl(variant, baseUrl);
      preconnect(vurl);
      const cacheKey = 'v:' + vurl;
      if (!manifestWarm.has(cacheKey)) {
        manifestWarm.set(cacheKey, fetchText(vurl, 8000).then((t2) => warmPlaylist(t2, vurl, limit)).catch(() => ''));
      }
      return manifestWarm.get(cacheKey);
    }
    const timeline = parseTimeline(text, baseUrl);
    const urls = timeline.slice(0, limit || 4).map((x) => x.u).filter(Boolean);
    urls.forEach(prefetchUrl);
    return Promise.resolve(urls.length);
  }

  function hlsConfig() {
    return {
      enableWorker: true,
      lowLatencyMode: false,
      // Start on the lightest rendition and let ABR climb: first frame is much faster.
      startLevel: 0,
      capLevelToPlayerSize: true,
      testBandwidth: false,
      abrEwmaDefaultEstimate: 1500000,
      // Start fast: a short forward buffer is enough for the first frames,
      // then ABR keeps extending it while playing.
      maxBufferLength: 12,
      maxMaxBufferLength: 30,
      maxBufferSize: 32 * 1000 * 1000,
      backBufferLength: 20,
      startFragPrefetch: true,
      maxFragLookUpTolerance: 0.25,
      maxBufferHole: 0.2,
      highBufferWatchdogPeriod: 2,
      nudgeMaxRetry: 8,
      manifestLoadingTimeOut: 8000,
      manifestLoadingMaxRetry: 4,
      manifestLoadingRetryDelay: 400,
      levelLoadingTimeOut: 8000,
      levelLoadingMaxRetry: 4,
      levelLoadingRetryDelay: 400,
      fragLoadingTimeOut: 12000,
      fragLoadingMaxRetry: 8,
      fragLoadingRetryDelay: 350,
      fragLoadingMaxRetryDelay: 3000,
    };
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
      this.usingProxy = false;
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
            <div><button type="button" data-act="retry">重试</button><button type="button" data-act="proxy">代理播放</button></div>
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
          <div class="pl-drawer-head"><div><span>选集</span><small>EPISODES</small></div><button type="button" data-act="episodes-close" aria-label="关闭选集"><span>关闭选集</span><svg><use href="#i-close"/></svg></button></div>
          <div class="pl-groups"></div>
          <div class="pl-eps"></div>
        </aside>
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
          else if (act === 'episodes') this.openDrawer();
          else if (act === 'episodes-close') this.closeDrawer();
          else if (act === 'retry') this.load(this.groupIndex, this.epIndex, true, this.video.currentTime, true);
          else if (act === 'proxy') { this.usingProxy = true; this.start(this.currentUrl, true, this.video.currentTime); }
          else if (act === 'nextnow') this.step(1);
          else if (act === 'cancelnext') this.cancelNext();
          return;
        }
        if (e.target.closest('[data-ep]')) {
          const b = e.target.closest('[data-ep]');
          this.load(Number(b.dataset.g), Number(b.dataset.e), true);
          this.closeDrawer();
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
      this.video.addEventListener('seeking', () => {
        if (this.video.readyState < 3) this.root.classList.add('is-loading');
      });
      this.video.addEventListener('seeked', () => {
        if (!this.video.seeking && this.video.readyState >= 3) this.root.classList.remove('is-loading');
      });
      this.video.addEventListener('playing', () => {
        this.root.classList.remove('is-loading');
        this.root.classList.add('is-playing');
        this.root.classList.remove('is-paused');
        this.errorBox.classList.remove('is-on');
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
        if (!this.usingProxy && this.currentUrl) {
          this.usingProxy = true;
          this.start(this.currentUrl, true, this.video.currentTime);
        }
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
        else if (e.key === 'e' || e.key === 'E') this.openDrawer();
        else if (e.key === 'Escape') {
          if (this.menu) this.closeMenu();
          else if (this.drawerOpen) this.closeDrawer();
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
      gwrap.innerHTML = groups.map((g, i) => `
        <button type="button" data-group="${i}" class="${i === this.groupIndex ? 'is-on' : ''}">
          ${esc(g.from || '线路' + (i + 1))}<small>${g.episodes.length} 集</small>
        </button>`).join('');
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
      const active = ew.querySelector('.is-on');
      if (active && this.drawerOpen) {
        setTimeout(() => this.scrollEpisodesTo(active, true), 60);
      }
    }

    scrollEpisodesTo(active, smooth) {
      const box = this.root.querySelector('.pl-eps');
      if (!box || !active) return;
      const br = box.getBoundingClientRect();
      const ar = active.getBoundingClientRect();
      const top = box.scrollTop + (ar.top - br.top) - (box.clientHeight - ar.height) / 2;
      try { box.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' }); }
      catch (_) { box.scrollTop = Math.max(0, top); }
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
      this.usingProxy = false;
      this.startTime = startTime || 0;
      this.epNameEl.textContent = ep.name;
      this.renderEpisodes();
      this.errorBox.classList.remove('is-on');
      this.nextBox.classList.remove('is-on');
      this.cancelNext();
      this.root.classList.add('is-loading');
      this.root.classList.remove('is-paused');
      this.video.pause();
      this.destroyHls();
      this.video.removeAttribute('src');
      this.video.load();
      this.updateMediaSession(ep.name);

      const url = /^http:\/\//i.test(ep.url) ? Api.proxyUrl(ep.url) : ep.url;
      if (/^http:\/\//i.test(ep.url)) this.usingProxy = true;
      const isHls = /\.m3u8|m3u8/i.test(ep.url);

      // Warm the next episode's manifest in the background so switching
      // episodes feels instant.
      const nextEp = group.episodes[ei + 1] ||
        (this.item.groups && this.item.groups[gi + 1] && this.item.groups[gi + 1].episodes[0]);
      if (nextEp && /\.m3u8|m3u8/i.test(nextEp.url)) {
        const nextUrl = /^http:\/\//i.test(nextEp.url) ? Api.proxyUrl(nextEp.url) : nextEp.url;
        setTimeout(() => { if (this.currentUrl === ep.url) warmManifest(nextUrl); }, 4000);
      }

      if (isHls) {
        try {
          warmManifest(url);
          await loadHls();
          if (!window.Hls || !window.Hls.isSupported()) {
            this.video.src = url;
            if (autoplay) this.safePlay();
            return;
          }
          const Hls = window.Hls;
          const hls = new Hls(hlsConfig());
          this.hls = hls;
          hls.loadSource(url);
          hls.attachMedia(this.video);
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            this.levels = hls.levels || [];
            this.renderQuality();
            preconnect(url);
            if (autoplay) this.safePlay();
          });
          hls.on(Hls.Events.LEVEL_LOADED, (evt, data) => warmSegments(hls, data && data.details, 6));
          let fatalCount = 0;
          hls.on(Hls.Events.ERROR, (evt, data) => {
            if (!data || !data.fatal) return;
            fatalCount += 1;
            if (this.video.readyState >= 2) return;
            if (!this.usingProxy && !MJ.IS_STATIC) {
              this.usingProxy = true;
              this.start(ep.url, true, this.video.currentTime);
              return;
            }
            if (fatalCount >= 2) this.showError('线路暂时无法播放，请重试或切换剧集');
          });
        } catch (err) {
          this.showError('播放内核加载失败');
        }
      } else {
        this.video.src = url;
        if (autoplay) this.safePlay();
      }
    }

    start(rawUrl, autoplay, at) {
      const url = this.usingProxy ? Api.proxyUrl(rawUrl) : (/^http:\/\//i.test(rawUrl) ? Api.proxyUrl(rawUrl) : rawUrl);
      this.destroyHls();
      this.errorBox.classList.remove('is-on');
      this.root.classList.add('is-loading');
      const isHls = /m3u8/i.test(rawUrl);
      if (isHls && window.Hls && window.Hls.isSupported()) {
        const Hls = window.Hls;
        const hls = new Hls(hlsConfig());
        this.hls = hls;
        hls.loadSource(url);
        hls.attachMedia(this.video);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          this.levels = hls.levels || [];
          this.renderQuality();
          preconnect(url);
          if (at > 1) this.video.currentTime = at;
          if (autoplay) this.safePlay();
        });
        hls.on(Hls.Events.LEVEL_LOADED, (evt, data) => warmSegments(hls, data && data.details, 6));
        hls.on(Hls.Events.ERROR, (e, d) => {
          if (d && d.fatal) this.showError('线路暂时无法播放，请重试或切换剧集');
        });
      } else {
        this.video.src = url;
        if (at > 1) this.video.currentTime = at;
        if (autoplay) this.safePlay();
      }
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
      });
      bar.addEventListener('pointermove', (e) => {
        preview(e);
      });
      bar.addEventListener('pointerup', (e) => {
        if (dragging && this.duration) {
          const t = ratio(e) * this.duration;
          this.root.classList.add('is-loading');
          warmAtTime(this.currentUrl, t);
          this.video.currentTime = t;
        }
        dragging = false;
      });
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

    setDrawer(open) {
      this.drawerOpen = !!open;
      this.root.classList.toggle('is-drawer', this.drawerOpen);
      const drawer = this.root.querySelector('.pl-drawer');
      if (drawer) {
        drawer.setAttribute('aria-hidden', this.drawerOpen ? 'false' : 'true');
        drawer.setAttribute('aria-modal', 'true');
      }
      if (this.drawerOpen) {
        this.showControls();
        this.renderEpisodes();
        const active = this.root.querySelector('.pl-eps .is-on');
        if (active) setTimeout(() => this.scrollEpisodesTo(active, false), 100);
      } else {
        this.showControls();
      }
      const topBtn = this.root.querySelector('.pl-epbtn');
      if (topBtn) {
        const label = topBtn.querySelector('span');
        const use = topBtn.querySelector('use');
        if (label) label.textContent = this.drawerOpen ? '关闭' : '选集';
        if (use) use.setAttribute('href', this.drawerOpen ? '#i-close' : '#i-list');
        topBtn.setAttribute('aria-expanded', this.drawerOpen ? 'true' : 'false');
      }
    }
    openDrawer() { this.setDrawer(true); }
    closeDrawer() { this.setDrawer(false); }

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
      // Never cover a stream that is already decoding: hls.js often fires a
      // recoverable error right before the first frame lands.
      if (this.video.readyState >= 2 && !this.video.error) return;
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
})();

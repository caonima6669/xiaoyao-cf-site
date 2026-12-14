/* =========================================================
   Shared gate helpers — server cookie first, local fallback
   ========================================================= */
(function () {
  'use strict';
  const KEY = 'lc.session.v1';
  const DAY = 86400000;
  const LOCAL_PASS = 'MTIzNDU2'; // 123456, only used when no Worker is present
  const STATIC = /\.github\.io$/i.test(location.hostname) ||
    /(^|\.)(0tv|6tv)\.cc\.cd$/i.test(location.hostname) ||
    /(^|\.)tv8\.us\.ci$/i.test(location.hostname) ||
    /(^|\.)workers\.dev$/i.test(location.hostname) ||
    /(^|\.)pages\.dev$/i.test(location.hostname) ||
    location.protocol === 'file:' ||
    new URLSearchParams(location.search).has('static');

  function setLocal() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ exp: Date.now() + 7 * DAY, v: 1 }));
    } catch (_) {}
    try { sessionStorage.setItem(KEY, '1'); } catch (_) {}
  }

  function hasLocal() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const data = JSON.parse(raw);
        if (data && data.exp > Date.now()) return true;
      }
    } catch (_) {}
    try { return sessionStorage.getItem(KEY) === '1'; } catch (_) { return false; }
  }

  function clearLocal() {
    try { localStorage.removeItem(KEY); } catch (_) {}
    try { sessionStorage.removeItem(KEY); } catch (_) {}
  }

  async function serverSession() {
    if (STATIC) return null;
    const res = await fetch('/api/session', { cache: 'no-store', credentials: 'same-origin' });
    if (res.status === 404) return null; // static preview, no Worker
    const type = res.headers.get('content-type') || '';
    if (!type.includes('application/json')) return null; // pure static hosting, fall back to local session
    if (!res.ok) return false;
    const data = await res.json().catch(() => ({}));
    return !!data.ok;
  }

  async function login(password) {
    if (STATIC) return localLogin(password);
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ password }),
      });
      if (res.status === 404) return localLogin(password);
      const type = res.headers.get('content-type') || '';
      if (!type.includes('application/json')) return localLogin(password);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setLocal();
        return { ok: true };
      }
      return { ok: false, message: data.error || 'Passcode not recognised.' };
    } catch (_) {
      return localLogin(password);
    }
  }

  function localLogin(password) {
    if (password === atob(LOCAL_PASS)) {
      setLocal();
      return { ok: true, local: true };
    }
    return { ok: false, message: 'Passcode not recognised.' };
  }

  async function hasSession() {
    try {
      const ok = await serverSession();
      if (ok === null) return hasLocal();
      return ok;
    } catch (_) {
      return hasLocal();
    }
  }

  async function logout() {
    if (STATIC) { clearLocal(); return; }
    try { await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' }); } catch (_) {}
    clearLocal();
  }

  window.MJAuth = { login, logout, hasSession, hasLocal, clearLocal };
})();

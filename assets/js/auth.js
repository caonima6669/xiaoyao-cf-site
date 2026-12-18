/* =========================================================
   纯静态门禁：浏览器本地校验，不发任何后端请求
   本地兜底口令 123456（base64），通过后写 localStorage 会话
   ========================================================= */
(function () {
  'use strict';
  const KEY = 'lc.session.v1';
  const DAY = 86400000;
  const LOCAL_PASS = 'MTIzNDU2'; // 123456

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

  function localLogin(password) {
    if (password === atob(LOCAL_PASS)) {
      setLocal();
      return { ok: true, local: true };
    }
    return { ok: false, message: 'Passcode not recognised.' };
  }

  // 纯静态：会话只认本地存储，不再询问服务端
  function login(password) {
    return Promise.resolve(localLogin(password));
  }

  function hasSession() {
    return Promise.resolve(hasLocal());
  }

  async function logout() {
    clearLocal();
  }

  window.MJAuth = { login, logout, hasSession, hasLocal, clearLocal };
})();

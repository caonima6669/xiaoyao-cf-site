/* One-page studio gate — passcode only */
(function () {
  'use strict';

  const form = document.getElementById('accessForm');
  const input = document.getElementById('passInput');
  const errorEl = document.getElementById('accessError');
  const submit = document.getElementById('accessSubmit');
  const label = submit ? submit.querySelector('span') : null;
  let busy = false;

  function setError(msg) {
    if (!errorEl) return;
    errorEl.textContent = msg || '';
    if (msg) {
      errorEl.classList.remove('shake');
      void errorEl.offsetWidth;
      errorEl.classList.add('shake');
    }
  }

  function setBusy(on) {
    busy = on;
    if (!submit) return;
    submit.disabled = on;
    if (label) label.textContent = on ? '验证中' : '进入世界';
  }

  if (!form || !input || !window.MJAuth) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;

    const pass = input.value.trim();
    setError('');
    if (!pass) {
      setError('请输入访问密码');
      input.focus();
      return;
    }

    setBusy(true);
    let result;
    try {
      result = await window.MJAuth.login(pass);
    } catch (_) {
      result = { ok: false };
    }

    if (result && result.ok) {
      if (label) label.textContent = '验证通过';
      document.body.classList.add('is-leaving');
      setTimeout(() => { location.href = 'app.html?v=' + Date.now(); }, 320);
      return;
    }

    setBusy(false);
    input.value = '';
    setError('密码错误，请重试');
    input.focus();
  });

  // Keep the passcode field ready on desktop without forcing the mobile keyboard open.
  if (window.matchMedia && window.matchMedia('(pointer:fine)').matches) {
    setTimeout(() => input.focus({ preventScroll: true }), 450);
  }
})();

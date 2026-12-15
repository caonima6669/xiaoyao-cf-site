/* =========================================================
   幕间 MUJIAN — local store
   ========================================================= */
(function () {
  'use strict';

  const K = MJ.KEYS;
  const MAX_HISTORY = 40;
  const MAX_FAVS = 120;

  function read(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (_) { return fallback; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (_) { return false; }
  }

  function getSource() {
    const v = localStorage.getItem(K.source);
    return MJ.SOURCE_MAP[v] ? v : 'lz';
  }
  function setSource(id) {
    if (MJ.SOURCE_MAP[id]) { try { localStorage.setItem(K.source, id); } catch (_) {} }
  }

  function favs() {
    const list = read(K.favs, []);
    return Array.isArray(list) ? list : [];
  }
  function isFav(key) {
    return favs().some((x) => x.key === key);
  }
  function toggleFav(item) {
    const list = favs();
    const i = list.findIndex((x) => x.key === item.key);
    if (i > -1) {
      list.splice(i, 1);
      write(K.favs, list);
      return false;
    }
    list.unshift(snapshot(item));
    write(K.favs, list.slice(0, MAX_FAVS));
    return true;
  }
  function removeFav(key) {
    write(K.favs, favs().filter((x) => x.key !== key));
  }

  function history() {
    const list = read(K.history, []);
    return Array.isArray(list) ? list : [];
  }
  function saveHistory(entry) {
    if (!entry || !entry.key) return;
    const list = history();
    const i = list.findIndex((x) => x.key === entry.key);
    const merged = { ...(i > -1 ? list[i] : {}), ...entry, updatedAt: Date.now() };
    if (i > -1) list.splice(i, 1);
    list.unshift(merged);
    write(K.history, list.slice(0, MAX_HISTORY));
  }
  function removeHistory(key) {
    write(K.history, history().filter((x) => x.key !== key));
  }
  function clearHistory() {
    write(K.history, []);
  }

  function recent() {
    const list = read(K.searches, []);
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
  }
  function addSearch(q) {
    const term = String(q || '').trim();
    if (!term) return;
    const list = recent().filter((x) => x !== term);
    list.unshift(term);
    write(K.searches, list.slice(0, 8));
  }
  function clearRecent() {
    write(K.searches, []);
  }

  function snapshot(item) {
    return {
      key: item.key, source: item.source, sourceName: item.sourceName,
      id: item.id, name: item.name, sub: item.sub || '', pic: item.pic || '',
      year: item.year || '', area: item.area || '', lang: item.lang || '',
      typeName: item.typeName || '', cat: item.cat || '', remarks: item.remarks || '',
      score: item.score || '', actor: item.actor || '', director: item.director || '',
      desc: item.desc || '', groups: item.groups || [], variants: item.variants || [],
      updatedAt: item.updatedAt || '',
    };
  }

  function clearCache() {
    try {
      Object.keys(sessionStorage).forEach((k) => {
        if (k.indexOf(K.cache) === 0) sessionStorage.removeItem(k);
      });
    } catch (_) {}
  }

  window.MJ.Store = {
    getSource, setSource,
    favs, isFav, toggleFav, removeFav,
    history, saveHistory, removeHistory, clearHistory,
    recent, addSearch, clearRecent,
    snapshot, clearCache,
    read, write,
  };
})();

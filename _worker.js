/**
 * 幕间 MUJIAN — Cloudflare Pages advanced-mode Worker
 * 仅做静态资源回源、内部文件保护与安全/缓存头；
 * 无上游代理、无服务端搜索接口、无门禁会话（门禁为前端本地校验）。
 */

// 仓库内部文件：即使访问也不对外提供，避免泄露口令、采集脚本与部署配置
const INTERNAL_RE = /^\/(?:scripts|deploy|\.github)(?:\/|$)|^\/(?:setup\.md|third_party_notices\.md|readme\.md|wrangler\.toml|_headers|_worker\.js|\.gitignore|package\.json|package-lock\.json)$/i;

function notFound() {
  return new Response('Not Found', {
    status: 404,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow',
    },
  });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    let path = url.pathname;
    // 归一化编码路径，避免 /%61pp.html 之类绕过入口保护
    for (let i = 0; i < 2; i++) {
      try {
        const decoded = decodeURIComponent(path);
        if (decoded === path) break;
        path = decoded;
      } catch (_) { break; }
    }
    path = path.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
    const gatePath = path.toLowerCase().replace(/\/+$/, '') || '/';

    if (path === '/api/health') return json({ ok: true, t: Date.now() });

    if (INTERNAL_RE.test(gatePath)) return notFound();

    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers: new Headers(res.headers),
    });
    const ct = out.headers.get('content-type') || '';

    // Pages 的 SPA 回退会把不存在的路径返回成 200 的 index.html。
    // 除真实页面外，一律改回 404，避免 JSON/图片路径拿到 HTML。
    const isPage = path === '/' || path === '/index.html' || path === '/app.html' || path === '/app';
    if (out.status === 200 && ct.includes('text/html') && !isPage) return notFound();

    if (ct.includes('text/html')) {
      out.headers.set('x-frame-options', 'SAMEORIGIN');
      out.headers.set('x-content-type-options', 'nosniff');
      out.headers.set('referrer-policy', 'no-referrer');
      out.headers.set('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=()');
      out.headers.set('x-robots-tag', 'noindex, nofollow, noarchive, nosnippet');
      out.headers.set('cache-control', 'public, max-age=0, must-revalidate');
    } else if (/\.(js|css)$/i.test(path)) {
      out.headers.set('cache-control', 'public, max-age=3600, must-revalidate');
    } else if (/\.(jpg|jpeg|png|webp|gif|avif|svg|woff2?|ttf|ico)$/i.test(path)) {
      out.headers.set('cache-control', 'public, max-age=604800');
    }
    return out;
  },
};

// Same-origin proxy for the per-line data shards that live in their own
// Cloudflare Pages projects, so the main repo stays small.
//   /shard/hh/001.json -> https://xiaoyao-hh.pages.dev/data/hh/001.json
//   /shard/lz/001.json -> https://xiaoyao-lz.pages.dev/data/lz/001.json
// Cached at the edge for a week; shard files only change when we redeploy
// that line's shard project.
const SOURCES = new Set(['lz', 'ff', 'yy', 'hy', 'ry', 'bd', 'hh', 'sub', 'jy']);

export async function onRequest(context) {
  const { request, params } = context;
  const url = new URL(request.url);
  let rest = params.path;
  if (Array.isArray(rest)) rest = rest.join('/');
  rest = rest || '';
  if (!rest || rest.indexOf('..') > -1) {
    return new Response('not found', { status: 404 });
  }

  const source = rest.split('/')[0];
  if (!SOURCES.has(source)) {
    return new Response('not found', { status: 404 });
  }
  const fallback = new Response('not found', { status: 404 });
  const origin = 'https://xiaoyao-' + source + '.pages.dev/data/';

  const cache = caches.default;
  const key = new Request(url.origin + '/shard/' + rest, { method: 'GET' });
  const hit = await cache.match(key);
  if (hit) return hit;

  const upstream = await fetch(origin + rest + url.search, {
    cf: { cacheEverything: true, cacheTtl: 604800 },
  });
  if (!upstream.ok) {
    return upstream.status === 404
      ? fallback
      : new Response('upstream ' + upstream.status, {
          status: 502,
          headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
        });
  }

  const res = new Response(upstream.body, {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=604800',
      'access-control-allow-origin': '*',
    },
  });
  context.waitUntil(cache.put(key, res.clone()));
  return res;
}
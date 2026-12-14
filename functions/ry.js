// Same-origin proxy for the Ruyi (ry) XML API. Static Pages sites cannot call
// the upstream API directly (no CORS), so search and uncached detail use this.
const UPSTREAM = 'https://cj.rycjapi.com/api.php/provide/vod/from/rym3u8/at/xml/';
const ALLOWED = ['ac', 'pg', 't', 'ids', 'wd', 'pagesize'];

export async function onRequest(context) {
  const url = new URL(context.request.url);
  const params = new URLSearchParams();
  for (const key of ALLOWED) {
    const value = url.searchParams.get(key);
    if (value) params.set(key, value);
  }
  const target = UPSTREAM + '?' + params.toString();
  try {
    const upstream = await fetch(target, {
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
        accept: '*/*',
        referer: 'https://cj.rycjapi.com/',
      },
    });
    if (!upstream.ok) {
      return new Response(`upstream ${upstream.status}`, {
        status: 502,
        headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
      });
    }
    return new Response(await upstream.text(), {
      headers: {
        'content-type': 'text/xml; charset=utf-8',
        'cache-control': 'public, max-age=300',
        'access-control-allow-origin': '*',
      },
    });
  } catch (e) {
    return new Response('upstream fetch failed: ' + String(e && e.message || e), {
      status: 502,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    });
  }
}
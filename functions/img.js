// Pages Function: same-origin image proxy.
// Mobile networks in mainland China cannot reach the source image hosts
// (and images.weserv.nl is also blocked). Serving through pages.dev avoids
// both problems and lets Cloudflare cache the poster at the edge.
//
// Usage: /img?u=https%3A%2F%2Fweb.feifeiacc.vip%2F...

const HOST_OK = /(^|\.)(feifeiacc\.vip|ffzy\.tv|lzp\d*\.com|yzzyimg\.online|yzzy\d*\.\w+|jinyingimg\.com|huyajs\.com|ry-pic\.com|ryzypics\.com|liangzipic\.com|doubanio\.com|bdzyimg\d*\.com|hhmage\.com|xltupian\.com)$/i;

function jsonError(message, status = 400) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const raw = url.searchParams.get("u");
  if (!raw) return jsonError("missing u");

  let target;
  try {
    target = new URL(raw.startsWith("//") ? "https:" + raw : raw);
  } catch {
    return jsonError("bad u");
  }
  if (!/^https?:$/.test(target.protocol) || !HOST_OK.test(target.hostname)) {
    return jsonError("host not allowed", 403);
  }

  const headers = {
    "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "accept": "image/avif,image/webp,image/*,*/*;q=0.8",
    "referer": "https://www.yyzy-tv.vip/",
  };

  let upstream = null;
  try {
    upstream = await fetch(target.toString(), {
      headers,
      cf: { cacheEverything: true, cacheTtl: 604800 },
    });
  } catch (_) {}

  if (!upstream || !upstream.ok || !/^image\//i.test(upstream.headers.get("content-type") || "")) {
    // Second chance: images.weserv.nl can reach some origins that the CF
    // edge cannot. The browser never talks to weserv directly, so it does not
    // matter that the domain itself is blocked in China.
    const proxied = "https://images.weserv.nl/?url=" +
      encodeURIComponent(target.toString().replace(/^https?:\/\//i, "")) +
      "&w=400&h=560&fit=cover&output=webp&q=72";
    try {
      upstream = await fetch(proxied, { cf: { cacheEverything: true, cacheTtl: 604800 } });
    } catch (_) {}
  }

  if (!upstream || !upstream.ok) {
    return new Response("image unavailable", { status: 502 });
  }

  const type = upstream.headers.get("content-type") || "image/jpeg";
  return new Response(upstream.body, {
    status: 200,
    headers: {
      "content-type": type,
      "cache-control": "public, max-age=604800, s-maxage=2592000, stale-while-revalidate=86400",
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
    },
  });
}

// Serve only the explicitly published projection. Never fall back to a private key.
const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "frame-ancestors 'none'",
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'no-referrer',
};
function failure(status, extra = {}) {
  return new Response(null, { status, headers: { ...headers, ...extra } });
}
export function createWorker([before, after]) {
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      if (url.protocol !== 'https:')
        return Response.redirect('https://' + url.host + url.pathname + url.search, 308);
      if (!['GET', 'HEAD'].includes(request.method)) return failure(405, { Allow: 'GET, HEAD' });
      const head = request.method === 'HEAD';
      if (url.pathname === '/robots.txt') {
        return new Response(head ? null : 'User-agent: *\nDisallow: /\n', {
          headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
      if (url.pathname !== '/' && url.pathname !== '/live.html') return failure(404);
      try {
        const ip = request.headers.get('CF-Connecting-IP');
        if (ip && env.PAGE_LIMIT) {
          const { success } = await env.PAGE_LIMIT.limit({ key: ip });
          if (!success) return failure(429, { 'Retry-After': '60' });
        }
        const body = await env.SNAPSHOT.get('public.v1', 'arrayBuffer');
        if (!body) return failure(503);
        return new Response(head ? null : new Blob([before, body, after]), {
          headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' },
        });
      } catch {
        return failure(503);
      }
    },
  };
}

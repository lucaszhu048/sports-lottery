// Use the identity supplied by the Workers runtime, never a request header.
// Do not add static assets. All content must pass the owner check below.
const headers = {
  'Cache-Control': 'private, no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "frame-ancestors 'none'",
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'no-referrer',
};
function failure(status) {
  return new Response(null, { status, headers });
}
export function createWorker([before, after]) {
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      if (url.protocol !== 'https:' || !env.OWNER_EMAIL || !ctx.access) return failure(403);
      try {
        const owner = env.OWNER_EMAIL.trim().toLowerCase();
        const { email } = await ctx.access.getIdentity();
        if (!owner || !email || owner !== email.toLowerCase()) return failure(403);
      } catch {
        return failure(403);
      }
      if (url.pathname !== '/' && url.pathname !== '/live.html') return failure(404);
      if (!['GET', 'HEAD'].includes(request.method)) return failure(405);
      try {
        const body = await env.SNAPSHOT.get('snapshot.v1', 'arrayBuffer');
        if (!body) return failure(503);
        return new Response(request.method === 'GET' ? new Blob([before, body, after]) : null, {
          headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' },
        });
      } catch {
        return failure(503);
      }
    },
  };
}

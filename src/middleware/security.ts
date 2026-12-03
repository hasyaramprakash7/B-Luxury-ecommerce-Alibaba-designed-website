// A1 owns. Security headers + CSRF origin check for unsafe methods.
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../types';

const CSP = [
  "default-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "connect-src 'self' ws: wss:",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
].join('; ');

export const securityHeaders: MiddlewareHandler<AppEnv> = async (c, next) => {
  const m = c.req.method;
  // Meta's WhatsApp webhook is a server-to-server call checked by its HMAC signature instead.
  if (m !== 'GET' && m !== 'HEAD' && m !== 'OPTIONS' && c.req.path !== '/api/webhooks/whatsapp-auth') {
    const url = new URL(c.req.url);
    const origin = c.req.header('origin');
    let ok = true;
    if (origin) {
      try { ok = origin !== 'null' && new URL(origin).host === url.host; } catch { ok = false; }
    } else {
      const site = c.req.header('sec-fetch-site');
      if (site && site !== 'same-origin' && site !== 'none') ok = false;
      const ref = c.req.header('referer');
      if (ok && ref) { try { ok = new URL(ref).host === url.host; } catch { ok = false; } }
    }
    if (!ok) return c.json({ error: 'Cross-origin request blocked' }, 403);
  }

  await next();

  if (c.res.status === 101) return;
  // Responses from fetch()/ASSETS can have immutable headers: clone if needed.
  try { c.res.headers.set('X-Content-Type-Options', 'nosniff'); } catch { c.res = new Response(c.res.body, c.res); }
  const h = c.res.headers;
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('X-Frame-Options', 'DENY');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  if (new URL(c.req.url).protocol === 'https:') h.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (!h.has('Content-Security-Policy')) h.set('Content-Security-Policy', CSP);
};

// A1 owns. R2 media streaming (/media/*), image transform proxy (/img/*) and uploads (/api/upload).
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../types';
import { requireRole, verifyCsrf } from '../lib/session';

const app = new Hono<AppEnv>();

const MAX_UPLOAD = 5 * 1024 * 1024;
const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  svg: 'image/svg+xml', avif: 'image/avif', pdf: 'application/pdf', mp4: 'video/mp4',
};

function keyFromPath(c: Context<AppEnv>, prefix: string): string | null {
  const path = new URL(c.req.url).pathname;
  let key: string;
  try { key = decodeURIComponent(path.slice(prefix.length)); } catch { return null; }
  if (!key || key.includes('..') || key.startsWith('/') || key.includes('\0') || key.length > 300) return null;
  return key;
}

/** Streams an R2 object with ETag / conditional / Range support. */
async function serveMedia(c: Context<AppEnv>, key: string): Promise<Response> {
  const h = c.req.raw.headers;
  const hasRange = h.has('range');
  const obj = await c.env.MEDIA.get(key, { onlyIf: h, range: hasRange ? h : undefined });
  if (!obj) return c.text('Not found', 404);

  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  const ext = key.split('.').pop()?.toLowerCase() || '';
  if (!headers.get('content-type') || headers.get('content-type') === 'application/octet-stream') {
    headers.set('content-type', MIME_BY_EXT[ext] || 'application/octet-stream');
  }
  headers.set('etag', obj.httpEtag);
  headers.set('accept-ranges', 'bytes');
  headers.set('cache-control', headers.get('cache-control') || 'public, max-age=31536000, immutable');
  headers.set('x-content-type-options', 'nosniff');
  if (headers.get('content-type')?.includes('svg')) {
    // Scripts must never run from a media SVG.
    headers.set('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  }

  if (!('body' in obj) || !obj.body) {
    // Precondition (If-None-Match etc.) result without body
    return new Response(null, { status: 304, headers });
  }
  let status = 200;
  if (hasRange && obj.range) {
    const r = obj.range as { offset?: number; length?: number; suffix?: number };
    const start = r.suffix != null ? obj.size - r.suffix : (r.offset ?? 0);
    const len = r.suffix != null ? r.suffix : (r.length ?? obj.size - start);
    headers.set('content-range', `bytes ${start}-${start + len - 1}/${obj.size}`);
    headers.set('content-length', String(len));
    status = 206;
  } else {
    headers.set('content-length', String(obj.size));
  }
  return new Response(c.req.method === 'HEAD' ? null : obj.body, { status, headers });
}

app.get('/media/*', async (c) => {
  const key = keyFromPath(c, '/media/');
  if (!key) return c.text('Bad request', 400);
  return serveMedia(c, key);
});

/**
 * /img/<key>?w=400&h=300&q=80 — Cloudflare Image Resizing in production (cf.image),
 * plain /media passthrough on localhost or when transforms are unavailable.
 */
app.get('/img/*', async (c) => {
  const key = keyFromPath(c, '/img/');
  if (!key) return c.text('Bad request', 400);
  // Not an R2 object? It may be a bundled static file (logo, favicon, placeholder) in public/img.
  if (!(await c.env.MEDIA.head(key))) return c.env.ASSETS.fetch(c.req.raw);
  const url = new URL(c.req.url);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.localhost');
  const w = Math.min(Math.max(parseInt(url.searchParams.get('w') || '0', 10) || 0, 0), 2400);
  const hh = Math.min(Math.max(parseInt(url.searchParams.get('h') || '0', 10) || 0, 0), 2400);
  const q = Math.min(Math.max(parseInt(url.searchParams.get('q') || '80', 10) || 80, 30), 95);
  const isSvg = key.toLowerCase().endsWith('.svg');
  if (local || isSvg || (!w && !hh)) return serveMedia(c, key);
  try {
    const src = new URL('/media/' + key.split('/').map(encodeURIComponent).join('/'), url.origin);
    const image: Record<string, unknown> = { quality: q, fit: 'cover', format: 'auto' };
    if (w) image.width = w;
    if (hh) image.height = hh;
    const r = await fetch(src.toString(), { cf: { image } } as RequestInit);
    if (r.ok && (r.headers.get('content-type') || '').startsWith('image/')) {
      const headers = new Headers(r.headers);
      headers.set('cache-control', 'public, max-age=31536000, immutable');
      return new Response(r.body, { status: r.status, headers });
    }
  } catch { /* fall through */ }
  return serveMedia(c, key);
});

// ───────────────────────── uploads ─────────────────────────
function sniff(b: Uint8Array): { ext: string; type: string } | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' };
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return { ext: 'png', type: 'image/png' };
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return { ext: 'gif', type: 'image/gif' };
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return { ext: 'webp', type: 'image/webp' };
  return null;
}

app.post('/api/upload', requireRole('vendor'), async (c) => {
  const user = c.get('user')!;
  if (!(await verifyCsrf(c))) return c.json({ error: 'Invalid CSRF token' }, 403);

  const len = parseInt(c.req.header('content-length') || '0', 10);
  if (len > MAX_UPLOAD + 64 * 1024) return c.json({ error: 'File too large (max 5 MB)' }, 413);
  const ct = c.req.header('content-type') || '';
  if (!ct.includes('multipart/form-data')) return c.json({ error: 'Send multipart/form-data with a "file" field' }, 415);

  let form: Record<string, string | File | (string | File)[]>;
  try { form = await c.req.parseBody(); } catch { return c.json({ error: 'Invalid form data' }, 400); }
  const file = form['file'];
  if (!file || typeof file === 'string' || Array.isArray(file)) return c.json({ error: 'Missing "file" field' }, 400);
  if (file.size === 0) return c.json({ error: 'Empty file' }, 400);
  if (file.size > MAX_UPLOAD) return c.json({ error: 'File too large (max 5 MB)' }, 413);

  const buf = new Uint8Array(await file.arrayBuffer());
  const kind = sniff(buf);
  if (!kind) return c.json({ error: 'Unsupported image. Use JPEG, PNG, WebP or GIF.' }, 415);

  const owner = user.vendor ? `vendors/${user.vendor.id}` : `admin/${user.id}`;
  const key = `${owner}/${crypto.randomUUID()}.${kind.ext}`;
  await c.env.MEDIA.put(key, buf, {
    httpMetadata: { contentType: kind.type, cacheControl: 'public, max-age=31536000, immutable' },
    customMetadata: { uploader: String(user.id) },
  });
  return c.json({ key, url: '/media/' + key, size: buf.byteLength, type: kind.type }, 201);
});

export default app;

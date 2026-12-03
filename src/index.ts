import { Hono } from 'hono';
import type { AppEnv, Env, AppEvent } from './types';
import { sessionMiddleware } from './middleware/session';
import { securityHeaders } from './middleware/security';
import auth from './routes/auth';
import signin, { signinStatus } from './routes/signin';
import media from './routes/media';
import api from './routes/api';
import admin from './routes/admin';
import seller from './routes/seller';
import buyer from './routes/buyer';
import market from './routes/market';
import store from './routes/store';
import pwa from './routes/pwa';
import { handleQueue, handleScheduled } from './queue';
import { setRoot } from './lib/root';

export { CartDO } from './do/cart';
export { ChatRoomDO } from './do/chat';
export { NotifyHubDO } from './do/notify';
export { InventoryDO } from './do/inventory';

const app = new Hono<AppEnv>();
app.use('*', securityHeaders);
app.use('*', sessionMiddleware);
app.get('/health', (c) => c.json({ ok: true, site: c.env.SITE_NAME, signin: signinStatus(c.env) }));

// Order matters: platform routes first, vendor storefront (/:slug) LAST.
app.route('/', pwa);
app.route('/', media);
app.route('/', auth);
app.route('/', signin);
app.route('/', market);
app.route('/', buyer);
app.route('/', api);
app.route('/', admin);
app.route('/', seller);
app.route('/', store);
setRoot(app);

app.notFound(async (c) => {
  // static assets (css/js/img) are served by the ASSETS binding
  if (c.req.method === 'GET' || c.req.method === 'HEAD') {
    const r = await c.env.ASSETS.fetch(c.req.raw);
    if (r.status !== 404) return r;
  }
  return c.html('<h1>404 — Page not found</h1><p><a href="/">Back to B Luxury</a></p>', 404);
});

export default {
  fetch: app.fetch,
  queue: (batch: MessageBatch<AppEvent>, env: Env) => handleQueue(batch, env),
  scheduled: (ev: ScheduledController, env: Env) => handleScheduled(ev, env),
} satisfies ExportedHandler<Env, AppEvent>;

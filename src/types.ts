import type { Hono } from 'hono';

export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  KV: KVNamespace;
  CART: DurableObjectNamespace;
  CHAT: DurableObjectNamespace;
  /** Live notifications, one hub per user (optional until the v2 migration is deployed). */
  NOTIFY?: DurableObjectNamespace;
  /** Web Push (VAPID) keys, set as Worker secrets; push is skipped when missing. */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  /** Sign-in providers (all optional; a button only shows when its keys are set). */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  LINKEDIN_CLIENT_ID?: string;
  LINKEDIN_CLIENT_SECRET?: string;
  /** WhatsApp number people message to sign in, digits with country code (e.g. 919876543210). */
  WHATSAPP_LOGIN_NUMBER?: string;
  /** Meta app secret (verifies webhook signatures) and the webhook verify token you chose in Meta. */
  WHATSAPP_APP_SECRET?: string;
  WHATSAPP_VERIFY_TOKEN?: string;
  /** Optional shared cookie domain once a custom domain is used (e.g. ".bluxury.in"). */
  COOKIE_DOMAIN?: string;
  INVENTORY: DurableObjectNamespace;
  EVENTS: Queue<AppEvent>;
  AI: Ai;
  ANALYTICS?: AnalyticsEngineDataset;
  VECTORS?: VectorizeIndex;
  ASSETS: Fetcher;
  SITE_NAME: string;
  ENVIRONMENT: string;
  IMAGES?: ImagesBinding;
  CF_VERSION_METADATA?: { id: string; tag?: string; timestamp?: string };
  TURNSTILE_SECRET?: string;
  /** Shared password of the seeded DEMO accounts, shown only to the main admin. Set with: wrangler secret put DEMO_PASSWORD */
  DEMO_PASSWORD?: string;
  DEMO_ADMIN_PASSWORD?: string;
}

export interface SessionUser {
  id: number;
  email: string;
  username: string;
  role: 'buyer' | 'vendor' | 'admin';
  full_name: string | null;
  status?: string;
  vendor?: { id: number; slug: string; company_name: string } | null;
  is_super?: boolean;
}

export interface Vars {
  user: SessionUser | null;   // set by session middleware on every request
  csrf: string;               // per-session csrf token (hidden input `_csrf`)
}

export type AppEnv = { Bindings: Env; Variables: Vars };
export type App = Hono<AppEnv>;

export type AppEvent =
  | { type: 'order.created'; orderId: number }
  | { type: 'order.status'; orderId: number; status: string }
  | { type: 'product.upsert'; productId: number }
  | { type: 'message.new'; conversationId: number; senderId: number }
  | { type: 'rfq.created'; rfqId: number }
  | { type: 'user.signup'; userId: number };

/** Money helper: cents -> "$12.34" */
export const usd = (cents: number | null | undefined) =>
  cents == null ? '' : '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

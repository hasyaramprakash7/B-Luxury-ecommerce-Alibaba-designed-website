/** First path segments owned by the platform — a company slug can never equal one of these. */
export const RESERVED = new Set([
  'api', 'admin', 'seller', 'login', 'logout', 'signup', 'register', 'account', 'cart', 'checkout', 'orders', 'wishlist',
  'messages', 'rfq', 'search', 'c', 'p', 'categories', 'suppliers', 'compare', 'help', 'dropshipping', 'verified',
  'media', 'img', 'ws', 'apps', 'manifest', 'sw.js', 'offline', 'icons', 'brand', 'install', 'download', 'public', 'static', 'assets', 'css', 'js', 'favicon.ico', 'robots.txt', 'sitemap.xml',
  'about', 'terms', 'privacy', 'contact', 'sell', 'trade-assurance', 'www', 'app', 'store', 'shop', 'health', 'ai',
]);

export function slugify(name: string): string {
  const s = name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  return s || 'store';
}

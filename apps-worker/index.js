// B Luxury vendor-app host. A second address for vendor apps, outside the installed
// B Luxury app's scope, so Chrome lets people install a vendor app from inside it.
// Every request is served by the main worker through a service binding.
// Marketplace pages are never shown here: they are mapped into the vendor's own pages.
const MAIN = 'https://bluxury-ecommerce-website.hasya7893828468.workers.dev';
const MARKET = new Set(['', 'search', 'p', 'product', 'products', 'categories', 'category', 'c', 'stores', 'store', 'help', 'apps', 'dropshipping', 'deals', 'about', 'seller', 'admin']);
const SHARED = new Set(['cart', 'checkout', 'order', 'orders', 'account', 'messages', 'wishlist', 'rfq', 'login', 'signup', 'logout', 'notifications', 'compare']);

function vendorOf(req, host) {
  try {
    const r = new URL(req.headers.get('referer') || '');
    if (r.host !== host) return '';
    const s = r.pathname.split('/')[1] || '';
    return s && !MARKET.has(s) && !SHARED.has(s) ? s : '';
  } catch { return ''; }
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    const seg = u.pathname.split('/')[1] || '';
    if (req.method === 'GET' && (MARKET.has(seg) || SHARED.has(seg))) {
      const slug = vendorOf(req, u.host);
      if (!slug || u.searchParams.has('home') || seg === 'seller' || seg === 'admin') return Response.redirect(MAIN + u.pathname + u.search, 302);
      let to = '/' + slug + '/';
      if (seg === 'cart' && u.pathname === '/cart') to = '/' + slug + '/cart';
      else if (SHARED.has(seg)) to = '/' + slug + '/x' + u.pathname + u.search;
      else if (seg === 'search' || seg === 'products') to = '/' + slug + '/products' + u.search;
      else if (seg === 'p' && /^\/p\/\d+/.test(u.pathname)) to = '/' + slug + '/product/' + u.pathname.split('/')[2];
      else if (seg === 'categories') to = '/' + slug + '/categories';
      return Response.redirect(u.origin + to, 302);
    }
    return env.MAIN.fetch(req);
  },
};

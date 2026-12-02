// B Luxury vendor-app host. A second address for vendor apps, outside the installed
// B Luxury app's scope, so Chrome lets people install a vendor app from inside it.
// Every request is served by the main worker through a service binding.
const MAIN = 'https://bluxury-ecommerce-website.hasya7893828468.workers.dev';
export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (u.pathname === '/' || /^\/(admin|seller)(\/|$)/.test(u.pathname)) return Response.redirect(MAIN + u.pathname + u.search, 302);
    return env.MAIN.fetch(req);
  },
};

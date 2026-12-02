// Holds the root Hono app so a vendor storefront can dispatch internal requests to shared pages (login, orders...) and skin them.
let _root: { fetch: (r: Request, env: any, ctx: any) => Response | Promise<Response> } | null = null;
export const setRoot = (a: typeof _root) => { _root = a; };
export const getRoot = () => _root;

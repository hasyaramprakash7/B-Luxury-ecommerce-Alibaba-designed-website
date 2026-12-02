// Re-skins shared B Luxury pages so they live inside one vendor's own installable app (/<slug>/x/...).
import { esc } from './html';

const SHARED = 'cart/(?:add|update|remove|clear)|checkout|orders?|account|messages|wishlist|rfq|login|signup|logout|notifications|compare';

/** Shared-page URL -> the same page inside the vendor app. */
export function skinPath(path: string, slug: string): string {
  if (path === '/' || path === '' || path === '/' + slug) return '/' + slug + '/';
  if (/^\/cart$/.test(path)) return '/' + slug + path;
  if (new RegExp('^/(' + SHARED + ')(?:/|$)').test(path)) return '/' + slug + '/x' + path;
  return path;
}

/** Rewrite hrefs/actions in an HTML string so navigation never leaves the vendor app. */
export function skinLinks(h: string, slug: string): string {
  return h.replace(/(href|action)="(\/[^"#?]*)([^"]*)"/g, (m, a, p, rest) => {
    const np = skinPath(p, slug);
    return np === p || rest.startsWith('?home') ? m : `${a}="${np}${rest}"`;
  });
}

export interface SkinStore { slug: string; name: string; logo: string | null }

/** Vendor-branded replacement for the split auth art panel. */
export function authArt(s: SkinStore): string {
  const mark = s.logo ? `<img src="${esc(s.logo)}" alt="" width="64" height="64">` : `<span class="sb-init" style="width:64px;height:64px;font-size:32px">${esc(s.name.charAt(0).toUpperCase())}</span>`;
  return `<aside class="auth-art" aria-hidden="true"><div class="auth-art-in"><a class="auth-art-logo" href="/${esc(s.slug)}/">${mark}<span>${esc(s.name)}</span></a><h2>Welcome to ${esc(s.name)}</h2><p>Sign in to track your orders, chat with us and check out faster.</p></div></aside>`;
}
export function authBrand(s: SkinStore): string {
  const mark = s.logo ? `<img src="${esc(s.logo)}" alt="" width="44" height="44">` : `<span class="sb-init">${esc(s.name.charAt(0).toUpperCase())}</span>`;
  return `<a class="auth-brand" href="/${esc(s.slug)}/">${mark}<span>${esc(s.name)}</span></a>`;
}

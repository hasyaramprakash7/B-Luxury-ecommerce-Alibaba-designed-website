// A2 owns. Reusable server-side components shared by all agents.
import { html, raw, SafeHtml, esc } from '../lib/html';
import { usd } from '../types';
export { usd };

/** R2 key -> public URL. Falls back to a placeholder. Absolute/rooted URLs are passed through. */
export function imgUrl(key?: string | null): string {
  if (!key) return '/img/placeholder.svg';
  if (/^(https?:)?\/\//.test(key) || key.startsWith('/')) return key;
  return '/media/' + key.split('/').map(encodeURIComponent).join('/');
}

export function slugText(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}
export const productUrl = (p: { id: number; slug?: string | null; title?: string }) =>
  `/p/${p.id}/${p.slug || slugText(p.title || '') || 'item'}`;

const ICONS: Record<string, string> = {
  /* --- utility icons (24px grid, stroke 1.75 via .ico, round caps) --- */
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/>',
  camera: '<path d="M4 8.5h3l1.6-2.5h6.8L17 8.5h3V19H4z"/><circle cx="12" cy="13.2" r="3.4"/>',
  cart: '<path d="M3 4h2.4l2.1 10.2a1.6 1.6 0 0 0 1.6 1.3h8a1.6 1.6 0 0 0 1.6-1.2L20.4 8H6.2"/><circle cx="9.5" cy="19.3" r="1.3"/><circle cx="17" cy="19.3" r="1.3"/>',
  msg: '<path d="M20.5 11.5a8 8 0 0 1-11.7 7.1L4 20l1.4-4.4A8 8 0 1 1 20.5 11.5z"/><path d="M8.5 10.5h7M8.5 13.5h4"/>',
  chat: '<path d="M20.5 11.5a8 8 0 0 1-11.7 7.1L4 20l1.4-4.4A8 8 0 1 1 20.5 11.5z"/><path d="M8.5 10.5h7M8.5 13.5h4"/>',
  bell: '<path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15z"/><path d="M10 21a2.2 2.2 0 0 0 4 0"/>',
  orders: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3"/>',
  box: '<path d="m3.5 7.5 8.5-4 8.5 4v9l-8.5 4-8.5-4z"/><path d="m3.5 7.5 8.5 4 8.5-4M12 11.5v9"/>',
  user: '<circle cx="12" cy="8" r="3.8"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>',
  users: '<circle cx="9" cy="8.5" r="3.3"/><path d="M2.8 20a6.2 6.2 0 0 1 12.4 0"/><path d="M15.5 5.4a3.3 3.3 0 0 1 0 6.2M17.5 14.2a6.2 6.2 0 0 1 3.7 5.8"/>',
  home: '<path d="m3.5 11 8.5-7 8.5 7"/><path d="M5.5 9.5V20h13V9.5M10 20v-5.5h4V20"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  chev: '<path d="m6 9 6 6 6-6"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  heart: '<path d="M12 20.5s-8-4.9-8-11A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 8 2.5c0 6.1-8 11-8 11z"/>',
  shield: '<path d="M12 3 4.5 6v6c0 4.3 3.1 7.6 7.5 9 4.4-1.4 7.5-4.7 7.5-9V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  'badge-check': '<path d="M12 3l2.4 1.6 2.9-.1 1.2 2.6 2.4 1.6-.9 2.8.9 2.8-2.4 1.6-1.2 2.6-2.9-.1L12 21l-2.4-1.6-2.9.1-1.2-2.6-2.4-1.6.9-2.8-.9-2.8 2.4-1.6 1.2-2.6 2.9.1z"/><path d="m8.8 12.2 2.3 2.3 4.2-4.4"/>',
  truck: '<path d="M2.5 6.5h11v10h-11zM13.5 10h4l3 3.2v3.3h-7"/><circle cx="7" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>',
  factory: '<path d="M3 20.5V9.5l6 3.5V9.5l6 3.5V5h3v15.5z"/><path d="M7 17h2M12 17h2"/>',
  star: '<path d="m12 3.2 2.6 5.4 5.9.8-4.3 4.2 1 5.9L12 16.7 6.8 19.5l1-5.9L3.5 9.4l5.9-.8z"/>',
  chart: '<path d="M4 4v16h16"/><path d="m8 15 3.5-4 3 2.5L19 8"/>',
  tag: '<path d="M3.5 12.2V4.5h7.7l9 9a1.5 1.5 0 0 1 0 2.1l-5.6 5.6a1.5 1.5 0 0 1-2.1 0z"/><circle cx="8" cy="9" r="1.2"/>',
  store: '<path d="M4 9.5 5.6 4h12.8L20 9.5"/><path d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0"/><path d="M5.5 12.5V20h13v-7.5M10 20v-4.5h4V20"/>',
  mail: '<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="m3.5 7.5 8.5 6 8.5-6"/>',
  phone: '<path d="M6.5 3.5h3l1.5 4-2 1.3a10 10 0 0 0 5.2 5.2l1.3-2 4 1.5v3a2 2 0 0 1-2.2 2A15.5 15.5 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2z"/>',
  help: '<circle cx="12" cy="12" r="8.8"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1.1.9-1.1 1.7M12 16.8h.01"/>',
  doc: '<path d="M6.5 3.5h7l4 4v13h-11z"/><path d="M13.5 3.5v4h4M9.5 12h5M9.5 15.5h5"/>',
  rfq: '<path d="M6.5 3.5h7l4 4v13h-11z"/><path d="M13.5 3.5v4h4"/><path d="m9.2 14 1.9 1.9 3.5-3.7"/>',
  globe: '<circle cx="12" cy="12" r="8.8"/><path d="M3.5 12h17M12 3.2c2.6 2.4 3.8 5.3 3.8 8.8s-1.2 6.4-3.8 8.8c-2.6-2.4-3.8-5.3-3.8-8.8S9.4 5.6 12 3.2z"/>',
  sparkle: '<path d="M11 4l1.7 4.8 4.8 1.7-4.8 1.7L11 17l-1.7-4.8-4.8-1.7 4.8-1.7z"/><path d="M18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  scale: '<path d="M12 4v16M8 20h8M5 5h14"/><path d="M5 5 2.5 12a2.6 2.6 0 0 0 5 0zM19 5l-2.5 7a2.6 2.6 0 0 0 5 0z"/>',
  compare: '<path d="M12 4v16M8 20h8M5 5h14"/><path d="M5 5 2.5 12a2.6 2.6 0 0 0 5 0zM19 5l-2.5 7a2.6 2.6 0 0 0 5 0z"/>',
  dash: '<rect x="3.5" y="3.5" width="7.5" height="9" rx="1.6"/><rect x="13" y="3.5" width="7.5" height="5.5" rx="1.6"/><rect x="13" y="11" width="7.5" height="9.5" rx="1.6"/><rect x="3.5" y="15" width="7.5" height="5.5" rx="1.6"/>',
  inbox: '<path d="M3.5 13 6 5.5h12l2.5 7.5v6h-17z"/><path d="M3.5 13h5l1 2.5h5l1-2.5h5"/>',
  edit: '<path d="M4 20h4L19.500 8.500a2.100 2.100 0 0 0-3-3L5 17z"/><path d="m14.500 7.500 3 3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.8v2.2M12 19v2.2M2.8 12H5M19 12h2.2M5.500 5.500l1.600 1.600M16.900 16.900l1.600 1.600M5.500 18.500l1.600-1.600M16.900 7.100l1.600-1.600"/>',
  moon: '<path d="M20 14.500A8.500 8.500 0 1 1 9.500 4a6.800 6.800 0 0 0 10.500 10.500z"/>',
  download: '<path d="M12 4v11M7.500 11 12 15.500 16.500 11M5 20h14"/>',
  install: '<rect x="6.5" y="2.8" width="11" height="18.4" rx="2.6"/><path d="M12 7.500v6M9.500 11.200 12 13.700l2.500-2.500M10.500 18h3"/>',
  qr: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2.500v2.500H14zM19 14h1v1M14 19.500h2.500M19 18v2.500"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.500 8.500V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.500a2 2 0 0 0 2 2h2.500"/>',
  share: '<circle cx="6.5" cy="12" r="2.3"/><circle cx="17.5" cy="6" r="2.3"/><circle cx="17.500" cy="18" r="2.300"/><path d="m8.600 10.900 6.800-3.800M8.600 13.100l6.800 3.800"/>',
  upload: '<path d="M12 16.500V5M7.500 9 12 4.500 16.500 9M5 20h14"/>',
  trash: '<path d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l1 13h9l1-13M10 11v5.500M14 11v5.500"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.800v2.400M12 18.800v2.400M2.800 12h2.400M18.800 12h2.400M5.500 5.500l1.700 1.700M16.800 16.800l1.700 1.700M5.500 18.500l1.700-1.700M16.800 7.200l1.700-1.700"/><circle cx="12" cy="12" r="6.800"/>',
  lock: '<rect x="5" y="10.500" width="14" height="10" rx="2"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500M12 14.500v2.500"/>',
  location: '<path d="M12 21s-6.500-5.600-6.500-11a6.500 6.500 0 0 1 13 0c0 5.400-6.500 11-6.500 11z"/><circle cx="12" cy="10" r="2.400"/>',
  clock: '<circle cx="12" cy="12" r="8.800"/><path d="M12 7v5.200l3.300 2"/>',
  lightning: '<path d="M13 2.800 5 13.500h6l-1 7.700 8-10.700h-6z"/>',
  audit: '<path d="M6.500 3.500h7l4 4v13h-11z"/><path d="M13.500 3.500v4h4M9.500 11h5M9.500 14h5M9.500 17h3"/>',
  building: '<rect x="5" y="3.500" width="14" height="17" rx="1.500"/><path d="M9 8h2M13 8h2M9 12h2M13 12h2M10 20.500v-4h4v4"/>',
  /* --- 20 category icons --- */
  'c-electronics': '<rect x="6.5" y="2.8" width="11" height="18.4" rx="2.6"/><path d="M10.500 18h3M10 5.500h4"/>',
  'c-apparel': '<path d="M9 3.500 3.500 7l2.300 3.500L8 9.500V20.500h8V9.500l2.200 1L20.500 7 15 3.500a3.200 3.200 0 0 1-6 0z"/>',
  'c-home': '<path d="M4 12.500V19a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-6.500"/><path d="M3 12.500 12 4l9 8.500M9.500 20v-5h5v5"/>',
  'c-jewelry': '<path d="M7 4h10l3.500 5L12 20.500 3.500 9z"/><path d="M3.500 9h17M9.500 9 12 20.500 14.500 9M9 4l-1.500 5M15 4l1.500 5"/>',
  'c-machinery': '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="6.500"/><path d="M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M5.300 18.700l2.100-2.100M16.600 7.400l2.100-2.100"/>',
  'c-beauty': '<path d="M8.500 21v-9h7v9zM10 12V8.500h4V12M9.500 3.500h5l-.5 5h-4z"/>',
  'c-sports': '<circle cx="12" cy="12" r="8.800"/><path d="M12 3.200c3 2 4.500 4.800 4.500 8.800s-1.500 6.800-4.500 8.800M12 3.200c-3 2-4.500 4.800-4.500 8.800s1.500 6.800 4.500 8.800M3.500 9.500c5 1 12 1 17 0M3.500 14.500c5-1 12-1 17 0"/>',
  'c-toys': '<path d="M5 9.500a7 7 0 0 1 14 0V19H5z"/><circle cx="9.500" cy="10" r="1"/><circle cx="14.500" cy="10" r="1"/><path d="M9.500 14c1.500 1.200 3.500 1.200 5 0M3.500 19.500h17"/>',
  'c-packaging': '<path d="M3.500 8 12 3.500 20.500 8v9L12 21.500 3.500 17z"/><path d="m3.500 8 8.500 4.500L20.500 8M12 12.500v9"/>',
  'c-vehicle': '<path d="M4 16V12l2-5h12l2 5v4zM4 16v2.500h3V16M17 16v2.500h3V16M6 12h12"/>',
  'c-tools': '<path d="M14.700 6.300a1 1 0 0 0 0 1.400l1.600 1.600a1 1 0 0 0 1.400 0l3.770-3.770a6 6 0 0 1-7.940 7.940l-6.910 6.910a2.120 2.120 0 0 1-3-3l6.910-6.910a6 6 0 0 1 7.940-7.940l-3.760 3.760z"/>',
  'c-bags': '<rect x="4" y="8.500" width="16" height="12" rx="2"/><path d="M8.500 8.500V6.500a3.500 3.500 0 0 1 7 0v2M4 13.500h16M11 13.500v2h2v-2"/>',
  'c-lights': '<path d="M9 18.500h6M10 21h4"/><path d="M12 3a6.500 6.500 0 0 0-3.800 11.800c.5.4.8 1 .8 1.700h6c0-.7.3-1.300.8-1.700A6.500 6.500 0 0 0 12 3z"/>',
  'c-energy': '<rect x="3.500" y="8" width="15" height="9" rx="2"/><path d="M21 11v3M8 12.500h5M10.500 10v5"/>',
  'c-health': '<rect x="3.500" y="3.500" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/>',
  'c-office': '<path d="M3.500 6.500a1 1 0 0 1 1-1H11v14H4.500a1 1 0 0 1-1-1zM20.500 6.500a1 1 0 0 0-1-1H13v14h6.500a1 1 0 0 0 1-1z"/><path d="M6 9h2.500M6 12h2.500M15.500 9H18M15.500 12H18"/>',
  'c-pets': '<circle cx="7" cy="10" r="1.800"/><circle cx="17" cy="10" r="1.800"/><circle cx="10.500" cy="5.500" r="1.800"/><circle cx="13.500" cy="5.500" r="1.800"/><path d="M12 11.500c-3 0-5.500 3.200-5.500 5.500 0 1.800 1.700 2.500 3 2.500 1 0 1.700-.5 2.500-.5s1.500.5 2.500.5c1.300 0 3-.7 3-2.500 0-2.300-2.500-5.500-5.500-5.500z"/>',
  'c-food': '<path d="M3.500 10.500h17c0 5-3.300 9-8.500 9s-8.500-4-8.500-9zM9.500 7.500c0-1.500 1.500-1.500 1.500-3M13.500 7.500c0-1.500 1.500-1.500 1.500-3"/>',
  'c-construction': '<path d="M3.500 19.500h17M5.500 19.500V12a6.500 6.500 0 0 1 13 0v7.500M12 5.500v6.500M3.500 15h17"/>',
  'c-security': '<rect x="4.500" y="10" width="15" height="10.500" rx="2"/><path d="M8 10V7.500a4 4 0 0 1 8 0V10M12 14v3"/>',
};
const CAT_ICON: Record<string, string> = {
  'consumer-electronics': 'c-electronics', apparel: 'c-apparel', 'home-garden': 'c-home', 'jewelry-watches': 'c-jewelry', machinery: 'c-machinery',
  'beauty-personal-care': 'c-beauty', 'sports-entertainment': 'c-sports', 'toys-hobbies': 'c-toys', 'packaging-printing': 'c-packaging',
  'vehicle-parts': 'c-vehicle', 'tools-hardware': 'c-tools', 'bags-luggage': 'c-bags', 'lights-lighting': 'c-lights', energy: 'c-energy',
  'health-medical': 'c-health', 'office-school': 'c-office', 'pet-supplies': 'c-pets', 'food-beverage': 'c-food', construction: 'c-construction',
  'security-protection': 'c-security',
};
/** Inline SVG line icon (24px grid, stroke 1.75, round caps, currentColor). Trusted markup. */
export function icon(name: string, cls = ''): SafeHtml {
  return raw(`<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name] || ''}</svg>`);
}
// words in a sub-category slug -> the closest category icon (so sub-categories never fall back to a bare tag)
const CAT_WORDS: [RegExp, string][] = [
  [/watch|jewel|ring|necklace/, 'c-jewelry'], [/phone|audio|headphone|camera|drone|charger|electronic|wearable|batter|printer/, 'c-electronics'],
  [/cloth|wear|apparel|footwear|shoe|fashion/, 'c-apparel'], [/bag|luggage|backpack|wallet|leather|handbag/, 'c-bags'],
  [/makeup|skin|hair|fragrance|beauty|cosmetic/, 'c-beauty'], [/fitness|sport|cycling|camping|hiking|outdoor/, 'c-sports'],
  [/toy|plush|block|rc-|game/, 'c-toys'], [/box|packag|label|sticker|gift/, 'c-packaging'], [/car|motor|vehicle|auto/, 'c-vehicle'],
  [/tool|fastener|hardware/, 'c-tools'], [/light|led|lamp/, 'c-lights'], [/solar|energy|power/, 'c-energy'],
  [/medical|health|wellness|pharma/, 'c-health'], [/office|station|school/, 'c-office'], [/pet/, 'c-pets'],
  [/food|snack|tea|coffee|beverage/, 'c-food'], [/construction|building|door|window/, 'c-construction'],
  [/security|cctv|safety/, 'c-security'], [/kitchen|furniture|decor|garden|home/, 'c-home'], [/machine|cnc|pump|industrial/, 'c-machinery'],
];
/** Category line icon by category slug; sub-categories use their parent's icon, or one matched from the slug's words. */
export function categoryIcon(slug?: string | null, cls = '', parentSlug?: string | null): SafeHtml {
  const s = slug || '';
  return icon(CAT_ICON[s] || CAT_ICON[parentSlug || ''] || CAT_WORDS.find(([re]) => re.test(s))?.[1] || 'tag', cls);
}
export const ICON_NAMES = Object.keys(ICONS);

/** Star rating (0-5) with optional count. */
export function ratingStars(r: number | null | undefined, count?: number | null): SafeHtml {
  const v = Math.max(0, Math.min(5, Number(r) || 0));
  return html`<span class="rating" title="${v.toFixed(1)} / 5"><span class="stars"><i style="--w:${(v / 5 * 100).toFixed(0)}%"></i></span>${v > 0 ? html`<b>${v.toFixed(1)}</b>` : html`<span>New</span>`}${count ? html`<span>(${count})</span>` : ''}</span>`;
}

export interface Tier { min_qty: number; max_qty: number | null; price: number }
/** Tiered price table. JS (market.js) highlights the active tier for the qty input `[data-qty]`. */
export function priceTierTable(tiers: Tier[], unit = 'piece', fallback?: { price: number; moq: number }): SafeHtml {
  let ts = [...tiers].sort((a, b) => a.min_qty - b.min_qty);
  if (!ts.length && fallback) ts = [{ min_qty: fallback.moq, max_qty: null, price: fallback.price }];
  const label = (t: Tier, i: number) =>
    t.max_qty ? `${t.min_qty} - ${t.max_qty} ${unit}s` : (i === 0 && ts.length === 1 ? `≥ ${t.min_qty} ${unit}s` : `≥ ${t.min_qty} ${unit}s`);
  return html`<div class="tier-table" data-tiers="${JSON.stringify(ts.map((t) => [t.min_qty, t.max_qty, t.price]))}">${ts.map((t, i) =>
    html`<div class="tier" data-min="${t.min_qty}" data-max="${t.max_qty ?? ''}" data-price="${t.price}"><div class="t-price">${usd(t.price)}</div><div class="t-range">${label(t, i)}</div></div>`)}</div>`;
}

/** Price to show on cards: "$1.20 - $2.40" or single price, plus old price. */
export function priceRange(lo: number, hi?: number | null, old?: number | null): SafeHtml {
  return html`<span class="price"><span class="price-now">${usd(lo)}${hi && hi > lo ? ` - ${usd(hi)}` : ''}</span>${old && old > lo ? html`<span class="price-old">${usd(old)}</span>` : ''}</span>`;
}

export function breadcrumb(items: { label: string; href?: string }[]): SafeHtml {
  return html`<nav class="crumbs" aria-label="Breadcrumb">${items.map((it, i) =>
    html`${i ? html`<span class="sep">/</span>` : ''}${it.href ? html`<a href="${it.href}">${it.label}</a>` : html`<span aria-current="page">${it.label}</span>`}`)}</nav>`;
}

export function pageUrl(baseUrl: string, page: number): string {
  const u = baseUrl.replace(/([?&])page=\d+&?/, '$1').replace(/[?&]$/, '');
  return u + (u.includes('?') ? '&' : '?') + 'page=' + page;
}
export function pagination(o: { page: number; pages: number; baseUrl: string }): SafeHtml {
  const { page, pages, baseUrl } = o;
  if (pages <= 1) return raw('');
  const nums: (number | '…')[] = [];
  for (let i = 1; i <= pages; i++) if (i === 1 || i === pages || Math.abs(i - page) <= 2) nums.push(i); else if (nums[nums.length - 1] !== '…') nums.push('…');
  return html`<nav class="pagination" aria-label="Pagination">${page > 1 ? html`<a href="${pageUrl(baseUrl, page - 1)}" rel="prev">‹ Prev</a>` : html`<span class="disabled">‹ Prev</span>`}${nums.map((n) =>
    n === '…' ? html`<span class="gap">…</span>` : n === page ? html`<span class="current" aria-current="page">${n}</span>` : html`<a href="${pageUrl(baseUrl, n)}">${n}</a>`)}${page < pages ? html`<a href="${pageUrl(baseUrl, page + 1)}" rel="next">Next ›</a>` : html`<span class="disabled">Next ›</span>`}</nav>`;
}

export function emptyState(title: string, message = '', cta?: { href: string; label: string }, ic = 'box'): SafeHtml {
  return html`<div class="empty">${icon(ic)}<h3>${title}</h3>${message ? html`<p>${message}</p>` : ''}${cta ? html`<a class="btn btn-primary" href="${cta.href}">${cta.label}</a>` : ''}</div>`;
}

/** Fields a product card needs. Use PRODUCT_CARD_SELECT (+ FROM/JOIN) to fetch them. */
export interface ProductCardData {
  id: number; title: string; slug?: string | null;
  base_price: number; max_price?: number | null; old_price?: number | null;
  moq: number; unit?: string | null; sold_count?: number | null;
  rating?: number | null; rating_count?: number | null;
  image_key?: string | null;
  vendor_id?: number; vendor_name?: string | null; vendor_slug?: string | null;
  vendor_verified?: number | null; vendor_country?: string | null; vendor_year?: number | null; vendor_ta?: number | null;
  customizable?: number | null; instant_order?: number | null; lead_time_days?: number | null;
}
/** SELECT list for ProductCardData. Use: `SELECT ${PRODUCT_CARD_SELECT} FROM products p JOIN vendors v ON v.id=p.vendor_id WHERE p.status='active' AND v.status='active' AND v.approval_status='approved'` */
export const PRODUCT_CARD_SELECT = `p.id, p.title, p.slug, p.base_price, p.old_price, p.moq, p.unit, p.sold_count, p.rating, p.rating_count,
  p.customizable, p.instant_order, p.lead_time_days, p.vendor_id,
  (SELECT MAX(price) FROM price_tiers t WHERE t.product_id=p.id) AS max_price,
  (SELECT r2_key FROM product_images i WHERE i.product_id=p.id ORDER BY i.sort, i.id LIMIT 1) AS image_key,
  v.company_name AS vendor_name, v.slug AS vendor_slug, v.verified AS vendor_verified, v.country AS vendor_country,
  v.year_established AS vendor_year, v.trade_assurance AS vendor_ta`;
export const PRODUCT_CARD_FROM = `FROM products p JOIN vendors v ON v.id=p.vendor_id`;
export const PRODUCT_VISIBLE = `p.status='active' AND v.status='active' AND v.approval_status='approved'`;

export function productCard(p: ProductCardData, o: { compare?: boolean; eager?: boolean; store?: string } = {}): SafeHtml {
  const href = o.store ? `/${o.store}/product/${p.id}` : productUrl(p);
  const off = p.old_price && p.old_price > p.base_price ? Math.round((1 - p.base_price / p.old_price) * 100) : 0;
  const years = p.vendor_year ? Math.max(0, new Date().getFullYear() - p.vendor_year) : 0;
  return html`<article class="pcard">
  <a class="pcard-img" href="${href}" tabindex="-1" aria-hidden="true"><img ${o.eager ? raw('') : raw('loading="lazy"')} src="${imgUrl(p.image_key)}" alt="${p.title}" width="400" height="400">${off ? html`<span class="pcard-tag">-${off}%</span>` : ''}</a>
  <button class="pcard-wish" type="button" data-wish="${p.id}" aria-label="Add to wishlist">${icon('heart')}</button>
  <div class="pcard-body">
    <a class="pcard-title" href="${href}">${p.title}</a>
    ${priceRange(p.base_price, p.max_price && p.max_price !== p.base_price ? Math.max(p.max_price, p.base_price) : null, p.old_price)}
    <div class="pcard-meta"><span class="moq">Min. order: ${p.moq} ${p.unit || 'piece'}${p.moq > 1 ? 's' : ''}</span>${p.sold_count ? html`<span class="sold">${p.sold_count.toLocaleString('en-US')} sold</span>` : ''}</div>
    ${p.rating ? html`<div>${ratingStars(p.rating, p.rating_count)}</div>` : ''}
    ${p.vendor_name ? html`<a class="pcard-sup" href="/${p.vendor_slug}">${p.vendor_verified ? html`<span class="verified" title="Verified supplier">${icon('badge-check')}</span> ` : ''}${p.vendor_name}${years ? ` · ${years} yrs` : ''}${p.vendor_country ? ` · ${p.vendor_country}` : ''}</a>` : ''}
    <div class="pcard-meta">${p.vendor_ta ? html`<span class="ta-badge">${icon('shield')} Trade Assurance</span>` : ''}${p.instant_order ? html`<span class="badge badge-brand">Instant order</span>` : ''}</div>
    <div class="pcard-actions"><a class="btn btn-outline btn-sm" href="/messages/start?vendor=${p.vendor_id ?? ''}&amp;product=${p.id}">${icon('msg')} Chat now</a></div>
    ${o.compare ? html`<label class="cmp"><input type="checkbox" data-compare="${p.id}" data-title="${p.title}"> Compare</label>` : ''}
  </div>
</article>`;
}

export interface SupplierCardData {
  id: number; slug: string; company_name: string; logo_key?: string | null; country?: string | null; city?: string | null;
  year_established?: number | null; verified?: number | null; trade_assurance?: number | null;
  rating?: number | null; rating_count?: number | null; response_hours?: number | null; on_time_rate?: number | null;
  main_categories?: string | null; business_type?: string | null; employees?: string | null;
  product_count?: number | null; thumbs?: (string | null)[];
}
export function supplierCard(v: SupplierCardData): SafeHtml {
  const years = v.year_established ? Math.max(0, new Date().getFullYear() - v.year_established) : 0;
  return html`<article class="scard">
  <div class="scard-head"><a class="scard-logo" href="/${v.slug}">${v.logo_key ? html`<img loading="lazy" src="${imgUrl(v.logo_key)}" alt="">` : (v.company_name || '?').charAt(0).toUpperCase()}</a>
    <div class="grow"><a class="scard-title" href="/${v.slug}">${v.company_name}</a>
      <div class="scard-facts">${v.verified ? html`<span class="verified">${icon('badge-check')} Verified</span>` : ''}${v.trade_assurance ? html`<span class="ta-badge">${icon('shield')} Trade Assurance</span>` : ''}</div></div></div>
  <div class="scard-facts">${v.business_type ? html`<span>${v.business_type}</span>` : ''}${years ? html`<span>${years} yrs</span>` : ''}${v.country ? html`<span>${[v.city, v.country].filter(Boolean).join(', ')}</span>` : ''}${v.employees ? html`<span>${v.employees} staff</span>` : ''}</div>
  <div class="scard-facts">${ratingStars(v.rating, v.rating_count)}${v.response_hours != null ? html`<span>Response ≤${Math.round(v.response_hours)}h</span>` : ''}${v.on_time_rate ? html`<span>On-time ${Math.round(v.on_time_rate)}%</span>` : ''}</div>
  ${v.main_categories ? html`<div class="small muted">Main: ${v.main_categories}</div>` : ''}
  ${v.thumbs && v.thumbs.length ? html`<div class="scard-thumbs">${v.thumbs.slice(0, 3).map((t) => html`<img loading="lazy" src="${imgUrl(t)}" alt="">`)}</div>` : ''}
  <div class="row"><a class="btn btn-outline btn-sm" href="/${v.slug}">Visit store</a><a class="btn btn-sm" href="/messages/start?vendor=${v.id}">Contact</a></div>
</article>`;
}

/** Trade-assurance blurb used in several pages. */
export const TA_POINTS = ['Secure payment held in escrow', 'Refund if goods are not shipped on time', 'Refund for quality issues or short shipments', 'Dedicated dispute resolution'];

export { html, raw, esc };

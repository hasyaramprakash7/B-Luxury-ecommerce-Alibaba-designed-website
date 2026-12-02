// Original generated artwork (gradients + simple line icons). Nothing here is copied from any website.
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const hsl = (h, s, l) => `hsl(${Math.round(h) % 360} ${s}% ${l}%)`;

/** Palette from a hue: [dark, mid, light, accent] */
export function palette(hue) {
  return { dark: hsl(hue, 45, 14), mid: hsl(hue, 55, 32), light: hsl(hue + 12, 70, 62), pale: hsl(hue, 60, 94), accent: hsl(hue + 150, 75, 62) };
}

// 100x100 line icons, drawn with stroke="currentColor"-style attributes applied by the wrapper group.
export const ICONS = {
  watch: '<rect x="35" y="8" width="30" height="16" rx="4"/><rect x="35" y="76" width="30" height="16" rx="4"/><circle cx="50" cy="50" r="27"/><path d="M50 50V33M50 50l12 8"/><path d="M50 27v3M50 70v3M27 50h3M70 50h3"/>',
  device: '<rect x="28" y="8" width="44" height="84" rx="9"/><path d="M42 16h16"/><circle cx="50" cy="80" r="4"/><path d="M36 30h28v38H36z"/>',
  headphones: '<path d="M20 60V50a30 30 0 0 1 60 0v10"/><rect x="14" y="56" width="16" height="28" rx="6"/><rect x="70" y="56" width="16" height="28" rx="6"/>',
  bag: '<path d="M22 36h56l6 52H16z"/><path d="M36 36V28a14 14 0 0 1 28 0v8"/><path d="M36 52v4M64 52v4"/>',
  plant: '<path d="M30 62h40l-6 28H36z"/><path d="M50 62V32"/><path d="M50 46C38 46 30 38 30 26c12 0 20 8 20 20zM50 40c0-10 8-18 20-18 0 12-8 18-20 18z"/>',
  gear: '<circle cx="50" cy="50" r="14"/><circle cx="50" cy="50" r="30" stroke-dasharray="12 7.4"/><circle cx="50" cy="50" r="24"/>',
  bottle: '<rect x="40" y="6" width="20" height="14" rx="3"/><path d="M42 20v10c-14 6-18 14-18 26v28a6 6 0 0 0 6 6h40a6 6 0 0 0 6-6V56c0-12-4-20-18-26V20"/><path d="M34 56h32M34 70h32"/>',
  ball: '<circle cx="50" cy="50" r="38"/><path d="M12 50h76M50 12c-18 14-18 62 0 76M50 12c18 14 18 62 0 76"/>',
  blocks: '<rect x="12" y="52" width="34" height="34" rx="4"/><rect x="54" y="52" width="34" height="34" rx="4"/><rect x="33" y="14" width="34" height="34" rx="4"/><circle cx="50" cy="31" r="8"/>',
  box: '<path d="M50 8l38 20v44L50 92 12 72V28z"/><path d="M12 28l38 20 38-20M50 48v44"/><path d="M31 18l38 20"/>',
  wrench: '<path d="M70 12a20 20 0 0 0-22 26L14 72a8 8 0 0 0 12 12l34-34a20 20 0 0 0 26-22l-12 12-10-4-4-10z"/>',
  shirt: '<path d="M34 10l-24 14 10 18 10-5v51h40V37l10 5 10-18L66 10c-2 8-8 12-16 12s-14-4-16-12z"/>',
  gem: '<path d="M26 14h48l16 22-40 52L10 36z"/><path d="M10 36h80M38 14l-8 22 20 52 20-52-8-22M30 36h40"/>',
  car: '<path d="M10 62V50l10-4 10-18h38l10 18 12 4v12z"/><circle cx="30" cy="66" r="9"/><circle cx="72" cy="66" r="9"/><path d="M34 46h34"/>',
  lamp: '<path d="M30 14h40l12 34H18z"/><path d="M50 48v32M32 88h36"/>',
  scissors: '<circle cx="26" cy="72" r="12"/><circle cx="74" cy="72" r="12"/><path d="M34 62L72 10M66 62L28 10"/>',
};

export function iconFor(catSlug = '') {
  const s = catSlug;
  if (/watch/.test(s)) return 'watch';
  if (/jewel|ring|necklace|gem/.test(s)) return 'gem';
  if (/headphone|audio|earbud|speaker/.test(s)) return 'headphones';
  if (/phone|electronic|smart|camera|tablet|charger|computer|drone/.test(s)) return 'device';
  if (/bag|luggage|wallet|backpack|handbag/.test(s)) return 'bag';
  if (/home|garden|furniture|decor|kitchen|plant/.test(s)) return /light|lamp/.test(s) ? 'lamp' : 'plant';
  if (/machin|cnc|industrial|pump|printer|press/.test(s)) return 'gear';
  if (/tool|hardware|drill/.test(s)) return 'wrench';
  if (/beauty|skin|cosmetic|hair|perfume|makeup/.test(s)) return 'bottle';
  if (/sport|fitness|outdoor|yoga|camp/.test(s)) return 'ball';
  if (/toy|game|kids|baby/.test(s)) return 'blocks';
  if (/packag|box|paper|label/.test(s)) return 'box';
  if (/apparel|cloth|shirt|fashion|garment|shoe/.test(s)) return 'shirt';
  if (/vehicle|auto|car|motor/.test(s)) return 'car';
  if (/light/.test(s)) return 'lamp';
  return 'box';
}

function wrapLines(text, max) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > max) { if (cur) lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 3);
}

const FONT = "font-family=\"'Segoe UI',Helvetica,Arial,sans-serif\"";

export function productSvg({ title, vendor, icon, hue, view = 0, tag = '' }) {
  const p = palette(hue + view * 18);
  const id = 'g' + hash(title + view).toString(36);
  const ang = [[0, 0, 1, 1], [1, 0, 0, 1], [0, 1, 1, 0], [0.5, 0, 0.5, 1], [1, 1, 0, 0]][view % 5];
  const lines = wrapLines(title, 26);
  const ic = ICONS[icon] || ICONS.box;
  let deco = '';
  if (view === 0) deco = `<circle cx="640" cy="150" r="170" fill="${p.light}" opacity=".16"/><circle cx="130" cy="700" r="210" fill="${p.accent}" opacity=".10"/>`;
  if (view === 1) deco = Array.from({ length: 6 }, (_, i) => `<circle cx="400" cy="360" r="${120 + i * 55}" fill="none" stroke="#fff" stroke-opacity="${0.16 - i * 0.02}" stroke-width="2"/>`).join('');
  if (view === 2) deco = Array.from({ length: 9 }, (_, i) => `<path d="M${-40 + i * 100} 800L${300 + i * 100} 0" stroke="#fff" stroke-opacity=".07" stroke-width="30"/>`).join('');
  if (view === 3) deco = `<path d="M0 560C200 480 360 660 800 540V800H0z" fill="${p.dark}" opacity=".45"/><circle cx="660" cy="130" r="60" fill="${p.accent}" opacity=".35"/>`;
  if (view >= 4) deco = Array.from({ length: 36 }, (_, i) => `<circle cx="${60 + (i % 6) * 136}" cy="${60 + Math.floor(i / 6) * 136}" r="3" fill="#fff" opacity=".25"/>`).join('');
  const scale = view === 2 ? 3.3 : view === 1 ? 3.8 : 3.6;
  const tx = 400 - 50 * scale, ty = (view === 2 ? 320 : 330) - 50 * scale;
  const titleSvg = lines.map((l, i) => `<text x="400" y="${620 + i * 40}" text-anchor="middle" ${FONT} font-size="32" font-weight="600" fill="#fff">${esc(l)}</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800" role="img" aria-label="${esc(title)}">
<defs><linearGradient id="${id}" x1="${ang[0]}" y1="${ang[1]}" x2="${ang[2]}" y2="${ang[3]}"><stop offset="0" stop-color="${p.mid}"/><stop offset="1" stop-color="${p.dark}"/></linearGradient>
<filter id="s${id}" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="14" stdDeviation="14" flood-color="#000" flood-opacity=".35"/></filter></defs>
<rect width="800" height="800" fill="url(#${id})"/>${deco}
<g transform="translate(${tx} ${ty}) scale(${scale})" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" filter="url(#s${id})">${ic}</g>
${view === 3 ? `<rect x="250" y="268" width="300" height="3" fill="${p.accent}" opacity=".0"/>` : ''}
${titleSvg}
<text x="400" y="${620 + lines.length * 40 + 14}" text-anchor="middle" ${FONT} font-size="20" letter-spacing="3" fill="#fff" fill-opacity=".65">${esc((vendor || '').toUpperCase())}</text>
${tag ? `<rect x="36" y="36" rx="16" width="${40 + tag.length * 11}" height="40" fill="#fff" fill-opacity=".18"/><text x="${56}" y="63" ${FONT} font-size="20" fill="#fff">${esc(tag)}</text>` : ''}
</svg>`;
}

export function logoSvg({ name, hue }) {
  const p = palette(hue);
  const initials = name.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  const id = 'l' + hash(name).toString(36);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="${esc(name)} logo">
<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.light}"/><stop offset="1" stop-color="${p.mid}"/></linearGradient></defs>
<rect width="256" height="256" rx="56" fill="url(#${id})"/><circle cx="196" cy="60" r="70" fill="#fff" opacity=".12"/>
<text x="128" y="156" text-anchor="middle" ${FONT} font-size="104" font-weight="700" fill="#fff" letter-spacing="-2">${esc(initials)}</text></svg>`;
}

export function bannerSvg({ name, tagline, hue, icon }) {
  const p = palette(hue);
  const id = 'b' + hash(name).toString(36);
  const ic = ICONS[icon] || ICONS.box;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 420" width="1600" height="420" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${esc(name)} banner">
<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.dark}"/><stop offset=".6" stop-color="${p.mid}"/><stop offset="1" stop-color="${p.light}"/></linearGradient></defs>
<rect width="1600" height="420" fill="url(#${id})"/>
<circle cx="1320" cy="80" r="260" fill="#fff" opacity=".07"/><circle cx="1500" cy="380" r="190" fill="${p.accent}" opacity=".14"/><circle cx="260" cy="440" r="240" fill="#fff" opacity=".05"/>
<g transform="translate(1090 40) scale(3.4)" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ic}</g>
<text x="90" y="205" ${FONT} font-size="72" font-weight="700" fill="#fff">${esc(name)}</text>
<text x="94" y="262" ${FONT} font-size="30" fill="#fff" fill-opacity=".8">${esc(tagline || '')}</text>
<rect x="94" y="300" width="120" height="6" rx="3" fill="${p.accent}"/></svg>`;
}

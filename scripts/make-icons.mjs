// Generates PWA icons from public/img/logo-bluxury.png using sharp.
// Usage: npm run icons
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'public/img/logo-bluxury.png');
const OUT = path.join(root, 'public/icons');
mkdirSync(OUT, { recursive: true });

const APPS = {
  shopper: { bg: '#0a5c4c', letter: null },
  seller: { bg: '#0a5c4c', letter: 'S' },
  admin: { bg: '#012d24', letter: 'A' },
};

// Gold ribbon with a letter, bottom-right corner (size = canvas px, inset = safe margin fraction)
function ribbonSvg(size, letter, inset = 0) {
  const w = size * 0.32, h = size * 0.2;
  const x = size - w - size * inset, y = size * inset;
  const r = h * 0.28;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f1c56c"/><stop offset=".55" stop-color="#b78d44"/><stop offset="1" stop-color="#976f2e"/></linearGradient></defs>
<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="url(#g)" stroke="#fbf5e8" stroke-width="${size * 0.006}"/>
<text x="${x + w / 2}" y="${y + h * 0.5}" text-anchor="middle" dominant-baseline="central" font-family="Georgia,'Times New Roman',serif" font-weight="700" font-size="${h * 0.78}" fill="#012d24">${letter}</text>
</svg>`);
}

async function make(app, size, { maskable = false } = {}) {
  const { letter } = APPS[app];
  // The crest is a near-square emerald tile with the mark centred; used full-bleed
  // (the mark sits well inside the 80% maskable safe zone).
  const base = await sharp(SRC).resize(size, size, { fit: 'cover' }).png().toBuffer();
  const layers = [];
  if (app === 'admin') layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="100%" height="100%" fill="#012d24" fill-opacity=".3"/></svg>`) });
  if (letter) layers.push({ input: ribbonSvg(size, letter, maskable ? 0.11 : 0.05) });
  return sharp(base).composite(layers).png({ compressionLevel: 9 });
}

for (const app of Object.keys(APPS)) {
  await (await make(app, 192)).toFile(path.join(OUT, `${app}-192.png`));
  await (await make(app, 512)).toFile(path.join(OUT, `${app}-512.png`));
  await (await make(app, 512, { maskable: true })).toFile(path.join(OUT, `${app}-maskable-512.png`));
}
await (await make('shopper', 180)).toFile(path.join(OUT, 'apple-touch-180.png'));
await (await make('shopper', 32)).toFile(path.join(OUT, 'favicon-32.png'));
await (await make('seller', 180)).toFile(path.join(OUT, 'apple-touch-seller-180.png'));
await (await make('admin', 180)).toFile(path.join(OUT, 'apple-touch-admin-180.png'));
console.log('icons written to', OUT);

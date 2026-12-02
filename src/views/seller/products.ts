import { icon } from '../ui';
import { html, raw, SafeHtml, mediaUrl, money, statusBadge, csrfInput, pager, imageUploader } from './ui';

export interface ProdRow { id: number; title: string; status: string; base_price: number; moq: number; unit: string; stock: number; sold_count: number; cat: string | null; img: string | null; created_at: string; views: number }

export function productsListBody(o: { rows: ProdRow[]; q: string; status: string; page: number; pages: number; total: number; csrf: string; counts: Record<string, number> }): SafeHtml {
  const tabs = ['', 'active', 'draft', 'archived'].map((s) => html`<a class="sc-tab${o.status === s ? ' is-active' : ''}" href="/seller/products?${new URLSearchParams(s ? { status: s } : {}).toString()}">${s ? s[0].toUpperCase() + s.slice(1) : 'All'} <em>${s ? (o.counts[s] ?? 0) : Object.values(o.counts).reduce((a, b) => a + b, 0)}</em></a>`);
  return html`
  <header class="sc-head"><h1>Products</h1><a class="sc-btn sc-btn-primary" href="/seller/products/new">${icon('plus')}<span>Add product</span></a></header>
  <div class="sc-tabs">${tabs}</div>
  <form class="sc-toolbar" method="get" action="/seller/products" role="search">
    <input type="search" name="q" value="${o.q}" placeholder="Search your products…" aria-label="Search products">
    <input type="hidden" name="status" value="${o.status}">
    <button class="sc-btn">${icon('search')}<span>Search</span></button>
  </form>
  <form method="post" action="/seller/products/bulk" data-bulk>
    ${csrfInput(o.csrf)}
    <div class="sc-bulk" hidden>
      <span><b data-bulk-count>0</b> selected</span>
      <button class="sc-btn" name="action" value="archive" data-confirm="Archive the selected products? They will disappear from your store.">Archive</button>
      <button class="sc-btn" name="action" value="activate">Publish</button>
      <button class="sc-btn" name="action" value="draft">Set as draft</button>
      <button class="sc-btn sc-btn-danger" name="action" value="delete" data-confirm="Delete the selected products and their photos permanently? Products that already have orders are archived instead.">Delete</button>
    </div>
    ${o.rows.length ? html`
    <div class="sc-tablewrap"><table class="sc-table sc-stack sc-products">
      <thead><tr><th><input type="checkbox" data-bulk-all aria-label="Select all"></th><th>Product</th><th>Status</th><th class="r">Price</th><th class="r">MOQ</th><th class="r">Stock</th><th class="r">Sold</th><th class="r">Views 30d</th><th></th></tr></thead>
      <tbody>${o.rows.map((p) => html`<tr>
        <td class="c-sel"><input type="checkbox" name="ids" value="${p.id}" data-bulk-item aria-label="Select ${p.title}"></td>
        <td class="pcell">${p.img ? html`<img src="${mediaUrl(p.img)}" alt="" loading="lazy">` : html`<span class="noimg">no image</span>`}<div><a href="/seller/products/${p.id}/edit"><b>${p.title}</b></a><small>${p.cat ?? 'Uncategorised'}</small></div></td>
        <td data-label="Status">${statusBadge(p.status)}</td>
        <td class="r" data-label="Price">${money(p.base_price)}</td><td class="r" data-label="MOQ">${p.moq} ${p.unit}</td><td class="r" data-label="Stock">${p.stock}</td><td class="r" data-label="Sold">${p.sold_count}</td><td class="r" data-label="Views 30d">${p.views}</td>
        <td class="r nowrap c-act"><a class="sc-btn sc-btn-sm" href="/seller/products/${p.id}/edit">${icon('edit')}<span>Edit</span></a></td>
      </tr>`)}</tbody>
    </table></div>` : html`<div class="sc-empty">${icon('box')}<h3>No products found</h3><p>${o.q || o.status ? 'Try a different search or filter.' : 'Add your first product to start selling.'}</p><a class="sc-btn sc-btn-primary" href="/seller/products/new">${icon('plus')}<span>Add product</span></a></div>`}
  </form>
  ${pager('/seller/products', o.page, o.pages, { q: o.q, status: o.status })}`;
}

/* ---------- product form ---------- */
export interface FormVals {
  id?: number; title: string; category_id: string; description: string; moq: string; unit: string;
  old_price: string; sample_price: string; stock: string; lead_time_days: string;
  customizable: boolean; instant_order: boolean; status: string;
  specs: [string, string][]; tiers: { min: string; max: string; price: string }[]; variants: { name: string; opts: string }[]; images: string[];
}
export interface Cat { id: number; name: string; parent_id: number | null }

export const emptyForm = (): FormVals => ({
  title: '', category_id: '', description: '', moq: '1', unit: 'piece', old_price: '', sample_price: '', stock: '1000', lead_time_days: '7',
  customizable: false, instant_order: false, status: 'active', specs: [['', '']], tiers: [{ min: '1', max: '', price: '' }], variants: [], images: [],
});

const specRow = (k = '', v = '') => html`<div class="rep-row"><input name="spec_k" value="${k}" placeholder="e.g. Material" aria-label="Spec name"><input name="spec_v" value="${v}" placeholder="e.g. 304 stainless steel" aria-label="Spec value"><button type="button" class="rep-x" aria-label="Remove row">${icon('close')}</button></div>`;
const tierRow = (min = '', max = '', price = '') => html`<div class="rep-row tier"><input name="tier_min" type="number" min="1" step="1" value="${min}" placeholder="From qty" aria-label="From quantity"><input name="tier_max" type="number" min="1" step="1" value="${max}" placeholder="To qty (blank = no limit)" aria-label="To quantity"><span class="cur"><i>$</i><input name="tier_price" type="number" min="0.01" step="0.01" value="${price}" placeholder="Unit price" aria-label="Unit price in USD"></span><button type="button" class="rep-x" aria-label="Remove row">${icon('close')}</button></div>`;
const varRow = (n = '', o = '') => html`<div class="rep-row"><input name="var_name" value="${n}" placeholder="e.g. Color" aria-label="Variant name"><input name="var_opts" value="${o}" placeholder="Options, comma separated: Red, Blue, Black" aria-label="Variant options"><button type="button" class="rep-x" aria-label="Remove row">${icon('close')}</button></div>`;

export function catOptions(cats: Cat[], sel: string): SafeHtml {
  const tops = cats.filter((c) => !c.parent_id);
  const kids = (id: number) => cats.filter((c) => c.parent_id === id);
  const opt = (c: Cat, pre = '') => html`<option value="${c.id}" ${String(c.id) === sel ? raw('selected') : ''}>${pre}${c.name}</option>`;
  const seen = new Set<number>();
  const out: SafeHtml[] = [];
  for (const t of tops) { seen.add(t.id); out.push(opt(t)); for (const k of kids(t.id)) { seen.add(k.id); out.push(opt(k, '  – ')); } }
  for (const c of cats) if (!seen.has(c.id)) out.push(opt(c));
  return html`${out}`;
}

export function productFormBody(o: { v: FormVals; cats: Cat[]; csrf: string; action: string; isNew: boolean; error?: string; slug: string; onboarding?: boolean }): SafeHtml {
  const v = o.v;
  const units = ['piece', 'set', 'pair', 'box', 'carton', 'kg', 'meter', 'roll', 'pack'];
  return html`
  <header class="sc-head"><div><a class="sc-back" href="/seller/products">${icon('chev')}<span>Products</span></a><h1>${o.isNew ? 'Add product' : 'Edit product'}</h1></div>
    ${!o.isNew && v.id ? html`<a class="sc-btn" href="/p/${v.id}" target="_blank" rel="noopener"><span>View listing</span></a>` : ''}</header>
  ${o.error ? html`<div class="sc-alert sc-err" role="alert">${o.error}</div>` : ''}
  <form method="post" action="${o.action}" class="sc-form pf" data-product-form novalidate>
    ${csrfInput(o.csrf)}
    <section class="sc-card">
      <h2>Basic information</h2>
      <label class="fld"><span>Product title *</span><input name="title" required maxlength="140" value="${v.title}" placeholder="e.g. Insulated stainless steel water bottle 500ml"></label>
      <div class="grid2">
        <label class="fld"><span>Category *</span><select name="category_id" required><option value="">Select a category…</option>${catOptions(o.cats, v.category_id)}</select></label>
        <label class="fld"><span>Status</span><select name="status">${['active', 'draft', 'archived'].map((s) => html`<option value="${s}" ${v.status === s ? raw('selected') : ''}>${s === 'active' ? 'Active (visible)' : s === 'draft' ? 'Draft (hidden)' : 'Archived (hidden)'}</option>`)}</select></label>
      </div>
      <label class="fld"><span>Description</span><textarea name="description" rows="6" maxlength="8000" placeholder="Describe materials, features, packaging, certifications…">${v.description}</textarea></label>
    </section>

    <section class="sc-card">
      <h2>Photos</h2>
      <p class="sc-muted">The first photo is the cover. Drag to reorder. JPG, PNG or WebP.</p>
      ${imageUploader('image', v.images, { multi: true, label: 'Add product photos', csrf: o.csrf })}
    </section>

    <section class="sc-card">
      <h2>Pricing &amp; order quantity</h2>
      <div class="grid3">
        <label class="fld"><span>Min. order quantity (MOQ) *</span><input name="moq" type="number" min="1" step="1" required value="${v.moq}"></label>
        <label class="fld"><span>Unit</span><select name="unit">${[...new Set([...units, v.unit])].map((u) => html`<option ${u === v.unit ? raw('selected') : ''}>${u}</option>`)}</select></label>
        <label class="fld"><span>Sample price (USD)</span><span class="cur"><i>$</i><input name="sample_price" type="number" min="0" step="0.01" value="${v.sample_price}" placeholder="optional"></span></label>
      </div>
      <h3>Price tiers (USD per unit) *</h3>
      <p class="sc-muted">Lower prices for larger quantities. Leave “To qty” blank on the last tier.</p>
      <div class="rep" data-rep="tiers">${v.tiers.map((t) => tierRow(t.min, t.max, t.price))}</div>
      <template data-tpl="tiers">${tierRow()}</template>
      <button type="button" class="sc-btn sc-btn-sm" data-add="tiers">${icon('plus')}<span>Add price tier</span></button>
      <div class="grid3 mt">
        <label class="fld"><span>Original price (strikethrough)</span><span class="cur"><i>$</i><input name="old_price" type="number" min="0" step="0.01" value="${v.old_price}" placeholder="optional"></span></label>
      </div>
    </section>

    <section class="sc-card">
      <h2>Variants</h2>
      <p class="sc-muted">E.g. Color: Red, Blue — or Size: S, M, L.</p>
      <div class="rep" data-rep="variants">${v.variants.map((r) => varRow(r.name, r.opts))}</div>
      <template data-tpl="variants">${varRow()}</template>
      <button type="button" class="sc-btn sc-btn-sm" data-add="variants">${icon('plus')}<span>Add variant</span></button>
    </section>

    <section class="sc-card">
      <h2>Specifications</h2>
      <div class="rep" data-rep="specs">${v.specs.map(([k, val]) => specRow(k, val))}</div>
      <template data-tpl="specs">${specRow()}</template>
      <button type="button" class="sc-btn sc-btn-sm" data-add="specs">${icon('plus')}<span>Add specification</span></button>
    </section>

    <section class="sc-card">
      <h2>Inventory &amp; fulfilment</h2>
      <div class="grid3">
        <label class="fld"><span>Stock</span><input name="stock" type="number" min="0" step="1" value="${v.stock}"></label>
        <label class="fld"><span>Lead time (days)</span><input name="lead_time_days" type="number" min="0" step="1" value="${v.lead_time_days}"></label>
      </div>
      <label class="chk"><input type="checkbox" name="customizable" value="1" ${v.customizable ? raw('checked') : ''}> Customization available (logo, packaging, OEM/ODM)</label>
      <label class="chk"><input type="checkbox" name="instant_order" value="1" ${v.instant_order ? raw('checked') : ''}> Instant order — buyers can check out without negotiating</label>
    </section>

    <div class="sc-savebar">
      <button class="sc-btn sc-btn-primary sc-btn-lg" type="submit">${o.isNew ? 'Publish product' : 'Save changes'}</button>
      <a class="sc-btn sc-btn-lg" href="/seller/products">Cancel</a>
      ${!o.isNew && v.id ? html`<button class="sc-btn sc-btn-danger" type="submit" data-nolock formaction="/seller/products/${v.id}/archive" formnovalidate data-confirm="Archive this product? It will no longer appear in your store.">Archive</button><button class="sc-btn sc-btn-danger" type="submit" data-nolock formaction="/seller/products/${v.id}/delete" formnovalidate data-confirm="Delete this product and its photos permanently? This cannot be undone. If it already has orders it is archived instead.">Delete</button>` : ''}
    </div>
  </form>`;
}

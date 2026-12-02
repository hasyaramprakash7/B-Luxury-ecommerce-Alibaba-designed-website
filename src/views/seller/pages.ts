import { html, raw, SafeHtml, type VendorRow, mediaUrl, money, cents, statusBadge, csrfInput, pager, imageUploader, parseJson, isHex } from './ui';
import { storeLinkCard } from './dashboard';
import { icon } from '../ui';
import { catOptions, type Cat } from './products';

/* ---------------- orders ---------------- */
export interface OrderRow {
  id: number; status: string; payment_status: string; total: number; subtotal: number; shipping: number; tracking_no: string | null;
  created_at: string; buyer: string; address: Record<string, string> | null; note: string | null;
  items: { title: string; qty: number; unit_price: number; image_key: string | null }[];
  events: { status: string; note: string | null; created_at: string }[];
}
const NEXT: Record<string, { to: string; label: string }> = {
  paid: { to: 'processing', label: 'Start processing' },
  processing: { to: 'shipped', label: 'Mark as shipped' },
  shipped: { to: 'delivered', label: 'Mark as delivered' },
};

export function ordersBody(o: { rows: OrderRow[]; status: string; page: number; pages: number; csrf: string; counts: Record<string, number> }): SafeHtml {
  const filters = ['', 'paid', 'processing', 'shipped', 'delivered', 'completed', 'pending', 'cancelled'];
  return html`
  <header class="sc-head"><h1>Orders</h1></header>
  <div class="sc-tabs">${filters.map((s) => html`<a class="sc-tab${o.status === s ? ' is-active' : ''}" href="/seller/orders${s ? '?status=' + s : ''}">${s || 'All'}${s && o.counts[s] ? html` <em>${o.counts[s]}</em>` : ''}</a>`)}</div>
  ${o.rows.length ? o.rows.map((r) => {
    const nx = NEXT[r.status];
    const a = r.address;
    return html`<article class="sc-card order" id="o${r.id}">
      <header class="order-h"><div><b>Order #${r.id}</b> <span class="sc-muted">${r.created_at} · ${r.buyer}</span></div><div>${statusBadge(r.status)} <span class="sc-pill pay-${r.payment_status}">${r.payment_status}</span></div></header>
      <ul class="order-items">${r.items.map((i) => html`<li>${i.image_key ? html`<img src="${mediaUrl(i.image_key)}" alt="">` : html`<span class="noimg"></span>`}<span>${i.title}</span><span class="sc-muted">${i.qty} × ${money(i.unit_price)}</span><b>${money(i.qty * i.unit_price)}</b></li>`)}</ul>
      <div class="order-meta">
        <div><small>Ship to</small><p>${a ? [a.full_name, a.line1, a.line2, [a.city, a.state, a.postal].filter(Boolean).join(' '), a.country].filter(Boolean).join(', ') : '—'}</p></div>
        <div><small>Totals</small><p>Items ${money(r.subtotal)} · Shipping ${money(r.shipping)}<br><b>Total ${money(r.total)}</b></p></div>
        ${r.tracking_no ? html`<div><small>Tracking no.</small><p><b>${r.tracking_no}</b></p></div>` : ''}
      </div>
      ${nx ? html`<form method="post" action="/seller/orders/${r.id}/status" class="order-act">${csrfInput(o.csrf)}<input type="hidden" name="status" value="${nx.to}">
        ${nx.to === 'shipped' ? html`<input name="tracking_no" required maxlength="80" placeholder="Tracking number *" aria-label="Tracking number">` : ''}
        <input name="note" maxlength="200" placeholder="Note to buyer (optional)" aria-label="Note">
        <button class="sc-btn sc-btn-primary">${nx.label}</button></form>` : r.status === 'pending' ? html`<p class="sc-muted">Waiting for the buyer's payment.</p>` : ''}
      <details class="order-tl"><summary>Timeline</summary><ol>${r.events.map((e) => html`<li><b>${e.status}</b> <span class="sc-muted">${e.created_at}</span>${e.note ? html` — ${e.note}` : ''}</li>`)}</ol></details>
    </article>`;
  }) : html`<div class="sc-empty">${icon('truck')}<h3>No orders ${o.status ? 'with this status' : 'yet'}</h3><p>Orders from buyers will appear here. Share your store link to get your first one.</p><a class="sc-btn sc-btn-primary" href="/seller">Get my store link</a></div>`}
  ${pager('/seller/orders', o.page, o.pages, { status: o.status })}`;
}

/* ---------------- RFQ ---------------- */
export interface RfqRow { id: number; title: string; description: string | null; quantity: number; unit: string | null; target_price: number | null; ship_to_country: string | null; created_at: string; cat: string | null; buyer: string;
  quote: { unit_price: number; moq: number | null; lead_time_days: number | null; message: string | null; status: string } | null }
export function rfqBody(o: { rows: RfqRow[]; all: boolean; csrf: string }): SafeHtml {
  return html`
  <header class="sc-head"><h1>Requests for quotation</h1>
    <a class="sc-btn" href="/seller/rfq${o.all ? '' : '?all=1'}">${o.all ? 'Show matching my categories' : 'Show all open RFQs'}</a></header>
  <p class="sc-muted">${o.all ? 'All open requests from buyers.' : 'Open requests that match the categories of your products.'} Quote quickly — buyers usually pick within 48 hours.</p>
  ${o.rows.length ? o.rows.map((r) => html`<article class="sc-card rfq" id="r${r.id}">
    <header class="order-h"><div><b>${r.title}</b><br><span class="sc-muted">${r.cat ?? 'Any category'} · by ${r.buyer} · ${r.created_at}</span></div>${r.quote ? statusBadge(r.quote.status) : html`<span class="sc-pill st-open">open</span>`}</header>
    ${r.description ? html`<p>${r.description}</p>` : ''}
    <ul class="rfq-facts"><li><small>Quantity</small><b>${r.quantity} ${r.unit ?? ''}</b></li><li><small>Target price</small><b>${r.target_price ? money(r.target_price) : '—'}</b></li><li><small>Ship to</small><b>${r.ship_to_country ?? '—'}</b></li></ul>
    <details ${r.quote ? '' : raw('open')}><summary>${r.quote ? 'Your quote — update' : 'Send a quote'}</summary>
      <form method="post" action="/seller/rfq/${r.id}/quote" class="sc-form">${csrfInput(o.csrf)}
        <div class="grid3">
          <label class="fld"><span>Unit price (USD) *</span><span class="cur"><i>$</i><input name="unit_price" type="number" step="0.01" min="0.01" required value="${r.quote ? cents(r.quote.unit_price) : ''}"></span></label>
          <label class="fld"><span>MOQ</span><input name="moq" type="number" min="1" value="${r.quote?.moq ?? ''}"></label>
          <label class="fld"><span>Lead time (days)</span><input name="lead_time_days" type="number" min="0" value="${r.quote?.lead_time_days ?? ''}"></label>
        </div>
        <label class="fld"><span>Message</span><textarea name="message" rows="3" maxlength="2000" placeholder="Materials, packaging, shipping terms, samples…">${r.quote?.message ?? ''}</textarea></label>
        <button class="sc-btn sc-btn-primary">${r.quote ? 'Update quote' : 'Submit quote'}</button>
      </form></details>
  </article>`) : html`<div class="sc-empty">${icon('doc')}<h3>No open RFQs</h3><p>${o.all ? 'Nothing is open right now.' : 'Nothing matches your categories right now.'}</p></div>`}`;
}

/* ---------------- inquiries ---------------- */
export function inquiriesBody(rows: { id: number; buyer: string; subject: string | null; product: string | null; last_message_at: string; snippet: string | null; n: number }[]): SafeHtml {
  return html`
  <header class="sc-head"><h1>Inquiries &amp; messages</h1></header>
  ${rows.length ? html`<div class="sc-card nopad"><ul class="inq">${rows.map((r) => html`<li><a href="/messages/${r.id}"><div class="inq-av">${(r.buyer || '?').slice(0, 1).toUpperCase()}</div><div class="inq-b"><b>${r.buyer}</b><span class="sc-muted"> · ${r.product ?? r.subject ?? 'General inquiry'}</span><p>${r.snippet ?? ''}</p></div><time class="sc-muted">${r.last_message_at}</time></a></li>`)}</ul></div>`
    : html`<div class="sc-empty">${icon('inbox')}<h3>No inquiries yet</h3><p>When buyers click “Chat now” or “Send inquiry” on your products or store, the conversation appears here.</p></div>`}`;
}

/* ---------------- store settings ---------------- */
export interface StoreForm { company_name: string; tagline: string; description: string; country: string; city: string; year_established: string; employees: string; main_categories: string; business_type: string; certifications: string; theme_color: string; revenue_range: string; logo_key: string; banner_key: string }
export const storeFormFrom = (v: VendorRow): StoreForm => ({
  company_name: v.company_name, tagline: v.tagline ?? '', description: v.description ?? '', country: v.country ?? '', city: v.city ?? '',
  year_established: v.year_established ? String(v.year_established) : '', employees: v.employees ?? '', main_categories: v.main_categories ?? '',
  business_type: v.business_type ?? 'Manufacturer', certifications: parseJson<string[]>(v.certifications, []).join(', '),
  theme_color: isHex(v.theme_color) && v.theme_color.toLowerCase() !== '#ff6a00' ? v.theme_color! : '#0a5c4c', revenue_range: v.revenue_range ?? '', logo_key: v.logo_key ?? '', banner_key: v.banner_key ?? '',
});

function profileFields(f: StoreForm): SafeHtml {
  const types = ['Manufacturer', 'Trading company', 'Wholesaler', 'Distributor', 'Brand owner', 'Service provider'];
  const emp = ['1-10', '11-50', '51-100', '101-300', '301-1000', '1000+'];
  return html`
    <label class="fld"><span>Company name *</span><input name="company_name" required maxlength="100" value="${f.company_name}"></label>
    <label class="fld"><span>Tagline</span><input name="tagline" maxlength="140" value="${f.tagline}" placeholder="One line that tells buyers what you do"></label>
    <label class="fld"><span>About your company</span><textarea name="description" rows="6" maxlength="6000" placeholder="History, factory size, strengths, markets served…">${f.description}</textarea></label>
    <div class="grid3">
      <label class="fld"><span>Country</span><input name="country" maxlength="60" value="${f.country}"></label>
      <label class="fld"><span>City</span><input name="city" maxlength="60" value="${f.city}"></label>
      <label class="fld"><span>Year established</span><input name="year_established" type="number" min="1800" max="2100" value="${f.year_established}"></label>
      <label class="fld"><span>Business type</span><select name="business_type">${[...new Set([...types, f.business_type])].map((t) => html`<option ${t === f.business_type ? raw('selected') : ''}>${t}</option>`)}</select></label>
      <label class="fld"><span>Employees</span><select name="employees"><option value="">—</option>${[...new Set([...emp, f.employees].filter(Boolean))].map((t) => html`<option ${t === f.employees ? raw('selected') : ''}>${t}</option>`)}</select></label>
      <label class="fld"><span>Annual revenue</span><input name="revenue_range" maxlength="40" value="${f.revenue_range}" placeholder="e.g. US$1M – 5M"></label>
    </div>
    <label class="fld"><span>Main categories / products</span><input name="main_categories" maxlength="200" value="${f.main_categories}" placeholder="Comma separated: Bottles, Drinkware, Gifts"></label>`;
}

export function storeBody(o: { f: StoreForm; vendor: VendorRow; csrf: string; origin: string; error?: string }): SafeHtml {
  const f = o.f;
  return html`
  <header class="sc-head"><h1>My store</h1><a class="sc-btn" href="/${o.vendor.slug}" target="_blank" rel="noopener">${icon('store')}<span>Preview store</span></a></header>
  ${o.error ? html`<div class="sc-alert sc-err" role="alert">${o.error}</div>` : ''}
  ${storeLinkCard(o.vendor, o.origin)}
  <form method="post" action="/seller/store" class="sc-form" data-store-form>
    ${csrfInput(o.csrf)}
    <section class="sc-card"><h2>Branding</h2>
      <div class="grid2">
        <div id="logo"><h3>Logo</h3>${imageUploader('logo_key', f.logo_key ? [f.logo_key] : [], { multi: false, label: 'Upload logo', hint: 'Square image works best', csrf: o.csrf })}</div>
        <div id="banner"><h3>Home banner (first screen of your app)</h3>${imageUploader('banner_key', f.banner_key ? [f.banner_key] : [], { multi: false, label: 'Upload banner image', hint: 'Shown behind the headline on your app and store home. Wide image, around 1600×900', csrf: o.csrf })}</div>
      </div>
      <div class="grid3 mt"><label class="fld"><span>Theme color</span><span class="colorpick"><input type="color" name="theme_color" value="${f.theme_color}" data-theme-input><code data-theme-code>${f.theme_color}</code></span></label></div>
      <div class="theme-prev" data-theme-prev style="--accent:${f.theme_color}"><span class="tp-btn">Contact supplier</span><span class="tp-tab">Products</span><span class="tp-badge">Verified</span></div>
    </section>
    <section class="sc-card"><h2>Company profile</h2>${profileFields(f)}
      <label class="fld"><span>Certifications</span><input name="certifications" maxlength="300" value="${f.certifications}" placeholder="Comma separated: ISO 9001, CE, FDA, BSCI"></label>
    </section>
    <div class="sc-savebar"><button class="sc-btn sc-btn-primary sc-btn-lg">Save store</button><a class="sc-btn sc-btn-lg" href="/${o.vendor.slug}" target="_blank" rel="noopener">Preview</a></div>
  </form>`;
}

/* ---------------- onboarding wizard ---------------- */
export function onboardingBody(o: { step: number; vendor: VendorRow; f: StoreForm; cats: Cat[]; csrf: string; origin: string; error?: string }): SafeHtml {
  const steps = ['Company profile', 'Logo & banner', 'First product'];
  return html`
  <header class="sc-head"><h1>Set up your store</h1><a class="sc-btn" href="/seller">Skip for now</a></header>
  <ol class="wiz" aria-label="Progress">${steps.map((s, i) => html`<li class="${i + 1 === o.step ? 'is-cur' : i + 1 < o.step ? 'is-done' : ''}"><span>${i + 1 < o.step ? icon('check') : i + 1}</span>${s}</li>`)}</ol>
  ${o.error ? html`<div class="sc-alert sc-err" role="alert">${o.error}</div>` : ''}
  ${o.step === 1 ? html`<form method="post" action="/seller/onboarding/1" class="sc-form sc-card">${csrfInput(o.csrf)}<h2>Tell buyers about your company</h2>${profileFields(o.f)}
      <label class="fld"><span>Certifications</span><input name="certifications" maxlength="300" value="${o.f.certifications}" placeholder="ISO 9001, CE…"></label>
      <div class="sc-savebar"><button class="sc-btn sc-btn-primary sc-btn-lg">Save &amp; continue</button></div></form>` : ''}
  ${o.step === 2 ? html`<form method="post" action="/seller/onboarding/2" class="sc-form sc-card">${csrfInput(o.csrf)}<h2>Make your store recognisable</h2>
      <div class="grid2"><div><h3>Logo</h3>${imageUploader('logo_key', o.f.logo_key ? [o.f.logo_key] : [], { multi: false, label: 'Upload logo', csrf: o.csrf })}</div>
      <div><h3>Home banner</h3>${imageUploader('banner_key', o.f.banner_key ? [o.f.banner_key] : [], { multi: false, label: 'Upload banner image', csrf: o.csrf })}</div></div>
      <div class="sc-savebar"><a class="sc-btn sc-btn-lg" href="/seller/onboarding?step=1">Back</a><button class="sc-btn sc-btn-primary sc-btn-lg">Save &amp; continue</button></div></form>` : ''}
  ${o.step === 3 ? html`<form method="post" action="/seller/onboarding/3" class="sc-form sc-card" data-product-form>${csrfInput(o.csrf)}<h2>Add your first product</h2>
      <label class="fld"><span>Product title *</span><input name="title" required maxlength="140"></label>
      <div class="grid3">
        <label class="fld"><span>Category *</span><select name="category_id" required><option value="">Select…</option>${catOptions(o.cats, '')}</select></label>
        <label class="fld"><span>MOQ *</span><input name="moq" type="number" min="1" value="1" required></label>
        <label class="fld"><span>Unit price (USD) *</span><span class="cur"><i>$</i><input name="tier_price" type="number" step="0.01" min="0.01" required></span></label>
      </div>
      <input type="hidden" name="tier_min" value="1"><input type="hidden" name="tier_max" value="">
      <label class="fld"><span>Description</span><textarea name="description" rows="4"></textarea></label>
      ${imageUploader('image', [], { multi: true, label: 'Add product photos', csrf: o.csrf })}
      <div class="sc-savebar"><a class="sc-btn sc-btn-lg" href="/seller/onboarding?step=2">Back</a><button class="sc-btn sc-btn-primary sc-btn-lg">Publish &amp; finish</button></div></form>` : ''}`;
}

/* ---------------- analytics ---------------- */
export function barChart(days: { day: string; n: number }[]): SafeHtml {
  const W = 720, H = 220, pl = 34, pb = 26, pt = 10;
  const max = Math.max(1, ...days.map((d) => d.n));
  const nice = max <= 5 ? 5 : Math.ceil(max / 5) * 5;
  const bw = (W - pl) / days.length;
  const bars = days.map((d, i) => {
    const h = ((H - pb - pt) * d.n) / nice;
    const x = pl + i * bw + 2;
    return `<rect x="${x.toFixed(1)}" y="${(H - pb - h).toFixed(1)}" width="${Math.max(2, bw - 4).toFixed(1)}" height="${h.toFixed(1)}" rx="2" class="bar"><title>${d.day}: ${d.n} views</title></rect>`;
  }).join('');
  const grid = [0, 0.5, 1].map((t) => { const y = H - pb - (H - pb - pt) * t; return `<line x1="${pl}" x2="${W}" y1="${y}" y2="${y}" class="grid"/><text x="${pl - 6}" y="${y + 4}" text-anchor="end" class="ax">${Math.round(nice * t)}</text>`; }).join('');
  const lbl = days.map((d, i) => (i % Math.ceil(days.length / 6) === 0 ? `<text x="${pl + i * bw + bw / 2}" y="${H - 8}" text-anchor="middle" class="ax">${d.day.slice(5)}</text>` : '')).join('');
  return raw(`<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Store views per day, last ${days.length} days">${grid}${bars}${lbl}</svg>`);
}

export function analyticsBody(o: { days: { day: string; n: number }[]; total: number; storeViews: number; productViews: number; top: { id: number; title: string; views: number }[]; range: number }): SafeHtml {
  return html`
  <header class="sc-head"><h1>Analytics</h1><div class="sc-tabs inline">${[7, 30, 90].map((r) => html`<a class="sc-tab${o.range === r ? ' is-active' : ''}" href="/seller/analytics?range=${r}">${r} days</a>`)}</div></header>
  <section class="kpis"><div class="kpi"><span class="kpi-v">${o.total}</span><span class="kpi-l">Total views</span></div><div class="kpi"><span class="kpi-v">${o.storeViews}</span><span class="kpi-l">Store page views</span></div><div class="kpi"><span class="kpi-v">${o.productViews}</span><span class="kpi-l">Product views</span></div></section>
  <section class="sc-card"><h2>Views per day</h2>${barChart(o.days)}</section>
  <section class="sc-card"><h2>Top products</h2>${o.top.length ? html`<table class="sc-table"><thead><tr><th>Product</th><th class="r">Views</th></tr></thead><tbody>${o.top.map((p) => html`<tr><td><a href="/seller/products/${p.id}/edit">${p.title}</a></td><td class="r">${p.views}</td></tr>`)}</tbody></table>` : html`<p class="sc-muted">No product views in this period yet.</p>`}</section>`;
}

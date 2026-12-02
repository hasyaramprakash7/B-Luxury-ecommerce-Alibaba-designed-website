import { appsOrigin } from '../../lib/appsurl';
import { html, raw, SafeHtml, type VendorRow, mediaUrl, money, statusBadge, isApproved } from './ui';
import { icon } from '../ui';
import { qrSvg } from './qr';

export function storeLinkCard(vendor: VendorRow, origin: string): SafeHtml {
  const live = isApproved(vendor);
  // approved stores share the vendor-app address (opens in Chrome, not the B Luxury app); pending ones stay on the owner-preview address
  const url = `${live ? appsOrigin(origin) : origin}/${vendor.slug}/`;
  let qr = '';
  try { qr = qrSvg(url, 168); } catch { /* ignore */ }
  const text = `Visit ${vendor.company_name} on B Luxury: ${url}`;
  return html`
  <section class="store-link-card${live ? '' : ' is-private'}" aria-labelledby="slc-h">
    <div class="slc-main">
      <span class="slc-kicker">${live ? 'Your public store is live' : 'Not public until approved'}</span>
      <h2 id="slc-h">Your store link</h2>
      <div class="slc-url">
        <input type="text" readonly value="${url}" id="store-url" aria-label="Your store link" onfocus="this.select()">
        <button type="button" class="sc-btn sc-btn-primary" data-copy="${url}" data-copy-label="Copy link">${icon('copy')}<span>Copy link</span></button>
      </div>
      ${live ? '' : html`<p class="slc-private">${icon('lock')}<span>Not public until approved. Only you can open this link right now (owner preview).</span></p>`}
      <div class="slc-actions">
        <a class="sc-btn" href="/${vendor.slug}" target="_blank" rel="noopener">${icon('store')}<span>${live ? 'Open store' : 'Preview store'}</span></a>
        <button type="button" class="sc-btn" data-share-url="${url}" data-share-title="${vendor.company_name}" data-share-text="${text}">${icon('share')}<span>Share</span></button>
        <a class="sc-btn" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener"><span>WhatsApp</span></a>
        <a class="sc-btn" href="mailto:?subject=${encodeURIComponent(vendor.company_name + ' on B Luxury')}&amp;body=${encodeURIComponent(text)}">${icon('mail')}<span>Email</span></a>
      </div>
      <p class="slc-hint">${live ? html`Anyone with this link sees only <strong>your</strong> catalog: banner, products, company profile and a way to contact you.` : html`Once the B Luxury team approves your business, this link starts working for everyone.`}</p>
    </div>
    <div class="slc-qr">${raw(qr)}<small>Scan to open your store</small>
      ${qr ? html`<a href="/seller/store" class="slc-dl" data-qr-download>${icon('download')}<span>Download QR</span></a>` : ''}</div>
  </section>`;
}

export interface DashData {
  vendor: VendorRow; origin: string;
  kpi: { products: number; orders: number; rfq: number; inquiries: number; views7: number; pendingOrders: number };
  checklist: { logo: boolean; banner: boolean; product: boolean; profile: boolean };
  recentOrders: { id: number; status: string; total: number; created_at: string; buyer: string }[];
  topProducts: { id: number; title: string; views: number }[];
  welcome: boolean;
}

export function dashboardBody(d: DashData): SafeHtml {
  const done = Object.values(d.checklist).filter(Boolean).length;
  const items: [boolean, string, string][] = [
    [d.checklist.logo, 'Add your company logo', '/seller/store#logo'],
    [d.checklist.banner, 'Upload a store banner', '/seller/store#banner'],
    [d.checklist.product, 'Publish your first product', '/seller/products/new'],
    [d.checklist.profile, 'Complete your company profile', '/seller/store'],
  ];
  const kp = (label: string, val: number, href: string, hint = '') => html`<a class="kpi" href="${href}"><span class="kpi-v">${val}</span><span class="kpi-l">${label}</span>${hint ? html`<small>${hint}</small>` : ''}</a>`;
  return html`
  ${d.welcome ? html`<div class="sc-alert sc-ok" role="status">Welcome aboard! Your store is ready — share the link below and keep adding products.</div>` : ''}
  <header class="sc-head"><h1>Welcome, ${d.vendor.company_name}</h1><div class="sc-head-act"><button type="button" class="sc-btn" data-push-enable title="Alerts for new orders and messages, even when the app is closed">${icon('bell')}<span>Order alerts</span></button><button type="button" class="sc-btn" data-install>${icon('install')}<span>Install Seller app</span></button><a class="sc-btn sc-btn-primary" href="/seller/products/new">${icon('plus')}<span>Add product</span></a></div></header>
  ${storeLinkCard(d.vendor, d.origin)}
  <section class="kpis" aria-label="Key numbers">
    ${kp('Products', d.kpi.products, '/seller/products')}
    ${kp('Orders', d.kpi.orders, '/seller/orders', d.kpi.pendingOrders ? d.kpi.pendingOrders + ' to process' : '')}
    ${kp('Open RFQs', d.kpi.rfq, '/seller/rfq', 'matching you')}
    ${kp('Inquiries', d.kpi.inquiries, '/seller/inquiries')}
    ${kp('Store views (7d)', d.kpi.views7, '/seller/analytics')}
  </section>
  <div class="sc-cols">
    <section class="sc-card" aria-labelledby="cl-h">
      <h2 id="cl-h">Get your store ready <small>${done}/4</small></h2>
      <div class="sc-progress" role="progressbar" aria-valuenow="${done * 25}" aria-valuemin="0" aria-valuemax="100"><i style="width:${done * 25}%"></i></div>
      <ul class="checklist">${items.map(([ok, label, href]) => html`<li class="${ok ? 'is-done' : ''}"><span class="ck" aria-hidden="true">${ok ? icon('check') : ''}</span>${ok ? html`<span>${label}</span>` : html`<a href="${href}">${label}</a>`}</li>`)}</ul>
      ${done < 4 ? html`<a class="sc-btn" href="/seller/onboarding">Open setup wizard</a>` : ''}
    </section>
    <section class="sc-card">
      <h2>Recent orders</h2>
      ${d.recentOrders.length ? html`<table class="sc-table sc-mini"><tbody>${d.recentOrders.map((o) => html`<tr><td><a href="/seller/orders#o${o.id}">#${o.id}</a></td><td>${o.buyer}</td><td>${statusBadge(o.status)}</td><td class="r">${money(o.total)}</td></tr>`)}</tbody></table>` : html`<p class="sc-muted">No orders yet. Share your store link above to get your first one.</p>`}
      <h2 class="mt">Most viewed (30d)</h2>
      ${d.topProducts.length ? html`<ol class="sc-top">${d.topProducts.map((p) => html`<li><a href="/seller/products/${p.id}/edit">${p.title}</a><b>${p.views}</b></li>`)}</ol>` : html`<p class="sc-muted">Product views will show up here.</p>`}
    </section>
  </div>`;
}

export { mediaUrl };

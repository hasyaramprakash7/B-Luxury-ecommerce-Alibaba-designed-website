// A4: cart + checkout views.
import { html, raw, SafeHtml } from '../../lib/html';
import { usd } from '../../types';
import type { CartGroup, PricedItem } from '../../do/pricing';
import { icon } from '../ui';
import { csrfField, thumb, variantText, SHIPPING, shippingCost, COUNTRIES } from './shared';

function tierList(it: PricedItem): SafeHtml {
  if (it.tiers.length < 2) return raw('');
  return html`<ul class="b-tiers">${it.tiers.map((t, i) => {
    const next = it.tiers[i + 1];
    const active = it.qty >= t.min_qty && (!next || it.qty < next.min_qty);
    return html`<li class="${active ? 'on' : ''}" data-min="${t.min_qty}" data-price="${t.price}">${t.min_qty}${t.max_qty ? '-' + t.max_qty : '+'}: <b>${usd(t.price)}</b></li>`;
  })}</ul>`;
}

function itemRow(it: PricedItem, csrf: string): SafeHtml {
  const vt = variantText(it.variants);
  return html`<div class="b-line" data-line data-key="${it.key}">
    <a href="/p/${it.product_id}" class="b-line-img">${thumb(it.image_key, it.title)}</a>
    <div class="b-line-main">
      <a class="b-line-title" href="/p/${it.product_id}">${it.title}</a>
      ${vt ? html`<div class="muted small">${vt}</div>` : ''}
      <div class="muted small">Min. order: ${it.moq} ${it.unit}</div>
      ${tierList(it)}
      <div class="error-text js-issues" role="alert">${it.issues.join(' ')}</div>
    </div>
    <form method="post" action="/cart/update" class="b-qty-form">
      ${csrfField(csrf)}<input type="hidden" name="key" value="${it.key}">
      <div class="b-qty" data-moq="${it.moq}" data-max="${Math.max(it.stock, it.moq)}">
        <button name="delta" value="-1" class="b-qty-btn" aria-label="Decrease quantity" type="button">${icon('minus')}</button>
        <input class="b-qty-input" type="number" name="qty" value="${it.qty}" min="0" step="1" inputmode="numeric" aria-label="Quantity">
        <button name="delta" value="1" class="b-qty-btn" aria-label="Increase quantity" type="button">${icon('plus')}</button>
      </div>
      <button class="btn btn-sm btn-ghost b-qty-apply" type="submit">Update</button>
    </form>
    <div class="b-line-price"><div class="muted small">Unit price</div><b class="js-unit">${usd(it.unit_price)}</b></div>
    <div class="b-line-total"><div class="muted small">Total</div><b class="js-line">${usd(it.line_total)}</b></div>
    <form method="post" action="/cart/remove" class="b-line-rm">${csrfField(csrf)}<input type="hidden" name="key" value="${it.key}">
      <button class="btn btn-sm btn-ghost b-rm" aria-label="Remove ${it.title}">${icon('trash')}<span>Remove</span></button></form>
  </div>`;
}

export function cartPage(groups: CartGroup[], csrf: string): SafeHtml {
  if (!groups.length) {
    return html`<div class="container b-page"><h1>Shopping cart</h1>
      <div class="b-empty card">${icon('cart')}<h2>Your cart is empty</h2><p class="muted">Add products from verified suppliers, or ask for quotes on a custom order.</p><div class="row b-center"><a class="btn btn-primary" href="/">Browse products</a><a class="btn btn-outline" href="/rfq/new">Request a quotation</a></div></div></div>`;
  }
  return html`<div class="container b-page"><h1>Shopping cart</h1>
    <p class="muted">Orders are placed per supplier. Prices recalculate automatically with quantity tiers.</p>
    ${groups.map((g) => html`<section class="card b-group" data-vendor="${g.vendor.id}">
      <header class="b-group-head">
        <div><a href="/${g.vendor.slug}" class="b-supplier">${g.vendor.company_name}</a>
          ${g.vendor.verified ? html`<span class="badge badge-ok">Verified</span>` : ''}
          ${g.vendor.trade_assurance ? html`<span class="badge badge-brand">Trade Assurance</span>` : ''}</div>
        <form method="post" action="/cart/clear">${csrfField(csrf)}<input type="hidden" name="vendor_id" value="${g.vendor.id}"><button class="btn btn-sm btn-ghost">${icon('trash')}<span>Clear supplier</span></button></form>
      </header>
      ${g.items.map((it) => itemRow(it, csrf))}
      <footer class="b-group-foot">
        <div>Subtotal (<span class="js-units">${g.units}</span> units): <b class="b-sub js-sub">${usd(g.subtotal)}</b>
          <div class="muted small">Shipping calculated at checkout</div></div>
        <a class="btn btn-primary js-checkout ${g.ok ? '' : 'disabled'}" href="/checkout?vendor=${g.vendor.id}" ${g.ok ? '' : raw('aria-disabled="true"')}>Checkout with this supplier${icon('arrow')}</a>
      </footer>
    </section>`)}
  </div>`;
}

export interface AddressRow { id: number; full_name: string | null; phone: string | null; line1: string | null; line2: string | null; city: string | null; state: string | null; postal: string | null; country: string | null; is_default: number }

export const addressLine = (a: Partial<AddressRow>) =>
  [a.full_name, a.line1, a.line2, [a.city, a.state, a.postal].filter(Boolean).join(', '), a.country, a.phone].filter(Boolean).join(' - ');

export function addressFields(a: Partial<AddressRow> = {}, prefix = ''): SafeHtml {
  const n = (f: string) => prefix + f;
  return html`<div class="b-addr-grid">
    <label class="form-row"><span class="label">Full name *</span><input class="input" name="${n('full_name')}" value="${a.full_name ?? ''}" maxlength="100" autocomplete="name" data-req></label>
    <label class="form-row"><span class="label">Phone *</span><input class="input" name="${n('phone')}" value="${a.phone ?? ''}" maxlength="30" inputmode="tel" autocomplete="tel" data-req data-phone></label>
    <label class="form-row b-wide"><span class="label">Address line 1 *</span><input class="input" name="${n('line1')}" value="${a.line1 ?? ''}" maxlength="200" autocomplete="address-line1" data-req></label>
    <label class="form-row b-wide"><span class="label">Address line 2</span><input class="input" name="${n('line2')}" value="${a.line2 ?? ''}" maxlength="200" autocomplete="address-line2"></label>
    <label class="form-row"><span class="label">City *</span><input class="input" name="${n('city')}" value="${a.city ?? ''}" maxlength="100" autocomplete="address-level2" data-req></label>
    <label class="form-row"><span class="label">State / province</span><input class="input" name="${n('state')}" value="${a.state ?? ''}" maxlength="100" autocomplete="address-level1"></label>
    <label class="form-row"><span class="label">Postal code *</span><input class="input" name="${n('postal')}" value="${a.postal ?? ''}" maxlength="20" autocomplete="postal-code" data-req></label>
    <label class="form-row"><span class="label">Country *</span><select class="input" name="${n('country')}" data-req autocomplete="country-name">
      <option value="">Select...</option>${COUNTRIES.map((c) => html`<option ${a.country === c ? raw('selected') : ''}>${c}</option>`)}</select></label>
  </div>`;
}

export function checkoutPage(g: CartGroup, addresses: AddressRow[], csrf: string, shipTo: string, error?: string, selected?: { address?: string; method?: string },
  guest?: { guest: true; next: string }): SafeHtml {
  const method = selected?.method && SHIPPING[selected.method] ? selected.method : 'standard';
  const addrSel = guest ? 'new' : selected?.address ?? String(addresses.find((a) => a.is_default)?.id ?? addresses[0]?.id ?? 'new');
  return html`<div class="container b-page b-has-bar"><h1>Checkout</h1>
    ${error ? html`<div class="alert alert-err" role="alert">${error}</div>` : ''}
    ${guest ? html`<div class="alert b-guest-co" role="note">Checking out as a guest. No account needed.
      <a href="/login?next=${encodeURIComponent(guest.next)}">Sign in</a> to use your saved addresses.</div>` : ''}
    <form method="post" action="/checkout" class="b-checkout" data-checkout novalidate>
      ${csrfField(csrf)}<input type="hidden" name="vendor_id" value="${g.vendor.id}">
      <div class="b-checkout-main">
        <section class="card card-pad"><h2>1. ${guest ? 'Your details and shipping address' : 'Shipping address'}</h2>
          ${guest ? html`<input type="radio" name="address_id" value="new" checked hidden>
          <p class="muted small">Use your mobile number with country code (for example +91 98765 43210). Sign in later with WhatsApp on this number to keep these orders in your account.</p>` : html`
          ${addresses.map((a) => html`<label class="b-radio"><input type="radio" name="address_id" value="${a.id}" ${addrSel === String(a.id) ? raw('checked') : ''}>
            <span>${addressLine(a)}${a.is_default ? html` <span class="badge">Default</span>` : ''}</span></label>`)}
          <label class="b-radio"><input type="radio" name="address_id" value="new" ${addrSel === 'new' ? raw('checked') : ''}><span>Use a new address</span></label>`}
          <div class="b-newaddr" data-newaddr>${addressFields({ country: shipTo || undefined }, 'a_')}
            ${guest ? '' : html`<label class="checkbox"><input type="checkbox" name="a_save" value="1" checked> Save to my address book</label>`}</div>
        </section>
        <section class="card card-pad"><h2>2. Shipping method</h2>
          ${Object.entries(SHIPPING).map(([k, m]) => html`<label class="b-radio"><input type="radio" name="shipping_method" value="${k}" data-cost="${shippingCost(k, g.units)}" ${method === k ? raw('checked') : ''}>
            <span><b>${m.label}</b> - ${usd(shippingCost(k, g.units))}<br><span class="muted small">Estimated delivery: ${m.eta} (plus ${Math.max(...g.items.map((i) => i.lead_time_days))} days production)</span></span></label>`)}
        </section>
        <section class="card card-pad"><h2>3. Items from ${g.vendor.company_name}</h2>
          ${g.items.map((it) => html`<div class="b-sumline">${thumb(it.image_key, it.title)}<div class="grow"><a href="/p/${it.product_id}">${it.title}</a>
            <div class="muted small">${variantText(it.variants)}${variantText(it.variants) ? ' - ' : ''}${it.qty} x ${usd(it.unit_price)}</div></div><b>${usd(it.line_total)}</b></div>`)}
          <label class="form-row"><span class="label">Note to supplier (optional)</span><textarea class="input" name="note" rows="2" maxlength="1000"></textarea></label>
        </section>
      </div>
      <aside class="card card-pad b-summary">
        <h2>Order summary</h2>
        <dl class="b-dl"><dt>Items subtotal</dt><dd>${usd(g.subtotal)}</dd>
          <dt>Shipping</dt><dd data-ship>${usd(shippingCost(method, g.units))}</dd>
          <dt class="b-total">Total</dt><dd class="b-total" data-total data-sub="${g.subtotal}">${usd(g.subtotal + shippingCost(method, g.units))}</dd></dl>
        <div class="b-escrow">${icon('shield')}<div><b>Trade Assurance escrow</b><p class="small">Your payment is held in escrow and only released to the supplier after you confirm receipt of your order. If the order is not shipped or does not match, you can request a refund.</p></div></div>
        <p class="small muted">Demo marketplace: payment is simulated. No card details are collected.</p>
        <button class="btn btn-primary btn-lg btn-block b-pay-main" type="submit" ${g.ok ? '' : raw('disabled')}>${icon('lock')}<span>Pay securely</span></button>
        <a class="small" href="/cart">Back to cart</a>
      </aside>
      <div class="b-bar" role="region" aria-label="Order total"><div><small class="muted">Total</small><b data-total-mirror>${usd(g.subtotal + shippingCost(method, g.units))}</b></div>
        <button class="btn btn-primary btn-lg" type="submit" ${g.ok ? '' : raw('disabled')}>${icon('lock')}<span>Pay securely</span></button></div>
    </form></div>`;
}

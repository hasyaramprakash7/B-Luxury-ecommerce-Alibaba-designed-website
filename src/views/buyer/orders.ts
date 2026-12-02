// A4: order list + detail views.
import { html, raw, SafeHtml } from '../../lib/html';
import { usd } from '../../types';
import { icon } from '../ui';
import { csrfField, thumb, variantText, statusBadge, STATUS_LABEL, when, SHIPPING, flash } from './shared';
import { addressLine } from './cart';

export const ORDER_TABS: [string, string, string[] | null][] = [
  ['all', 'All', null], ['active', 'In progress', ['paid', 'processing']], ['shipped', 'Shipped', ['shipped', 'delivered']],
  ['completed', 'Completed', ['completed']], ['closed', 'Cancelled / refunded', ['cancelled', 'refunded']],
];

export function ordersPage(rows: any[], tab: string, counts: Record<string, number>, msg?: string): SafeHtml {
  return html`<div class="container b-page"><h1>My orders</h1>${flash(msg)}
    <nav class="tabs b-tabs" aria-label="Order status">${ORDER_TABS.map(([k, label]) =>
      html`<a class="tab ${tab === k ? 'active' : ''}" href="/orders?tab=${k}" ${tab === k ? raw('aria-current="page"') : ''}>${label} <span class="muted">(${counts[k] ?? 0})</span></a>`)}</nav>
    ${rows.length ? rows.map((o) => html`<article class="card b-order">
      <header class="b-order-head"><div><b>Order #${o.id}</b> <span class="muted small">${when(o.created_at)}</span><br>
        <a href="/${o.vendor_slug}">${o.company_name}</a></div><div>${statusBadge(o.status)}</div></header>
      <div class="b-order-items">${(o.items as any[]).slice(0, 4).map((i) => thumb(i.image_key, i.title))}${o.items.length > 4 ? html`<span class="muted">+${o.items.length - 4}</span>` : ''}
        <span class="muted small">${o.items.map((i: any) => i.title).join(', ').slice(0, 120)}</span></div>
      <footer class="between"><b>${usd(o.total)}</b><a class="btn btn-outline btn-sm" href="/orders/${o.id}">View details</a></footer>
    </article>`) : html`<div class="b-empty card">${icon('orders')}<h2>No orders here yet</h2><p class="muted">When you place an order it shows up here with live tracking.</p><a class="btn btn-primary" href="/">Start shopping</a></div>`}
  </div>`;
}

const FLOW = ['paid', 'processing', 'shipped', 'delivered', 'completed'];

export function orderPage(o: any, items: any[], events: any[], reviewed: Set<number>, csrf: string, msg?: string, err?: string): SafeHtml {
  let addr: any = {};
  try { addr = JSON.parse(o.shipping_address ?? '{}'); } catch { /* ignore */ }
  const reachedIdx = FLOW.indexOf(o.status);
  const canConfirm = o.payment_status === 'escrow' && (o.status === 'shipped' || o.status === 'delivered');
  const alreadyRequested = events.some((e) => e.status === 'refund_requested');
  const canRefund = o.payment_status === 'escrow' && ['paid', 'processing', 'shipped', 'delivered'].includes(o.status) && !alreadyRequested;
  return html`<div class="container b-page">
    <p class="small"><a class="b-back" href="/orders">${icon('chev')}<span>All orders</span></a></p>
    <h1>Order #${o.id} ${statusBadge(o.status)}</h1>${flash(msg)}${flash(err, 'err')}
    <p>Supplier: <a href="/${o.vendor_slug}">${o.company_name}</a> - <a href="/messages/start?vendor=${o.vendor_id}">Message supplier</a></p>
    ${['cancelled', 'refunded'].includes(o.status) ? '' : html`<ol class="b-steps" aria-label="Order progress">${FLOW.map((s, i) =>
      html`<li class="${i <= reachedIdx ? 'done' : ''}">${STATUS_LABEL[s]}</li>`)}</ol>`}
    <div class="b-order-grid">
      <div>
        <section class="card card-pad"><h2>Items</h2>
          ${items.map((i) => html`<div class="b-sumline">${thumb(i.image_key, i.title)}<div class="grow"><a href="/p/${i.product_id}">${i.title}</a>
            <div class="muted small">${variantText(i.variant)}${variantText(i.variant) ? ' - ' : ''}${i.qty} x ${usd(i.unit_price)}</div>
            ${o.status === 'completed' ? (reviewed.has(i.product_id) ? html`<span class="badge badge-ok">Reviewed</span>` : html`
              <details class="b-review"><summary class="btn btn-sm btn-outline">Leave a review</summary>
              <form method="post" action="/reviews" class="b-review-form">${csrfField(csrf)}<input type="hidden" name="order_id" value="${o.id}"><input type="hidden" name="product_id" value="${i.product_id}">
                <label class="form-row"><span class="label">Rating</span><select class="input" name="rating" required><option value="5">5 - Excellent</option><option value="4">4 - Good</option><option value="3">3 - Average</option><option value="2">2 - Poor</option><option value="1">1 - Terrible</option></select></label>
                <label class="form-row"><span class="label">Your review</span><textarea class="input" name="body" rows="3" maxlength="2000"></textarea></label>
                <button class="btn btn-primary btn-sm">Submit review</button></form></details>`) : ''}</div>
            <b>${usd(i.qty * i.unit_price)}</b></div>`)}
        </section>
        <section class="card card-pad"><h2>Timeline</h2>
          <ol class="b-timeline">${events.map((e) => html`<li><b>${STATUS_LABEL[e.status] ?? e.status}</b> <span class="muted small">${when(e.created_at)}</span>${e.note ? html`<div class="small">${e.note}</div>` : ''}</li>`)}</ol>
        </section>
      </div>
      <aside>
        <section class="card card-pad"><h2>Payment</h2>
          <dl class="b-dl"><dt>Subtotal</dt><dd>${usd(o.subtotal)}</dd><dt>Shipping</dt><dd>${usd(o.shipping)}</dd><dt class="b-total">Total</dt><dd class="b-total">${usd(o.total)}</dd></dl>
          <p class="small">Payment status: <b>${o.payment_status === 'escrow' ? 'Held in Trade Assurance escrow' : o.payment_status === 'released' ? 'Released to supplier' : o.payment_status === 'refunded' ? 'Refunded' : 'Unpaid'}</b></p>
          ${canConfirm ? html`<form method="post" action="/orders/${o.id}/confirm" data-confirm="Confirm you received the goods? This releases the escrow payment to the supplier.">${csrfField(csrf)}<button class="btn btn-primary btn-block">${icon('badge-check')}<span>Confirm receipt &amp; release payment</span></button></form>` : ''}
          ${canRefund ? html`<details class="b-refund"><summary class="btn btn-outline btn-block">Request refund</summary>
            <form method="post" action="/orders/${o.id}/refund">${csrfField(csrf)}
              <label class="form-row"><span class="label">Reason</span><textarea class="input" name="reason" rows="3" maxlength="1000" required></textarea></label>
              <button class="btn btn-danger btn-sm">Submit refund request</button></form></details>` : ''}
          ${alreadyRequested && o.payment_status === 'escrow' ? html`<p class="small muted">Refund requested. The supplier will respond shortly.</p>` : ''}
        </section>
        <section class="card card-pad"><h2>Shipping</h2>
          <p class="small">${SHIPPING[o.shipping_method]?.label ?? o.shipping_method ?? '-'}</p>
          <p class="small">${addressLine(addr)}</p>
          <p class="small">Tracking: <b>${o.tracking_no || 'Not yet available'}</b></p>
          ${o.note ? html`<p class="small muted">Your note: ${o.note}</p>` : ''}
        </section>
      </aside>
    </div></div>`;
}

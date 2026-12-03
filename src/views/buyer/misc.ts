// A4: wishlist, messages, RFQ and account views.
import { html, raw, SafeHtml } from '../../lib/html';
import { usd } from '../../types';
import { icon } from '../ui';
import { csrfField, thumb, when, flash, COUNTRIES } from './shared';
import { addressFields, addressLine, type AddressRow } from './cart';

export function wishlistPage(rows: any[], csrf: string, msg?: string): SafeHtml {
  return html`<div class="container b-page"><h1>My wishlist</h1>${flash(msg)}
    ${rows.length ? html`<div class="b-wish-grid">${rows.map((p) => html`<article class="card b-wish">
      <a href="/p/${p.id}">${thumb(p.image_key, p.title)}</a>
      <a class="b-line-title" href="/p/${p.id}">${p.title}</a>
      <div><b>${usd(p.base_price)}</b> <span class="muted small">Min. ${p.moq} ${p.unit}</span></div>
      <div class="muted small"><a href="/${p.vendor_slug}">${p.company_name}</a></div>
      <div class="row">
        <form method="post" action="/cart/add">${csrfField(csrf)}<input type="hidden" name="product_id" value="${p.id}"><input type="hidden" name="qty" value="${p.moq}"><input type="hidden" name="variants" value="{}"><button class="btn btn-primary btn-sm">Add to cart</button></form>
        <form method="post" action="/wishlist/toggle">${csrfField(csrf)}<input type="hidden" name="product_id" value="${p.id}"><input type="hidden" name="redirect" value="/wishlist"><button class="btn btn-ghost btn-sm">Remove</button></form>
      </div></article>`)}</div>` : html`<div class="b-empty card">${icon('heart')}<h2>Your wishlist is empty</h2><p class="muted">Tap the heart on any product to save it for later.</p><a class="btn btn-primary" href="/">Browse products</a></div>`}</div>`;
}

export function inboxPage(rows: any[], msg?: string): SafeHtml {
  return html`<div class="container b-page"><h1>Messages</h1>${flash(msg)}
    ${rows.length ? html`<ul class="b-inbox card">${rows.map((r) => html`<li><a href="/messages/${r.id}" class="b-inbox-row">
      ${thumb(r.image_key, '')}<div class="grow"><b>${r.other_name}</b>${r.subject ? html` <span class="muted">- ${r.subject}</span>` : ''}
      <div class="muted small b-clip">${r.last_body ?? 'No messages yet'}</div></div><span class="muted small">${when(r.last_message_at)}</span></a></li>`)}</ul>`
      : html`<div class="b-empty card">${icon('msg')}<h2>No conversations yet</h2><p class="muted">Use "Chat now" on any product or supplier page to start one.</p><a class="btn btn-primary" href="/suppliers">Find suppliers</a></div>`}</div>`;
}

export function chatPage(conv: any, msgs: any[], me: { id: number; name: string }, csrf: string, otherName: string, msg?: string, err?: string): SafeHtml {
  return html`<div class="container b-page b-chat-page"><p class="small"><a class="b-back" href="/messages">${icon('chev')}<span>All messages</span></a></p>
    <h1>${otherName}${conv.subject ? html` <span class="muted b-sub-h">${conv.subject}</span>` : ''}</h1>${flash(msg)}${flash(err, 'err')}
    ${conv.product_id ? html`<p class="small">About: <a href="/p/${conv.product_id}">${conv.product_title}</a></p>` : ''}
    <div class="card b-chat" data-chat data-conv="${conv.id}" data-me="${me.id}">
      <div class="b-chat-status small muted" data-status>Connecting...</div>
      <ol class="b-chat-log" data-log aria-live="polite">${msgs.map((m) => html`<li class="b-msg ${m.sender_id === me.id ? 'mine' : ''}" data-id="${m.id}">
        <div class="b-msg-meta">${m.name} - ${when(m.created_at)}</div><div class="b-msg-body">${m.body}</div></li>`)}</ol>
      <div class="b-typing small muted" data-typing hidden></div>
      <form method="post" action="/messages/${conv.id}/send" class="b-chat-form" data-form>
        ${csrfField(csrf)}
        <textarea class="input" name="body" rows="1" maxlength="2000" placeholder="Type your message..." aria-label="Message" required data-input></textarea>
        <button class="btn btn-primary b-send" data-send aria-label="Send message"><span>Send</span>${icon('arrow')}</button>
      </form>
    </div></div>`;
}

export function rfqListPage(open: any[], mine: any[], loggedIn: boolean, msg?: string): SafeHtml {
  const row = (r: any) => html`<li class="card card-pad b-rfq-row"><div class="grow"><a class="b-line-title" href="/rfq/${r.id}">${r.title}</a>
    <div class="muted small">Qty ${r.quantity} ${r.unit}${r.target_price ? ' - target ' + usd(r.target_price) + '/' + r.unit : ''}${r.ship_to_country ? ' - ship to ' + r.ship_to_country : ''} - ${when(r.created_at)}</div></div>
    <span class="badge ${r.status === 'open' ? 'badge-ok' : ''}">${r.status}</span>${r.quote_count != null ? html`<span class="badge badge-brand">${r.quote_count} quote${r.quote_count === 1 ? '' : 's'}</span>` : ''}</li>`;
  return html`<div class="container b-page"><div class="between"><h1>Request for Quotation</h1><a class="btn btn-primary" href="/rfq/new">${icon('plus')}<span>Post a request</span></a></div>${flash(msg)}
    <p class="muted">Tell suppliers what you need and receive competing quotes.</p>
    ${loggedIn ? html`<h2>My requests</h2>${mine.length ? html`<ul class="b-list">${mine.map(row)}</ul>` : html`<div class="b-empty b-empty-sm card">${icon('rfq')}<p class="muted">You have not posted any requests yet.</p><a class="btn btn-outline btn-sm" href="/rfq/new">Post your first request</a></div>`}` : ''}
    <h2>Open requests from buyers</h2>${open.length ? html`<ul class="b-list">${open.map(row)}</ul>` : html`<div class="b-empty b-empty-sm card">${icon('rfq')}<p class="muted">No open requests right now.</p></div>`}</div>`;
}

export function rfqNewPage(cats: any[], csrf: string, v: Record<string, string> = {}, err?: string, shipTo = ''): SafeHtml {
  return html`<div class="container container-narrow b-page"><h1>Post a request for quotation</h1>${flash(err, 'err')}
    <form method="post" action="/rfq/new" class="card card-pad stack b-form" data-validate>${csrfField(csrf)}
      <label class="form-row"><span class="label">What are you looking for? *</span><input class="input" name="title" value="${v.title ?? ''}" maxlength="150" required></label>
      <label class="form-row"><span class="label">Details / specifications</span><textarea class="input" name="description" rows="5" maxlength="4000">${v.description ?? ''}</textarea></label>
      <label class="form-row"><span class="label">Category</span><select class="input" name="category_id"><option value="">Any</option>${cats.map((c) => html`<option value="${c.id}" ${v.category_id === String(c.id) ? raw('selected') : ''}>${c.name}</option>`)}</select></label>
      <div class="row"><label class="form-row grow"><span class="label">Quantity *</span><input class="input" type="number" name="quantity" min="1" max="100000000" step="1" value="${v.quantity ?? ''}" required></label>
      <label class="form-row grow"><span class="label">Unit</span><input class="input" name="unit" value="${v.unit ?? 'piece'}" maxlength="30"></label></div>
      <label class="form-row"><span class="label">Target price per unit (USD)</span><input class="input" name="target_price" inputmode="decimal" pattern="[0-9]+(\\.[0-9]{1,2})?" value="${v.target_price ?? ''}" placeholder="optional"></label>
      <label class="form-row"><span class="label">Ship to</span><select class="input" name="ship_to_country"><option value="">Select...</option>${COUNTRIES.map((c) => html`<option ${(v.ship_to_country ?? shipTo) === c ? raw('selected') : ''}>${c}</option>`)}</select></label>
      <div class="form-actions b-actions"><button class="btn btn-primary">Submit request</button> <a class="btn btn-ghost" href="/rfq">Cancel</a></div>
    </form></div>`;
}

export function rfqDetailPage(r: any, quotes: any[], isOwner: boolean, csrf: string, msg?: string, err?: string): SafeHtml {
  return html`<div class="container b-page"><p class="small"><a class="b-back" href="/rfq">${icon('chev')}<span>All requests</span></a></p>
    <h1>${r.title} <span class="badge ${r.status === 'open' ? 'badge-ok' : ''}">${r.status}</span></h1>${flash(msg)}${flash(err, 'err')}
    <section class="card card-pad"><dl class="b-dl">
      <dt>Quantity</dt><dd>${r.quantity} ${r.unit}</dd>
      ${r.target_price ? html`<dt>Target price</dt><dd>${usd(r.target_price)} / ${r.unit}</dd>` : ''}
      ${r.category_name ? html`<dt>Category</dt><dd>${r.category_name}</dd>` : ''}
      ${r.ship_to_country ? html`<dt>Ship to</dt><dd>${r.ship_to_country}</dd>` : ''}
      <dt>Posted</dt><dd>${when(r.created_at)}</dd></dl>
      ${r.description ? html`<p class="b-pre">${r.description}</p>` : ''}</section>
    ${isOwner ? html`<h2>Quotes received (${quotes.length})</h2>${quotes.length ? quotes.map((q) => html`<article class="card card-pad b-quote">
      <div class="between"><div><a href="/${q.vendor_slug}"><b>${q.company_name}</b></a> ${q.verified ? html`<span class="badge badge-ok">Verified</span>` : ''}</div>
        <span class="badge ${q.status === 'accepted' ? 'badge-ok' : q.status === 'rejected' ? 'badge-danger' : 'badge-warn'}">${q.status}</span></div>
      <p><b>${usd(q.unit_price)}</b> per ${r.unit}${q.moq ? ' - MOQ ' + q.moq : ''}${q.lead_time_days ? ' - lead time ' + q.lead_time_days + ' days' : ''}</p>
      ${q.message ? html`<p class="b-pre small">${q.message}</p>` : ''}
      <div class="row">
        <a class="btn btn-outline btn-sm" href="/messages/start?vendor=${q.vendor_id}">Message supplier</a>
        ${q.status === 'sent' && r.status === 'open' ? html`
          <form method="post" action="/rfq/${r.id}/quotes/${q.id}/accept">${csrfField(csrf)}<button class="btn btn-primary btn-sm">Accept quote</button></form>
          <form method="post" action="/rfq/${r.id}/quotes/${q.id}/reject">${csrfField(csrf)}<button class="btn btn-ghost btn-sm">Reject</button></form>` : ''}
      </div></article>`) : html`<div class="b-empty b-empty-sm card">${icon('clock')}<p class="muted">No quotes yet. Suppliers will respond soon.</p></div>`}`
    : html`<p class="muted">${quotes.length} supplier${quotes.length === 1 ? ' has' : 's have'} quoted so far. Suppliers can respond from their seller center.</p>`}</div>`;
}

const PROVIDER_NAME: Record<string, string> = { whatsapp: 'WhatsApp', google: 'Google', linkedin: 'LinkedIn' };

export function accountPage(u: any, addrs: AddressRow[], notes: any[], csrf: string, msg?: string, err?: string, editing?: AddressRow | null,
  sec?: { passkeys: any[]; ids: any[]; host: string; on: { whatsapp: boolean; google: boolean; linkedin: boolean }; bio: string }): SafeHtml {
  const noPw = u.no_password === 1;
  const has = (p: string) => !!sec?.ids.some((i) => i.provider === p);
  // only a passkey opens this account: losing the phone would lose the account, so ask for a backup
  const needsBackup = !!sec && noPw && !u.verified_phone && sec.ids.length === 0;
  return html`<div class="container b-page"><h1>My account</h1>${flash(msg)}${flash(err, 'err')}
    ${needsBackup ? html`<div class="alert b-backup" role="note"><div class="b-backup-in">
      <b>Add a backup way to sign in</b>
      <p>Right now only ${sec!.passkeys[0]?.name || 'your fingerprint / Face ID'} on this phone opens your account. If you lose or change your phone, you could lose the account.
      Add your WhatsApp or Google, or set a password (your username is <b>@${u.username}</b>).</p>
      <a class="btn btn-gold btn-sm" href="#signin-security">Add a backup now</a></div></div>` : ''}
    <div class="b-account-grid">
      <section class="card card-pad"><h2>Profile</h2>
        <form method="post" action="/account/profile" class="stack">${csrfField(csrf)}
          <p class="small muted">${u.email} - @${u.username}</p>
          <label class="form-row"><span class="label">Full name</span><input class="input" name="full_name" value="${u.full_name ?? ''}" maxlength="100"></label>
          <label class="form-row"><span class="label">Phone</span><input class="input" name="phone" value="${u.phone ?? ''}" maxlength="30" inputmode="tel"></label>
          <label class="form-row"><span class="label">Country</span><select class="input" name="country"><option value="">Select...</option>${COUNTRIES.map((c) => html`<option ${u.country === c ? raw('selected') : ''}>${c}</option>`)}</select></label>
          <button class="btn btn-primary">Save profile</button></form>
      </section>
      <section class="card card-pad"><h2>${noPw ? 'Set a password (optional)' : 'Change password'}</h2>
        <form method="post" action="/account/password" class="stack">${csrfField(csrf)}
          ${noPw ? html`<p class="small muted">You sign in with WhatsApp, Google, LinkedIn or a passkey. A password is only needed if you also want to sign in with your username.</p>`
          : html`<label class="form-row"><span class="label">Current password</span><input class="input" type="password" name="current" autocomplete="current-password" required></label>`}
          <label class="form-row"><span class="label">New password (min 8 characters)</span><input class="input" type="password" name="next" minlength="8" autocomplete="new-password" required></label>
          <label class="form-row"><span class="label">Confirm new password</span><input class="input" type="password" name="confirm" minlength="8" autocomplete="new-password" required></label>
          <button class="btn btn-primary">Update password</button></form>
      </section>
    </div>
    ${sec ? html`<section class="card card-pad b-security" id="signin-security"><h2>Sign-in and security</h2>
      <p class="small muted">Ways you can sign in to this account.</p>
      <ul class="b-list">
        ${u.verified_phone ? html`<li><b>WhatsApp</b> <span class="muted">${u.verified_phone}</span> <span class="badge badge-ok">Verified</span></li>` : ''}
        ${sec.ids.filter((i) => i.provider !== 'whatsapp').map((i) => html`<li><b>${PROVIDER_NAME[i.provider] ?? i.provider}</b> <span class="muted">${i.email ?? ''}</span></li>`)}
        ${noPw ? '' : html`<li><b>Password</b> <span class="muted">@${u.username}</span></li>`}
        ${sec.passkeys.map((p) => html`<li class="b-addr-row"><div class="grow"><b>${p.name ?? 'Passkey'}</b> <span class="muted small">(${p.rp_id === sec.host ? 'this address' : p.rp_id}; added ${String(p.created_at).slice(0, 10)}${p.last_used_at ? ', last used ' + String(p.last_used_at).slice(0, 10) : ''})</span></div>
          <form method="post" action="/auth/passkey/${p.credential_id}/delete">${csrfField(csrf)}<button class="btn btn-sm btn-outline" type="submit">Remove</button></form></li>`)}
      </ul>
      <div class="auth-methods b-link-methods" data-auth data-mode="link">
        ${u.verified_phone ? '' : sec.on.whatsapp ? html`<button type="button" class="btn auth-m auth-wa" data-wa-start>Add WhatsApp</button>
        <div class="auth-wa-box" data-wa-box hidden aria-live="polite">
          <p class="small">Send this code from the WhatsApp you want to add. It is already typed in for you:</p>
          <p class="auth-wa-code" data-wa-code></p>
          <a class="btn btn-block auth-m auth-wa" data-wa-open href="#" target="_blank" rel="noopener">Open WhatsApp and send</a>
          <p class="small muted" data-wa-status>Waiting for your message...</p>
          <button type="button" class="btn btn-sm" data-wa-cancel>Cancel</button>
        </div>` : html`<button type="button" class="btn auth-m auth-wa" data-auth-soon="WhatsApp">Add WhatsApp</button>`}
        ${has('google') ? '' : sec.on.google ? html`<a class="btn auth-m auth-google" href="/auth/google?link=1&amp;csrf=${encodeURIComponent(csrf)}">Add Google</a>`
          : html`<button type="button" class="btn auth-m auth-google" data-auth-soon="Google">Add Google</button>`}
        ${has('linkedin') || !sec.on.linkedin ? '' : html`<a class="btn auth-m auth-linkedin" href="/auth/linkedin?link=1&amp;csrf=${encodeURIComponent(csrf)}">Add LinkedIn</a>`}
        <button class="btn btn-gold" type="button" data-passkey-add>Turn on ${sec.bio} on this device</button>
        <p class="small muted auth-err" data-auth-err role="alert" hidden></p>
      </div>
    </section>` : ''}
    <section class="card card-pad"><h2>Addresses</h2>
      ${addrs.length ? html`<ul class="b-list">${addrs.map((a) => html`<li class="b-addr-row"><div class="grow">${addressLine(a)} ${a.is_default ? html`<span class="badge badge-ok">Default</span>` : ''}</div>
        <a class="btn btn-sm btn-outline" href="/account?edit=${a.id}#address-form">Edit</a>
        ${a.is_default ? '' : html`<form method="post" action="/account/address/${a.id}/default">${csrfField(csrf)}<button class="btn btn-sm btn-ghost">Make default</button></form>`}
        <form method="post" action="/account/address/${a.id}/delete" data-confirm="Delete this address?">${csrfField(csrf)}<button class="btn btn-sm btn-ghost">Delete</button></form></li>`)}</ul>` : html`<p class="muted">No saved addresses yet. Add one below to check out faster.</p>`}
      <h3 id="address-form">${editing ? 'Edit address' : 'Add a new address'}</h3>
      <form method="post" action="/account/address" data-validate novalidate>${csrfField(csrf)}${editing ? html`<input type="hidden" name="id" value="${editing.id}">` : ''}
        ${addressFields(editing ?? {})}
        <label class="checkbox"><input type="checkbox" name="is_default" value="1" ${editing?.is_default ? raw('checked') : ''}> Make default</label>
        <div class="form-actions"><button class="btn btn-primary">${editing ? 'Save address' : 'Add address'}</button>${editing ? html` <a class="btn btn-ghost" href="/account">Cancel</a>` : ''}</div></form>
    </section>
    <section class="card card-pad"><div class="between"><h2>Notifications</h2>
      <span class="row"><button type="button" class="btn btn-sm btn-outline" data-push-enable>Turn on alerts</button><form method="post" action="/account/notifications/read">${csrfField(csrf)}<button class="btn btn-sm btn-ghost">Mark all read</button></form></span></div>
      <p class="muted small">Alerts on this phone or computer for new messages and orders, even when the app is closed.</p>
      ${notes.length ? html`<ul class="b-list">${notes.map((n) => html`<li class="b-note ${n.read ? '' : 'unread'}">${n.link ? html`<a href="${n.link}">${n.body}</a>` : n.body} <span class="muted small">${when(n.created_at)}</span></li>`)}</ul>` : html`<p class="muted">No notifications.</p>`}
    </section></div>`;
}

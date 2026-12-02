// B3: approval banner shown in seller views (B4 calls approvalBanner(vendor)).
import { html, raw, SafeHtml } from '../../lib/html';

export interface ApprovalVendor { approval_status?: string | null; approval_note?: string | null }

const STYLE = raw(`<style>.apv{display:flex;gap:12px;align-items:flex-start;padding:12px 16px;border-radius:12px;margin:0 0 16px;border:1px solid #b78d44;background:#fbf5e8;color:#0b1f1a}
.apv strong{color:#976f2e}.apv.rej{border-color:#b3261e;background:#fdecea}.apv.rej strong{color:#b3261e}.apv p{margin:2px 0 0}.apv a{color:#0a5c4c;font-weight:600}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .apv{background:#2a2412;color:#eaf3ef}:root:not([data-theme=light]) .apv.rej{background:#3a1713}}
:root[data-theme=dark] .apv{background:#2a2412;color:#eaf3ef}:root[data-theme=dark] .apv.rej{background:#3a1713}</style>`);

/** pending: under-review notice; rejected: shows the admin's note + edit/resubmit; approved (or unknown): empty. */
export function approvalBanner(vendor: ApprovalVendor | null | undefined, opts: { resubmitCsrf?: string } = {}): SafeHtml {
  const st = vendor?.approval_status;
  if (st === 'pending') {
    return html`${STYLE}<div class="apv" role="status"><div><strong>Awaiting approval</strong>
      <p>Your business is under review. You can keep editing your profile and products; your public store goes live as soon as the main admin approves it.</p></div></div>`;
  }
  if (st === 'rejected') {
    return html`${STYLE}<div class="apv rej" role="alert"><div><strong>Your business was not approved</strong>
      <p>${vendor?.approval_note || 'No reason was given.'}</p>
      <p>Edit your store details, then <a href="/seller/store">resubmit for review</a>.</p>
      ${opts.resubmitCsrf ? html`<form method="post" action="/seller/resubmit" style="margin-top:8px"><input type="hidden" name="_csrf" value="${opts.resubmitCsrf}"><button class="btn btn-primary btn-sm" type="submit">Resubmit for review</button></form>` : ''}</div></div>`;
  }
  return html``;
}

import { layout } from '../layout';
import type { SessionUser } from '../../types';

/** Public page for a store that is pending/rejected (served with HTTP 404 + noindex). */
export function pendingStorePage(user: SessionUser | null, csrf: string, company: string): string {
  const body = html`<div class="container-narrow" style="text-align:center;padding:72px 16px">
    <p style="color:#976f2e;letter-spacing:.14em;text-transform:uppercase;font-size:.8rem;margin:0 0 8px">B Luxury</p>
    <h1 style="font-family:Georgia,'Times New Roman',serif;margin:0 0 12px">This store is awaiting approval</h1>
    <p style="max-width:46ch;margin:0 auto 20px;color:#5b6f68"><strong>${company}</strong> is being reviewed by our team and will appear here once it is approved. Please check back soon.</p>
    <p><a class="btn btn-primary" href="/suppliers">Browse other suppliers</a></p></div>`;
  return layout({ title: 'Store awaiting approval', user, csrf, chrome: 'market', body, head: raw('<meta name="robots" content="noindex,nofollow">') });
}

/** Gold preview banner injected into the storefront for the owner and admins. */
export const previewBannerHtml = (status: string) =>
  `<div role="status" style="background:linear-gradient(135deg,#f1c56c,#b78d44 55%,#976f2e);color:#1a1405;text-align:center;padding:10px 16px;font-weight:600;font-size:.92rem">Preview &mdash; not public until approved${status === 'rejected' ? ' (this business was rejected)' : ''}</div>`;

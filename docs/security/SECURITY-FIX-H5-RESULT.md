# SECURITY FIX H5 (GLE-120): mock payments no longer mark orders or bookings paid

## Not verified
No build, typecheck, test, or browser run was done in this session, as instructed. Every change was written from reading the code. Before deploying, run a build and walk through the checks at the end of this file.

## Mock paths closed

| Path | Before | After |
|---|---|---|
| `POST /api/gallery/[slug]/checkout` with `confirm=true` | Any non-offline method created a `PAID` order, issued download links, sent the lab order, and created a `PAID` payout | Any order with a balance is `AWAITING_PAYMENT`, with no download links, lab order held, payout `AWAITING_PAYMENT`. The client's `paymentMethod` is ignored |
| `POST /api/book/[slug]/pay` | A booking ID alone set `PAID` / `RETAINER_PAID` and recorded a payment | Writes nothing. Returns 409 with "Online payment is not enabled yet" |
| `POST /api/book/manage/[token]` with `action: "pay"` (**not in the audit**) | The client token alone set `PAID` / `RETAINER_PAID` and recorded a payment | Writes nothing. Returns 409 with the same message |

## Statuses used
No schema or enum changes.
- Orders: existing `AWAITING_PAYMENT`, stored with `paymentMethod: "offline"`.
- Store payouts: existing `AWAITING_PAYMENT`.
- Bookings: existing `UNPAID`. The booking's own status is unchanged.

## Files changed
- `src/app/api/gallery/[slug]/checkout/route.ts`: closed the path, stopped offering card, corrected the email and inbox wording so nothing says "charged".
- `src/app/api/book/[slug]/pay/route.ts`: closed the path.
- `src/app/api/book/manage/[token]/route.ts`: closed the `pay` action.
- `src/app/g/[slug]/store-client.tsx`: removed the fake card field and "Pay" button, added the notice.
- `src/lib/gallery-i18n-store.ts`: added `onlinePayOff` in all 8 languages. The translations have not been reviewed by a native speaker.
- `src/app/book/[slug]/[typeId]/booking-flow.tsx`: payment step now shows the notice and a Continue button, and the summary shows the retainer as due.
- `src/app/book/manage/[token]/manage-client.tsx`: replaced the pay form with the notice.
- `src/app/(dashboard)/store/settings/store-settings-client.tsx` and `src/app/(dashboard)/studio/sessions/[id]/session-editor.tsx`: replaced help text that said payments are recorded as received.

## Paths that can still write PAID, kept on purpose
- **Zero-balance store orders.** When the server-computed total is 0 (validated coupon or gift card), the order is still `PAID` with downloads. No money is owed, but this is not a processor event. If you want a strict reading of the rule, this is the one line to change.
- **Photographer-recorded payments.** `POST /api/store/orders/[id]/mark-paid` and `PATCH /api/studio/bookings/[id]` are authenticated dashboard actions and are now the only way to settle a parked payment.
- **Verified processor paths, untouched.** The signature-checked Stripe webhook and the PayPal capture return. Both settle invoices only. Neither gallery orders nor bookings had a real Stripe path to preserve.

## Found and left (out of scope, needs a decision)
1. **HIGH: `POST /api/pay/[token]` is the same mock pattern for invoices.** Anyone with the invoice link can mark an invoice or instalment `PAID` with no charge. The ticket scope was orders and bookings, so it was not changed. It should get its own ticket.
2. **HIGH: `POST /api/pay-link/[token]` records fake payments.** A public POST adds a "Payment received" ledger entry and notification for any amount on an open-amount link. No money moves.
3. **MEDIUM: `POST /api/store/orders/[id]/resend-downloads` ignores payment status.** A logged-in studio user can issue working download links on an `AWAITING_PAYMENT` order. It also has no `permissionError` check.
4. **MEDIUM: `PATCH /api/studio/bookings/[id]` has no role check.** Any team login can set a booking to `PAID`. This overlaps H6.
5. **MEDIUM: Unpaid orders consume coupons and gift card balance at creation.** This already applied to offline orders, but now applies to every order with a balance. Anyone holding a gift card code can tie up its balance with an order that is never paid, and nothing restores it on cancel.
6. **Existing data is not touched.** Orders and bookings already marked `PAID` by the mock path stay `PAID`, and their download links keep working until they expire. They need a review if any are real.
7. **Stale wording remains** in dashboard copy that says "mocked per the owner's payments exclusion" (store page, order detail, reports, onboarding) and on the invoice pay page. The `chargedMock`, `cardMock`, `payCard`, `payAmount`, and `noPayMethod` language keys are now unused by the checkout.

## Behavior changes to know about
- A store with only "card" switched on still takes orders. They arrive as `AWAITING_PAYMENT`, and the buyer is told the photographer will contact them.
- Public bookings are still confirmed without payment, as they were at creation. The retainer now shows as due.
- **Awaiting Client bookings with a retainer cannot be confirmed by the client until the photographer sets the booking to Retainer Paid or Paid on the calendar.** This keeps the retainer requirement real, but the photographer must take that step.

## Checks to run after the build
1. Gallery checkout with a balance: order is `AWAITING_PAYMENT`, no download links in the response or email.
2. Same request with `paymentMethod: "card"`: same result.
3. Mark that order paid in the dashboard: links are emailed and the payout settles.
4. `POST /api/book/[slug]/pay` and manage `action: "pay"` on an unpaid booking: 409, booking stays `UNPAID`, no payment row.
5. Set the retainer as paid on the calendar: the client can then confirm on the manage page.

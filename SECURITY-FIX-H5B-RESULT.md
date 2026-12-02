# SECURITY FIX H5B (GLE-134, GLE-135): invoice and payment links can no longer record fake payments

## Not verified
No build, typecheck, test, or browser run was done in this session, as instructed. Every change was written from reading the code. Before deploying, run a build and the checks at the end of this file.

## Mock paths closed

| Path | Before | After |
|---|---|---|
| `POST /api/pay/[token]`, full balance | Marked the invoice `PAID`, added a ledger entry, inbox message, and notification | 409, reads and writes nothing |
| `POST /api/pay/[token]` with `installmentId` | Marked that instalment paid, and the invoice `PAID` if it was the last one | 409, reads and writes nothing |
| `POST /api/pay/[token]` with `tipCents` | Added a client-chosen tip to the invoice and ledger | 409, reads and writes nothing |
| `POST /api/pay/[token]` with `method: card, paypal, or manual` | All three settled the invoice with no charge | 409 for every method |
| `POST /api/pay-link/[token]`, fixed or open amount | Added a "Payment received" ledger entry, inbox message, and notification | 409, reads and writes nothing |

Neither route has any other action. The routes no longer read the request body or the database.

## Response used
Both routes return HTTP 409:

```json
{
  "error": "Online payment is not enabled yet. You have not been charged, and your photographer will arrange payment with you.",
  "onlinePaymentEnabled": false
}
```

The pay-link route now also returns 409 instead of 404 for an unknown or inactive token. The public page still returns 404 for those links.

## Pages
- **Invoice page:** still shows the invoice, status, and instalments. With no live processor, it says online payment is not enabled yet and shows the photographer's manual payment instructions, or "Your photographer will arrange payment with you." Pay buttons, method choices, and tips are hidden.
- **Invoice page with Stripe or PayPal live:** still starts the real checkout. "Pay another way" is now text rather than a selectable option, because selecting it used to record a payment.
- **Payment link page:** shows the title, description, any fixed amount, the notice, and the same how-to-pay text. The form is gone.

## Files changed
- `src/app/api/pay/[token]/route.ts`
- `src/app/api/pay-link/[token]/route.ts`
- `src/app/pay/[token]/pay-client.tsx`
- `src/app/pay/[token]/page.tsx`
- `src/app/pay/link/[token]/pay-link-client.tsx`
- `src/app/pay/link/[token]/page.tsx`

## Kept on purpose
- **Verified processor paths, untouched:** the Stripe webhook, PayPal capture return, and the routes that start those checkouts.
- **`applyInvoicePayment`, untouched:** its only remaining callers are the webhook and PayPal return. Its comment and "Mock payment" log branch are now stale.
- **Photographer-recorded payments:** "Mark paid" and Tap to Pay on the invoice dashboard are how a parked payment gets settled.

## Found and left (needs a decision)
1. **HIGH: the PayPal return trusts its URL.** `GET /api/pay/[token]/paypal-return` never checks that the captured order belongs to this invoice or instalment, or what amount was captured. When PayPal is live, a payer could approve a small order, edit the return URL's invoice token or `installmentId`, and settle a larger balance. `tipCents` can be inflated the same way. Left alone because this ticket said to keep the path untouched. It should get its own ticket before PayPal goes live.
2. **MEDIUM: live checkout can charge for something already paid.** `/checkout` and `/paypal` use `invoiceAmountDue`, which does not reject `DRAFT` or `PAID` invoices or an already-paid instalment ID. A real charge could be taken and then not applied.
3. **MEDIUM: the Stripe webhook does not check `payment_status`.** It settles on `checkout.session.completed`, which can fire before a delayed payment method has actually paid.
4. **MEDIUM: existing fake records remain.** Invoices, instalments, and `StudioPayment` rows created by the mock paths are unchanged. Inbox entries with `Mock payment` in their meta identify them, and they may be inflating reports. They need a review.
5. **LOW: stale settings copy.** `src/app/(dashboard)/studio/settings/studio-settings.tsx` (lines 285, 326, 362, 406) still says pay pages use a "recorded demo checkout". `src/lib/studio-payments.ts:8` has the same stale claim in a comment.

## Checks to run after the build
1. `POST /api/pay/<token>` with and without `installmentId`: 409, and the invoice, instalments, `StudioPayment`, inbox, and notifications are unchanged.
2. `POST /api/pay-link/<token>` with `amountCents: 999999`: 409, and no ledger entry, inbox message, or notification.
3. Open an invoice with no processor connected: notice and how-to-pay text appear, with no Pay button.
4. Open a payment link, fixed and open amount: notice appears, with no form.
5. With Stripe test keys, pay an invoice: checkout opens and the webhook settles it.
6. Use "Mark paid" on the dashboard: the invoice settles and its pay page shows paid.

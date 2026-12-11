# SECURITY FIX H6 (GLE-121): team-role enforcement

**Status: PARTIAL. The highest-risk routes are fixed. The remainder is tracked below and GLE-121 should stay open.**

## Not verified

- No build, typecheck, or runtime test was run (not possible in this session). No member login was exercised against these routes.
- Grep checks that passed: every route file calling `permissionError` imports it from `@/lib/team` (0 missing).
- Routes in "Remaining" were classified **from their path and a grep of their handlers**, not a line-by-line read. Treat their class as provisional.
- Whether every dashboard screen handles a 403 cleanly for Assistant and Second Shooter logins was not checked.

## Permission model used (unchanged)

Roles are OWNER, ASSISTANT, SECOND_SHOOTER (`src/lib/team.ts`), not OWNER/ADMIN/EDITOR/VIEWER.

| Permission | Owner | Assistant | Second Shooter |
|---|---|---|---|
| settings, payments, delete | yes | no | no |
| manage_store, send_documents | yes | yes | no |
| upload | yes | yes | yes |

Because every role holds `upload`, adding an `upload` check changes nothing today. Routes that only edit galleries are therefore lower priority.

An unauthenticated request resolves to OWNER inside `permissionError`, so the check never replaces the existing 401/404 handling. Each check sits alongside that handling.

## Inventory summary (route files)

| Group | Count |
|---|---|
| Used `permissionError` before this fix | 37 |
| Signed-in mutating routes with no check before this fix | 108 |
| Mutating routes with no session call in the file (public, token, webhook, cron, helper-based) | 33 |
| Files changed in this fix (32 mutating + 4 GET-only OAuth routes) | 36 |
| Use `permissionError` now | 73 |
| Signed-in mutating routes still with no check | 76 |

Files that gained a check may still have other handlers without one. See "Unchecked handlers in changed files".

## Routes changed

### Account, plan, billing: `settings`
- `account` PATCH (also covers password, `mailFrom`, watermark, GA ID)
- `account/plan` PATCH
- `account/billing` POST (all actions, including preview)
- `account/brand` PATCH, POST
- `account/gallery-domain` POST
- `account/ip-allowlist` PUT
- `account/test-email` POST
- `account/watermark` POST
- `account/sessions/[id]` DELETE

### Payouts and integrations: `settings`
- `studio/payments/connect` GET (403)
- `studio/payments/connect/callback` GET (redirects to `?stripe=failed`). This handler writes the payout account.
- `studio/google/connect` GET, `studio/google/callback` GET (redirect to `?google=error`)
- `studio/google/disconnect` POST
- `website/domain` POST

### Money: `payments`
- `studio/payments/refund` POST
- `studio/payments/disputes` POST
- `studio/payment-links` POST
- `studio/payment-links/[id]` PATCH (DELETE uses `delete`)
- `studio/bookings/[id]` PATCH **when `paymentStatus` actually changes** (the H5 case)

### Store orders: `manage_store`
- `store/orders/[id]/resend-downloads` POST
- `store/orders/[id]/lab` POST
- `store/orders/[id]/support` POST

### Client-facing documents: `send_documents`
- `studio/invoices` POST
- `studio/quotes/[id]/convert` POST
- `studio/bookings/[id]/approval` POST
- `studio/bookings/[id]` PATCH **when `status` actually changes**
- `studio/messages/send` POST
- `studio/questionnaires/[id]/send` POST

### Destructive: `delete` (DELETE handler only)
- `photos/[id]` (closes a bypass: bulk photo delete already required `delete`)
- `sets/[id]`, `studio/bookings/[id]`, `studio/contacts/[id]`, `studio/contracts/[id]`, `studio/quotes/[id]`, `studio/projects/[id]`, `studio/session-types/[id]`, `website` (deletes the whole site)

## Judgment calls to review

- The model has no booking permission. Booking status changes use `send_documents`, so Assistants keep them and Second Shooters lose them. Booking notes stay open to all roles.
- Payment links use `payments`, so Assistants can no longer create or edit them.
- Single photo and set deletion is now Owner-only, matching the existing bulk rule. Assistants who deleted single photos will now get a 403.

## Deliberately left

- `account/language` PATCH: low impact, but it writes the **owner's** locale, so a member's choice changes the owner's language. Fixing it properly needs a per-member setting, which is out of scope.
- `account/billing/return` GET: only activates a Stripe Checkout session that Stripe verifies, and members can no longer start one.
- `auth/login`: public by design.

### Class (b), no dashboard check (by path)
`album/[token]`, `auth/logout`, `auth/signup`, `book/[slug]`, `book/[slug]/coupon`, `book/[slug]/pay`, `book/manage/[token]`, `cron/studio`, `f/[token]`, `gallery/[slug]/checkout`, `gallery/[slug]/comments`, `gallery/[slug]/favorites`, `gallery/[slug]/unlock`, `gallery/[slug]/view`, `gallery/lists/[id]/note`, `gallery/lists/[id]/toggle`, `pay-link/[token]`, `pay/[token]`, `pay/[token]/checkout`, `pay/[token]/paypal`, `questionnaire/[token]`, `quote/[token]`, `sign/[token]`, `site/[slug]/contact`, `site/unlock`, `store/lab-webhook`, `studio/inbound`, `studio/payments/webhook`, `team/accept`

### Other sessionless routes
- `v1/collections/[id]/photos`: authenticated by the owner's API token.
- `collections/[id]/access-groups` and `access-groups/[groupId]`: session is checked in `shared.ts`. Needs `upload` at most, which all roles hold.
- `support/[id]`: uses `getCurrentSession`. Not reviewed.

## Remaining (tracked, not fixed)

### Priority 1: unchecked handlers in changed files
These PATCH handlers were not reviewed and may send documents or change prices:
`studio/contracts/[id]`, `studio/quotes/[id]`, `studio/session-types/[id]`, `studio/contacts/[id]`, `studio/projects/[id]`, `photos/[id]`, `sets/[id]`, and the `website` POST/PATCH handlers.

### Priority 2: money, client email, bulk data
`studio/bookings`, `studio/quotes`, `studio/contracts`, `studio/session-types`, `studio/session-types/[id]/addons`, `studio/session-types/[id]/dates`, `studio/session-types/[id]/duplicate`, `studio/addons/[id]`, `studio/dates/[id]`, `studio/contacts`, `studio/contacts/import`, `studio/contract-templates`, `studio/contract-templates/[id]`, `studio/questionnaires`, `studio/questionnaires/[id]`, `studio/forms`, `studio/forms/[id]`, `store/courses`, `automations`, `automations/[id]`, `automations/presets`, `automations/sequences`, `collections/[id]/invite`, `collections/[id]/expiry-reminder`, `collections/[id]/quick-share`, `collections/[id]/publish`, `gallery/lists/[id]/send-download`, `gallery/lists/[id]/submit`, `website/publish`, `website/template`, `website/share/import`, `website/instagram`, `mobile-apps`, `mobile-apps/[id]`, `mobile-apps/[id]/clients`, `mobile-apps/[id]/clients/[clientId]`, `studio/google/sync`

### Priority 3: content and gallery editing
`account/setup`, `collections`, `collections/[id]/cover`, `collections/[id]/photos`, `collections/[id]/photos/chunk`, `collections/[id]/photos/direct`, `collections/[id]/picflow`, `collections/[id]/sets`, `editor/ai-cull`, `editor/ai-suggest`, `editor/analyze`, `editor/cull-apply`, `folders`, `folders/[id]`, `gallery-templates`, `presets`, `presets/[id]`, `studio/contacts/[id]/notes`, `studio/messages/[id]`, `studio/messages/attachments`, `studio/notes/[id]`, `studio/notifications`, `studio/projects`, `support`, `website/ai-alt`, `website/ai-assist`, `website/blog`, `website/blog/[id]`, `website/fonts`, `website/link-check`, `website/media`, `website/media/[id]`, `website/messages/[id]`, `website/pages`, `website/pages/[id]`, `website/redirects`, `website/redirects/[id]`

Several of these have DELETE handlers that still need the `delete` permission.

## New finding outside H6 (not changed)

**`studio/payments/connect/callback` does not validate the OAuth `state`.** `connect` generates a random state but never stores it, and the callback never reads it. An attacker could lure a signed-in owner to the callback with the attacker's own Stripe authorization code, which would write the attacker's account to `stripeAccount` and could redirect payouts. This needs its own ticket.

# SECURITY FIX H4 (GLE-119): plan tiers are no longer client-writable

**Status: code changed, NOT built or run.** This session could not run builds, type checks, or the app. Nothing is committed. Run the checks under "Unverified" before deploying.

## Files changed

| File | Change |
|---|---|
| `src/lib/billing.ts` | Adds `planSwitchAllowed()` and `UnpaidChangeError`. Removes the simulated subscribe/change path. Refuses unpaid add-on and Volume increases unless switching is allowed. |
| `src/app/api/account/plan/route.ts` | PATCH returns 403 in production unless `ALLOW_PLAN_SWITCH=1`. |
| `src/app/api/account/billing/route.ts` | `subscribe` returns 503 without `STRIPE_SECRET_KEY`. `UnpaidChangeError` returns 403. |
| `src/app/(dashboard)/settings/plan/plan-switcher.tsx` | Shows the server's refusal and puts the selector back on the real tiers. |
| `src/app/(dashboard)/settings/plan/subscription-card.tsx` | Shows a refused subscribe instead of an unhandled error. Banner no longer promises simulated subscriptions. |
| `src/app/(dashboard)/editor/editor-addon.tsx` | Shows a refused activation instead of failing silently. |

No schema changes, no new dependencies, no changes to H5's checkout or booking routes.

## Approach and why

I chose the **operator flag** (`ALLOW_PLAN_SWITCH === "1"`), checked by one helper:

    process.env.NODE_ENV !== "production" || process.env.ALLOW_PLAN_SWITCH === "1"

A "free tiers only" rule would still need a separate demo path, and it would leave this endpoint writing plan state in production. With the flag, production is closed by default and turning it on is a deliberate act.

## Behavior by action

| Action | No Stripe key | Stripe key set |
|---|---|---|
| `PATCH /api/account/plan` | 403 in production without the flag. Works in dev or with the flag. | Same |
| `preview` | Works, read-only | Works |
| `subscribe` | **503, no state change, in every environment** | New subscription goes through Stripe Checkout. A real Stripe subscription changes through Stripe. |
| `subscribe` on an active subscription with no Stripe record | 503 | **403.** Previously this fell through to the simulated path and granted the tier free, even with Stripe connected. |
| `cancel`, `reactivate`, `autoRenew` | Kept. They grant no new tier. | Kept |
| `addon`, `volume` increase | 403 in production without the flag | Same, because neither has a Stripe payment path |
| `addon`, `volume` decrease or removal | Works | Works |

## Two gaps closed beyond the ticket's wording

1. **Volume plan and add-ons.** The Volume plan unlocks the IP allowlist, one of the paywalls named in the audit. Add-ons raise video hours and campaign sends and unlock the editor. All were free to self-grant through the `volume` and `addon` actions, so blocking tier changes alone would have left the bypass open.
2. **Simulated fallthrough with Stripe connected.** See the table row above.

## Enabling plan switching in a demo environment

Set this on the server and restart or redeploy:

    ALLOW_PLAN_SWITCH=1

This re-enables the plan switcher and unpaid add-on and Volume changes **for every account on that server**. Never set it on a deployment with real customers. It does not re-enable simulated `subscribe`, so use the plan switcher for demos.

The demo account's stored top-tier state is untouched and keeps working.

## Stripe path

There is no Stripe webhook route in this codebase. Paid tiers are written by the verified Checkout return (`/api/account/billing/return` through `activateStripeCheckout`) and by real Stripe subscription updates. Both are unchanged.

## Unverified and remaining risks

- **Not compiled or run.** Run `npx tsc --noEmit` and `npm run build`, then test as a free account with `NODE_ENV=production`: PATCH plan expects 403, `subscribe` expects 503, `volume` and `addon` increases expect 403, and removing an add-on expects 200.
- **Existing self-granted access is not revoked.** Any account that already used this hole keeps its tiers. Simulated subscriptions (`status: ACTIVE`, `processor: none`) also keep auto-renewing for free in `processBilling`. Cleaning this up is a production data decision and must exclude the demo account, so I did not do it. Audit production `User.plan` values before relying on this fix.
- **Legacy simulated subscribers cannot change plans once Stripe is connected.** They get the 403 and can cancel. Moving them to real subscriptions is a separate task.
- **Some UI copy is stale.** The add-on, Volume, and editor cards still describe activation as simulated, and in production they now show a refusal when used. Refusal messages in the plan and subscription cards use the existing green message style.

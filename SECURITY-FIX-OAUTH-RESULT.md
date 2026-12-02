# GLE-137: OAuth state validation result

**Not verified:** no build, type check, test, or live Stripe or Google OAuth round trip was run. The changes were written from reading the code.

## What is stored and where

- Each connect route generates a random 24-byte state and sends it to the provider.
- The same state goes in a signed, httpOnly, `SameSite=Lax` cookie that expires after 10 minutes. The cookie also holds the user ID and expiry.
- Cookies are `oauth_state_stripe` (path `/api/studio/payments/connect`) and `oauth_state_google` (path `/api/studio/google`).
- The signature is an HMAC using `SESSION_SECRET`, separated by provider and from the gallery cookies.
- The cookie is marked `Secure` when `NEXT_PUBLIC_APP_URL` starts with `https://`.
- No schema change and no new dependency.

## Callback checks

Before any code exchange or database write, each callback requires:

1. A signed-in user and the GLE-121 `settings` permission (both kept).
2. A state query parameter and a state cookie.
3. A valid cookie signature (constant-time compare).
4. An unexpired cookie.
5. A cookie user ID equal to the current user.
6. A state exactly equal to the cookie's state (constant-time compare).
7. A state that has not already been spent.

On failure nothing is written. Stripe redirects to `?stripe=failed` and Google to `?google=error`. Every redirect to settings clears the cookie, on success or failure.

The Stripe account returned by the code exchange is tied to this flow by the state check. No extra Stripe API call was added.

## Google verdict

Google had a weaker form of the same flaw, and it is fixed the same way. Its callback did check state, but the state was just the user's ID: fixed, reusable, and not tied to the browser. Anyone who learned a studio owner's user ID could craft a callback with their own Google code and connect their calendar to that studio, which would sync the studio's bookings to the attacker's calendar.

## Files changed

- `src/lib/oauth-state.ts` (new)
- `src/app/api/studio/payments/connect/route.ts`
- `src/app/api/studio/payments/connect/callback/route.ts`
- `src/app/api/studio/google/connect/route.ts`
- `src/app/api/studio/google/callback/route.ts`
- `src/lib/google-calendar.ts` (`googleConnectUrl` now takes the state)

## Unverified or worth checking

- **Canonical host:** the cookie is set on the host that served the connect route. If a user starts on a different host from `NEXT_PUBLIC_APP_URL` or `GOOGLE_REDIRECT_URI`, the callback will not see the cookie and the connect fails safely. Test on the production domain.
- **`SESSION_SECRET`:** the code follows the existing fallback to a public dev secret when this variable is unset. Confirm it is set in production, or signed cookies across the app can be forged.
- **Replay tracking is per process:** the spent-state list is in memory, like the gallery challenges. The cookie is cleared after use, but on multiple instances or after a restart, a captured cookie and state could be replayed by the same user until the 10-minute expiry.
- **In-flight connects:** anyone mid-connect when this deploys has to start again.
- **Uncommitted work:** these files already held uncommitted GLE-121 changes, so the working-tree diff for them includes both tickets.

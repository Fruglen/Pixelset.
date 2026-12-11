# GLE-117 [SECURITY H2] result: demo seed gated, fixed demo secrets removed

**Not verified:** no build, type-check, seed run, or deploy was performed in this session. The change was written from reading the code.

## Files changed
- `prisma/seed.ts`: production gate, password preservation, random demo secrets, and no secrets in production logs.
- `prisma/seed-5b/studio.ts`: five fixed tokens replaced with random values. The inbound email token uses the same 12-character hex format the app generates, and the seeded inbox message now shows the new address.

No schema changes and no new dependencies. `package.json` was not changed, so the start command still calls the seed, which now exits early in production.

## Behavior

| Situation | Result |
|---|---|
| Production, `SEED_DEMO` not `1` | Logs one line and exits. No demo account or content is created, wiped, reset, or cleaned. |
| Production, `SEED_DEMO=1`, no demo account | Creates the demo account with a random password, printed once in the boot log. All demo secrets are random. |
| Production, `SEED_DEMO=1`, demo account exists | Runs the QA cleanup, then skips the seed. The password is untouched. |
| Production, `SEED_DEMO=1` and `SEED_FORCE=1` | Rebuilds the demo content and keeps the existing `passwordHash`. |
| Dev, no demo account | Seeds as before with login `demo1234`, because the smoke scripts sign in with it. Other demo secrets are random and printed to the console. |
| Dev, demo account exists | Skips as before. With `SEED_FORCE=1` it rebuilds and keeps the existing password hash. |

"Production" means `NODE_ENV === "production"` or the `RENDER` variable is set. `RENDER` is an addition to the ticket so the gate stays closed on Render if `NODE_ENV` is ever missing from the start chain.

There was no non-demo reference data to preserve. Everything `seed.ts` and `seed-5b` write belongs to the demo user, and plans and templates live in code.

## Operator opt-in
Set `SEED_DEMO=1` on the host and restart. Remove it afterward, because while it is set each boot runs the QA cleanup, which deletes photos uploaded at runtime to demo collections.

## Secrets replaced
- `seed.ts`: gallery password, download PIN, family-set password, quick-share token, store download token, gift card code, and the password inside the invite message.
- `seed-5b/studio.ts`: inbound email token, lead form token, two payment link tokens, and the booking client token.
- Left as is: coupon codes `PRINTS10` and `FREESHIP`. They are customer-facing discount codes on the demo store, not credentials.

## After deploy: action required
1. **The live demo password remains `demo1234` until it is changed once inside the app.** After that it will stick, because boots no longer touch it.
2. **The live demo data keeps its old values.** The seed no longer rewrites existing data, so `tuscany`, `demoquickshare01`, `demodownload0001`, and the other old tokens stay valid in the production database until they are changed there or the demo content is rebuilt with `SEED_DEMO=1 SEED_FORCE=1`.
3. **The login page still prints the demo password** (`src/app/login/page.tsx:74`). It was left alone as outside the seed fix. It should be removed.
4. **The demo account is the default support inbox owner** (`src/lib/support.ts:18`) when `SUPPORT_INBOX_EMAILS` is unset. Until the password changes, anyone using `demo1234` can read support messages. Set that variable to a real owner email.

## Other notes
- `BUILD-NOTES.md` still documents the old demo values.
- Any local script or habit relying on the old gallery password, PIN, or tokens must read the new values from the seed output. The two smoke scripts only depend on `demo1234`, which is unchanged in dev.

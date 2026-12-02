# GLE-123 result: M1, M2, M8 (auth and sessions)

**Not compiled or run.** No build, typecheck, or smoke test ran in this session (the typecheck needed an approval that was not available). Verification was by reading the code and searching for leftover call sites. Run `tsc --noEmit`, a build, and the checks at the end before deploying.

## Do this before deploying

1. **Confirm `SESSION_SECRET` is set in Render to a private value.** I could not check this. If it is unset or still `pixelset-dev-secret`, the production app now returns errors on every signed-in, gallery, and site-gate route. That is the intended fail-closed behavior.
2. **If the secret is newly set or changed,** existing gallery unlock cookies, site unlock cookies, and in-flight OAuth states stop working. Viewers re-enter their password. Account logins are not affected.
3. **Treat rollback as costly.** The previous code cannot read hashed values. After a rollback, sessions created or upgraded since deploy are logged out, and any gallery password, PIN, set password, or group code already hashed stops working until the photographer sets a new one.

## M1: session secret and signature comparison

- New `src/lib/session-secret.ts` is the only source of the secret. In production it throws at module load if the value is unset or equals the fallback.
- `next build` is exempt, because it runs with `NODE_ENV=production` but serves nothing. Next sets `NEXT_PHASE` before its static workers start (`next/dist/build/index.js:1054`).
- `src/lib/auth.ts` imports the module, so the check covers every signed-in route, not only routes that sign cookies.
- `gallery-auth.ts`, `site-gate.ts`, and `oauth-state.ts` use the shared secret. The gallery and site-gate signature checks are now constant-time. The OAuth check already was.

## M2: secrets hashed at rest

**Schema changes: none.** Hashes go in the existing columns, as salted scrypt in the format `scrypt1$salt$hash`. Helpers are in new `src/lib/gallery-secrets.ts`.

| Field | New writes | Legacy plaintext rows |
|---|---|---|
| `Collection.password` | Hashed | Upgraded on first successful unlock |
| `Collection.downloadPin` | Hashed | Upgraded on first successful PIN use |
| `PhotoSet.clientPassword` | Hashed | Upgraded on first successful unlock |
| `AccessGroup.code` | Hashed | Upgraded on first successful unlock |

- An upgrade only applies if the row still holds the plaintext that matched, so it cannot overwrite a value the owner just changed.
- A stored hash presented as a password does not match.
- Demo gallery: its plaintext password keeps working and upgrades on first unlock. The current seed generates a random password rather than `tuscany`, so the value depends on when that database was seeded.
- GLE-118 rate limiting is preserved. Each route checks the limit before the slow hash, then again with no `await` before recording the failure.
- Account passwords were already hashed, with **scrypt rather than bcrypt**. No path stores them in plaintext, and I did not change them. `bcryptjs` is not a dependency and was not needed.

### Product behavior that changes

Hashes cannot be read back, so these visible behaviors change:

- **The dashboard no longer shows** the gallery password, PIN, or group codes. Photographers can type a replacement, remove the password, or generate a new PIN (which resets its use count).
- **Generated values are shown once:** at collection creation (alert), in the CSV import result, in the bulk-edit summary, and when a group is created or a PIN is generated.
- **Invite emails can no longer include the password or PIN.** The `{gallery_password}` and `{download_pin}` fields now read "(your photographer will share the password)" or the PIN equivalent. This applies to already-scheduled invites too. The default template uses neither field, but custom templates may. **This is the one product decision to review.** Keeping these fields working would need reversible encryption instead of hashing.
- The account export now omits `downloadPin` and `AccessGroup.code`.

## M8: session revocation and token hashing

- **(a) Done.** Changing a password deletes that login's other sessions in the same transaction as the update. The current session stays signed in.
- **(b) Done.** Session rows now store `sha256:<hash>` of the cookie token. All lookups go through one function in `src/lib/auth.ts`.
- Existing sessions keep working and are upgraded on next use, so nobody is logged out. The prefix stops a stored hash from being replayed as a cookie through the legacy lookup.
- The security settings page now identifies the current session by row id.

## Deliberately left

- **Website passwords** (`sitePassword`, page `password`) and **course access codes** are still plaintext. They were outside this ticket's field list and need their own fix.
- **4-digit PINs stay weak against offline cracking.** With only 10,000 values, a leaked hash can be brute-forced despite scrypt. A server-side key would fix this, but rotating that key would invalidate every stored secret.
- `generatePin` and `generatePassword` use `Math.random`, which is not cryptographically secure. Out of scope, but worth a follow-up.
- Legacy rows that nobody unlocks stay plaintext until used. A one-time backfill script would close that gap.

## Unverified, check after deploy

- Typecheck and production build.
- Demo login, then a demo gallery unlock, then a second unlock against the upgraded hash.
- PIN download, exclusive-set unlock, and access-group unlock on a legacy row.
- Password change from two browsers: the other browser is signed out.
- App refuses to serve in production without `SESSION_SECRET`.
- **Smoke scripts need updating.** `scripts/smoke-fix-batch.ts:391` and `scripts/smoke-browser.mjs:50` read the gallery password from the database, so they fail once it is hashed. The check at `smoke-fix-batch.ts:627` still passes but now compares hashes.

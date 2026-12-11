# Pixora security + problems audit — 2026-11-22

Scope: full source pass over `~/workspace/pixelset-isolated-build` (Next.js 14.2.33, TypeScript, Prisma 5.22, Postgres/Neon, Backblaze B2). Audit only; no application code was changed. Line numbers refer to the tree as read on 2026-11-22.

Totals: **Critical 1 · High 7 · Medium 10 · Low 7 (25 findings).**

---

## CRITICAL

### C1. Original files are effectively public: `/media/<key>` presigns any object with no access check, and the gallery page hands the original URL to every viewer
- `src/app/media/[...path]/route.ts:18-31` — the GET handler takes any key from the URL and 302-redirects to a 1-hour presigned B2 GET. There is no session check, no gallery-access check, no collection status/password/download check. Anyone who learns a key gets the full-resolution original (photo, RAW, video, attachment, brand asset — one shared bucket namespace).
- `src/app/g/[slug]/page.tsx:183` — the public gallery page builds its photo payload with `url: wm && !isOwner && p.mediaType === "IMAGE" ? "" : p.url`, i.e. for every non-watermarked photo (and every video, watermarked or not) the original `/media/<key>` URL is shipped to the browser of anyone who can open the gallery page.
- Impact: the product's core paid protections are cosmetic for any published gallery — `downloadEnabled=false`, offered download sizes, download PIN, free-download caps, access-group size limits (`src/app/api/download/route.ts` enforces all of these, but they are bypassed here). A viewer opens page source, copies the `/media/...` URL, and has the original.
- Fix: stop sending `p.url` in the gallery payload (send only rendition URLs); make `/media` verify entitlement before presigning — owner session, valid gallery-access cookie for a published collection, or a scoped signed token — and never presign originals for keys belonging to password-protected, draft, or download-disabled collections without that check.

---

## HIGH

### H1. `/api/preview/[photoId]` and `/api/wm/[photoId]` ignore every gallery protection
- `src/app/api/preview/[photoId]/route.ts:12-31` and `src/app/api/wm/[photoId]/route.ts:14-28` — both look the photo up by ID and render it. Neither checks: collection `status` (DRAFT/unpublished galleries render), collection password / gallery-access cookie, `photo.isPrivate`, client-exclusive set membership, or access-group set restrictions. The download route and the gallery page enforce all of these; the rendition routes enforce none.
- The preview route also returns `Cache-Control: public, max-age=86400` (route.ts:36), so renditions of protected photos can sit in shared caches.
- Photo IDs are unguessable, but they leak in gallery page HTML, dashboard URLs, and shared links — anyone who has ever seen a gallery's markup can pull up-to-3200px renditions (owner's `previewSize`) of its private photos forever, including after the gallery is unpublished or password-changed.
- Fix: apply the same access decision as `src/app/g/[slug]/page.tsx` in both routes (owner, or published + password/group/exclusive-set rules + `!photo.isPrivate`); use `private` cache headers for non-public collections.

### H2. Production boots re-seed a demo account with known, fixed credentials and tokens
- `prisma/seed.ts:92-107` — boot guard wipes and recreates `demo@pixelset.app` with `hashPassword("demo1234")`; the Render start chain runs the seed on boot, so changing the password does not stick.
- Same file: demo gallery password `"tuscany"` (seed.ts:134), quick-share token `"demoquickshare01"` (seed.ts:244), store download token `"demodownload0001"` (seed.ts:1139) — all fixed strings in a public-repo codebase.
- Impact: anyone can sign in to a full, top-tier owner account on the production site and use it (uploads, storage, outbound email) at the operator's cost; the seeded demo gallery/store tokens are equally public.
- Fix: gate the seed behind an explicit env flag that is off in production, remove it from the start command, rotate the demo password, and generate demo tokens randomly per seed.

### H3. No rate limiting anywhere — login, gallery passwords, access codes, and download PINs are brute-forceable online
- A search for `ratelimit|rate-limit|throttle` across `src/` returns zero hits.
- Unlimited attempts against: account login (`src/app/api/auth/login/route.ts:6-14`), gallery password and access-group codes (`src/app/api/gallery/[slug]/unlock/route.ts:18-31, 84-96`), set email+password unlock (same file:70-82), and the download PIN, which is checked on a plain GET (`src/app/api/download/route.ts:98-104`).
- The targets are weak: access-group codes need only 4+ characters (`src/app/api/collections/[id]/access-groups/shared.ts:26`) and auto-generated codes are 6 hex characters (`src/app/api/collections/[id]/access-groups/route.ts:17`); gallery passwords and PINs are user-chosen with no strength floor.
- Fix: add per-IP + per-target throttling with exponential backoff/lockout on login, unlock, and download-PIN checks (a small in-DB or in-memory limiter is enough at this scale), and raise generated access codes to at least 8 characters.

### H4. Any free account can grant itself the top plan tiers — plan gates are client-writable state
- `src/app/api/account/plan/route.ts:14-24` — an authenticated PATCH sets `plan.gallery / website / studio` to any tier in the tier lists, no payment, no role check. Header comment says billing is "parked", but this is live in production.
- `src/app/api/account/billing/route.ts:23-26` — without `STRIPE_SECRET_KEY`, subscribe actions run a "simulated state machine and nothing is charged" yet still change plan state.
- Every paywall reads this state: RAW uploads, video hours and 4K (`src/lib/uploads.ts:51-58` via `effectiveGalleryLimits`), download size caps (`src/app/api/download/route.ts:87-94`), the login IP-allowlist feature (`src/lib/ip-guard.ts:88-94`). All are bypassable by any registered account in one request.
- Fix: remove the free plan-switch endpoint from production (or gate it behind an admin flag), and only let the Stripe webhook / verified checkout flow write paid tier state.

### H5. Mock payments mark real orders and bookings PAID with no charge
- `src/app/api/gallery/[slug]/checkout/route.ts:23` — "confirm=true → create the order (mock payment always succeeds)"; line 233 sets `paymentStatus: "PAID"` for every non-offline method. Prices are computed server-side from the price sheet (good — lines 52-93), but no processor ever confirms payment before the order becomes PAID and digital download links are issued (`src/lib/store-orders.ts:42-55`).
- `src/app/api/book/[slug]/pay/route.ts:28-34` — a public POST with just a booking ID flips `paymentStatus` to `PAID`/`RETAINER_PAID` and records a "payment" (`recordPayment`, lines 43-52). Booking IDs are the only credential.
- Fix: while payments are parked, force `AWAITING_PAYMENT` on confirm and never issue download links or PAID states except from the verified Stripe/PayPal webhook paths; if mock mode is needed for demos, gate it behind an env flag that is off in production.

### H6. Team-role enforcement is missing on account, plan, and billing routes — member logins act as the owner
- `src/lib/auth.ts:50-57` — `getCurrentUser()` resolves a team member's session to the account owner, so every route that only calls `getCurrentUser()` grants the member full owner powers. Role enforcement exists (`permissionError` in `src/lib/team.ts`) but only 37 of 209 API routes use it.
- Concrete gaps with no `permissionError` call: `src/app/api/account/plan/route.ts` (switch tiers), `src/app/api/account/billing/route.ts` (subscribe, cancel, reactivate, add-ons, volume), `src/app/api/account/route.ts` (account settings incl. `mailFrom`, watermark, GA ID). A SECOND_SHOOTER seat (upload-only per `src/lib/team.ts:30-34`) can cancel the studio's subscription or change its plan.
- Fix: add `permissionError("settings")` / `permissionError("payments")` to the account, plan, and billing routes, then sweep the remaining dashboard routes for destructive/money actions without a role check.

### H7. Gallery client identity is self-asserted — anyone can impersonate any client by typing their email
- `src/app/api/gallery/[slug]/unlock/route.ts:33-67` — mode `email`/`identify` writes whatever email the visitor types into the HMAC-signed access cookie. No verification code or link is ever sent.
- That cookie email is then trusted as identity: it satisfies "registered clients only" downloads (`src/app/api/download/route.ts:76-78`) and it is the ownership check for favorite lists (`src/app/api/download/route.ts:178`: `list.clientEmail !== access.email`). Typing the real client's email downloads their list ZIP and their client-only content.
- Fix: verify the email (one-time code or magic link) before the cookie email is used for ownership/client-only decisions; until verified, treat it as an anonymous label (fine for favorites creation, not for access).

---

## MEDIUM

### M1. Gallery/site access cookies are forgeable if `SESSION_SECRET` is unset — hardcoded fallback secret
- `src/lib/gallery-auth.ts:13` and `src/lib/site-gate.ts:14`: `const SECRET = process.env.SESSION_SECRET || "pixelset-dev-secret"`. If the env var is missing on a deploy, anyone who has read this (public) codebase can mint access cookies: `pw: true`, arbitrary email, arbitrary unlocked set IDs, site-gate unlocks.
- The signature check is also not constant-time (`src/lib/gallery-auth.ts:29`: `sign(payload) !== sig`).
- Fix: fail closed at boot when `SESSION_SECRET` is unset in production; compare signatures with `timingSafeEqual`.

### M2. Gallery passwords, download PINs, exclusive-set passwords, and access-group codes are stored and compared in plaintext
- `src/app/api/gallery/[slug]/unlock/route.ts:19` (`body.password !== collection.password`), `:74` (`s.clientPassword === password`); `src/app/api/download/route.ts:99` (`pin !== collection.downloadPin`); access-group `code` column compared directly in unlock (`:22, :88`) and `src/app/api/collections/[id]/access-groups/shared.ts:42-43`.
- A database leak (or the dev databases in M9) exposes every client gallery's password in the clear.
- Fix: store scrypt/bcrypt hashes for collection passwords, PINs, set passwords, and group codes; compare via the hash.

### M3. Storage errors are swallowed — a B2 failure is reported to users as "the upload did not reach storage" (this already hit production)
- `src/lib/storage.ts:144-151` — `headSize()` catches every error and returns `null`, discarding the HTTP status. `src/lib/uploads.ts:234-235` then reports "the upload did not reach storage, please try again" for any failure, including 403s. On 2026-11-22 this exact path told the user 45 uploads had failed while the objects were in the bucket (the real cause was a Backblaze download-cap 403 on the read-back).
- Same pattern: `getBytes`/`getBytesRange`/`getToFile` return null/false on any error (`src/lib/storage.ts:107-142`), `deleteKey`/`deleteStored` swallow (`:153-157, 276-283`), and `ingestFile` swallows a failed B2 `putFile` and keeps a local-disk legacy URL (`src/lib/uploads.ts:155-170`) that will 404 on an ephemeral-disk instance.
- Fix (already noted as a follow-up in RAW-PREVIEW-FIX-RESULT.md): log the status/code in `headSize` and the other storage helpers, distinguish 404 from other errors in `finalizeDirectUpload`, and surface storage failures instead of falling back silently.

### M4. Free-download caps are keyed on a client-controlled cookie
- `src/app/api/download/route.ts:106` — `clientKey = access.email || ensureClientKey()`; `src/lib/gallery-auth.ts:54-71` — `getClientKey`/`ensureClientKey` accept whatever `pxl_cid` cookie value the client sends. Clearing or editing the cookie mints a fresh identity, resetting the per-client free-download cap enforced at `src/app/api/download/route.ts:141-147` and `:193-204`.
- Fix: HMAC-sign the client-key cookie (same pattern as the access cookie) and treat unsigned/foreign values as new-but-untrusted, or key caps on signed cookie + IP.

### M5. The login IP allowlist trusts the spoofable first `X-Forwarded-For` hop
- `src/lib/ip-guard.ts:57-62` — `clientIp()` returns `x-forwarded-for.split(",")[0]`, the hop most easily spoofed by the client whenever a proxy appends instead of replaces the header. The allowlist it feeds is a paid security feature (`loginIpAllowed`, `:88-94`), and the same helper supplies the signer IP recorded for contracts (`src/app/api/sign/[token]/route.ts:59`).
- Fix: use the hosting platform's trusted client-IP header (or the last proxy hop), and document which header Render guarantees.

### M6. Chunked uploads can fill the disk; chunks are never size-capped per request and never cleaned up
- `src/lib/chunk-upload.ts:37` — `total` has no upper bound; `:47-53` writes every chunk to disk with no per-chunk or running-total size check. The declared size is only compared after full assembly (`:64-67`), and the index-0 precheck trusts the client-declared size (`:42-45`). A user can declare 1 MB and stream gigabytes of chunks; abandoned chunk directories under `.uploads-tmp/chunks-*` are never expired.
- Fix: cap chunk size and total count, track the running byte total against the prechecked limit during receipt, and add a TTL sweep for stale chunk dirs.

### M7. Server-side fetch of arbitrary external photo URLs (SSRF surface)
- Add-by-URL accepts any `http(s)` URL (`src/app/api/collections/[id]/photos/route.ts:23-25`) and stores it as an external photo; server code then fetches stored URLs: `src/lib/photo-analysis.ts:24` (`fetch(src)`), `src/lib/watermark.ts:144` (`fetch(url)`), and the preview rendition pipeline behind the unauthenticated `/api/preview` route.
- Any account holder can point a "photo" at `http://169.254.169.254/...` or a localhost service and make the server fetch it; responses are constrained by image decoding, so this is a blind/internal-reach SSRF rather than full read-back, but internal HTTP services should not be reachable from user input.
- Fix: block private/loopback/link-local ranges and non-standard ports for external photo URLs at add time and at fetch time; add fetch timeouts and size caps.

### M8. Password changes do not revoke existing sessions; session tokens are stored in plaintext
- `src/app/api/account/route.ts:65-73` — changing the password updates `passwordHash` only. All previously issued sessions (30-day lifetime, `src/lib/auth.ts:6, 22-31`) stay valid, so a stolen session survives a password reset.
- `src/lib/auth.ts:25` — the session row stores the raw token and lookups are by token value; a database read yields live, usable session tokens for every user.
- Fix: delete the user's other sessions on password change; store `sha256(token)` in the session row and look up by hash.

### M9. Dev SQLite databases with account data sit in the build tree that gets pushed
- `prisma/pixelset.db` and `prisma/fixbatch.db` (~1 MB each) are present in the tree; strings in them include seeded account emails (`demo@pixelset.app`, `emma@example.com`) and the seeded password hashes. The tree is the source for GitHub pushes to the project repo.
- Verified from here: the files exist in the tree with that content. Not verified: whether these exact files are in the GitHub repo history — check and purge if they are.
- Fix: delete the `.db` files from the tree, add `*.db` to .gitignore, and purge from repo history if present.

### M10. Emailed download ZIPs are built by a fire-and-forget timer whose failures vanish (general problem)
- `src/app/api/download/route.ts:230-232` — after responding, `setTimeout(() => { runDownloadJob(job.id).catch(() => {}); }, 10)` builds the ZIP. On an instance restart the job never runs and the error handler discards failures; the emailed link then answers "Still preparing" (`src/app/api/download/job/[token]/route.ts:14`) until the 7-day expiry, with nothing logged.
- Fix: run download jobs from a durable queue/cron (the studio cron route already exists) and record build errors on the job row.

---

## LOW

### L1. No `Secure` flag on any cookie, and no security headers
- Session cookie (`src/lib/auth.ts:26-31`), gallery access cookies (`src/lib/gallery-auth.ts:45-50`), client-key cookie (`:64-70`), site-gate cookie (`src/lib/site-gate.ts:43-…`), role cookie (`src/lib/team.ts:58`) — all set `httpOnly` + `sameSite: "lax"` but none sets `secure: true`, so cookies will travel over any plaintext HTTP request to the domain.
- `next.config.mjs` sets no headers at all: no `X-Frame-Options`/`frame-ancestors` (dashboard is clickjackable), no CSP, no `X-Content-Type-Options`.
- Fix: add `secure: true` in production for all cookies; add a baseline headers block in `next.config.mjs`.

### L2. Contract signing does not bind the second signature to the invited signer
- `src/app/api/sign/[token]/route.ts:93-104` — the second signature is accepted from anyone holding the link, with any typed name; `secondSignerEmail` is never checked against the signer. The first signature likewise never checks the signer against the contract contact. Link possession is the only credential for a legally meaningful action.
- Fix: issue per-signer tokens (or a one-time code emailed to `secondSignerEmail`) and record which invited signer each signature belongs to.

### L3. Download PIN use-limit and free-cap checks are check-then-act races
- `src/app/api/download/route.ts:100-102` reads `pinUseCount` and compares the limit; the increment happens later in `chargePin()` (`:124-128`), after the file render. Parallel requests all pass the check before any increment lands, exceeding `pinUseLimit` (same shape for the free-cap log counts at `:141-147`).
- Fix: atomically increment with a `where: { pinUseCount: { lt: limit } }` guard before rendering, and refund the increment on failure.

### L4. Shared secrets compared with `!==` on the cron and inbound-email routes
- `src/app/api/cron/studio/route.ts:15` and `src/app/api/studio/inbound/route.ts:64` compare secrets with plain string inequality (timing leak), while the lab webhook does it correctly with `timingSafeEqual` (`src/app/api/store/lab-webhook/route.ts:10-15`). The inbound secret also travels as a URL query parameter (`?secret=`), so it lands in access logs.
- Fix: use the lab webhook's `timingSafeEqual` helper everywhere; prefer the header form and deprecate the query parameter.

### L5. Login response timing reveals whether an email is registered
- `src/app/api/auth/login/route.ts:11-14` — when the user does not exist the handler returns immediately; when it exists it pays a scrypt verification. The error message is identical (good), but the timing difference enumerates registered emails.
- Fix: run `verifyPassword` against a dummy hash when the user is missing.

### L6. Dependency risk could not be measured; build lint is disabled
- `npm audit` was attempted and blocked by this sandbox's registry policy (403 from the egress proxy), so no CVE verdict is claimed for any package. From `package.json` alone: `next 14.2.33`, `react 18.3.1`, `sharp 0.33.5`, `prisma 5.22.0`, `jszip 3.10.1` — run `npm audit` and enable Dependabot on the repo to get real data.
- `next.config.mjs` sets `eslint: { ignoreDuringBuilds: true }`, so lint findings never gate a build.
- Fix: run the audit where the registry is reachable, pin/upgrade per its output, and re-enable lint in builds.

### L7. Any `image/*` MIME is accepted as an image upload, including SVG
- `src/lib/media.ts:21-29` — `mediaTypeFor` returns `"IMAGE"` for any `image/*` MIME regardless of extension, so an SVG (script-capable markup) can be stored as a photo original. Mitigations already present: renditions are re-encoded JPEG, and `contentTypeFor` has no SVG entry (`src/lib/media.ts:107-117`), so `/media` serves it as `application/octet-stream`. Residual risk is content confusion and any future serving path that trusts the stored type.
- Fix: allowlist image extensions/MIMEs explicitly (jpeg, png, gif, webp, avif, tiff) and reject SVG originals, or sanitize SVG on ingest.

---

## Surfaces checked and found sound (one line each)

- Tenant isolation on dashboard API routes: spot-checked photos, sets, folders, invoices, contracts, editor, store orders, and the v1 token API — queries consistently scope by `userId` via `findFirst` (e.g. `src/app/api/photos/[id]/route.ts:9`, `src/app/api/v1/collections/[id]/photos/route.ts:25`).
- Access-group admin routes enforce ownership through `ownedCollection()` (`src/app/api/collections/[id]/access-groups/shared.ts:9-13`).
- Direct-to-B2 upload keys are confined to the owner's collection prefix and validated on every action (`src/app/api/collections/[id]/photos/direct/route.ts:33-40, 80-82`).
- Password hashing is scrypt with per-user salt and `timingSafeEqual` verification (`src/lib/auth.ts:8-20`).
- Stripe webhook signature verification is correct: HMAC over `t.payload`, 300 s tolerance, timing-safe compare (`src/lib/processors.ts:145-159`); lab webhook uses a timing-safe bearer check; cron and inbound routes fail closed (503) when their secret is unset.
- Account data export explicitly excludes password hashes and access tokens (`src/lib/account-export.ts:14`).
- Token entropy is adequate where generated in code: quick-share `randomBytes(10)` (`src/app/api/collections/[id]/quick-share/route.ts:23`), team invites `randomBytes(24)` (`src/lib/team-invite.ts:18`), download jobs `randomBytes(16)` with expiry enforced (`src/app/api/download/job/[token]/route.ts:13`); API tokens reject team-login rows (`src/lib/api-token.ts:23-26`).
- Gallery checkout prices every line server-side from the assigned price sheet (`src/app/api/gallery/[slug]/checkout/route.ts:52-93, 156-164`) — no client-supplied prices.
- No Prisma raw queries (`$queryRaw`/`$executeRaw`/unsafe variants) anywhere in `src/` or `prisma/`; the only `dangerouslySetInnerHTML` is the site owner's own theme CSS (`src/components/doc-theme-head.tsx:9`).
- `/api/site/tls-ask` approves certificates only for existing subdomains and VERIFIED custom domains (`src/app/api/site/tls-ask/route.ts:15-27`).
- No hardcoded credentials in `src/`; all secrets come from env vars, and no `.env` file is present in the tree.
- The RAW-preview heal path added today (`/api/preview`, `/api/wm` calling `ensureRawPreview`) does not widen access by itself — its problem is the missing access checks in H1, not the heal.

---

## Fix order

1. **C1** — stop shipping original URLs in the gallery payload; gate `/media` presigning by entitlement.
2. **H1** — apply gallery access rules (status, password, private, exclusive sets) in `/api/preview` and `/api/wm`.
3. **H2** — env-gate the seed, remove it from the production start chain, rotate demo credentials/tokens.
4. **H4 + H5** — close the free plan switch and mock-PAID paths before any real client money flows through the store/booking features.
5. **H3** — rate-limit login, unlock, and download-PIN endpoints; lengthen generated access codes.
6. **H6** — add `permissionError` checks to account/plan/billing routes; sweep remaining money/delete routes.
7. **H7** — verify client emails before trusting them for ownership/client-only access.
8. **M1 + M2** — fail closed without `SESSION_SECRET`; hash gallery passwords, PINs, and codes at rest.
9. **M3** — make storage errors visible (log status in `headSize` et al.; distinguish 404 in finalize).
10. **M4–M10, then L1–L7** — in listed order as capacity allows.

# Fix batch 2026-11-20: result

**Short version:** all 9 items are built and pass their smoke checks. Eight are fully built. Item 9 (gallery languages) is built with one named gap. The final `npm run build` is green, and the work is committed as **`1aa2604`**. **It is NOT pushed and NOT deployed.** This machine has no GitHub credentials for the private repo, so pixelset.onrender.com still runs the previous build.

## Per item

| # | Item | Status | Evidence / notes |
|---|---|---|---|
| 1 | Email campaigns | BUILT | Studio Manager, Email campaigns (`/studio/campaigns`). The builder has a name, a type (print sale, mini session, review request or custom, with starter copy), a subject and a message with `{name}` / `{business}` fields. Recipients can be gallery marketing opt ins, studio contacts, or one collection's registrations, deduplicated, with a live count. Sends go through the existing mailer: Resend when it is connected, otherwise an honest "logged only" record. There is a log per recipient. Every send is metered against `campaignAllowance()` at send time, and a send that would go over quota is refused before anything goes out, with the allowance named. Failed sends no longer count toward the quota. Smoke: 11 checks, including the refusal on the Free tier. |
| 2 | Help centre | BUILT | `/help` has 19 guides across Getting started, Client Gallery, Website, Studio Manager, Store, Photo Editor and Account. Each is written from a real feature, has steps and links into the dashboard, and is searchable with product filters. It is linked from the sidebar and the dashboard home. Smoke: 6 checks. |
| 3 | Support chat bubble | BUILT | Every dashboard page has a Support bubble with a message form. The form says replies come by email. Messages are stored in the app (new `SupportMessage` table) and show in `/support-inbox`, where the owner can reply by email, close or reopen. No external service. **Owner action:** set `SUPPORT_INBOX_EMAILS` on Render to your login email. Until then the inbox belongs to `demo@pixelset.app`. Smoke: 7 checks, including a 404 for other accounts. |
| 4 | Product switcher | BUILT (already existed) | Shipped in commit 31952b4 (`src/app/(dashboard)/nav.tsx`). No code change was needed. A smoke check now confirms the switcher and the per-product navigation on Client Gallery, Website, Studio Manager and Store. |
| 5 | Document branding | BUILT | Contracts (`/sign`), invoices (`/pay`) and quotes (`/quote`) take the website palette and font theme, including font-library picks and uploaded fonts (`src/lib/doc-theme.ts`). The brand colour and heading font still win when they are set. Print stays black on white. Smoke: 4 checks. Screenshots with the Noir and Sage palettes were checked by eye, and a low-contrast label on the Modern invoice header was found and fixed. |
| 6 | Mobile download guidance | BUILT | The download dialog shows numbered steps for the visitor's device: iPhone (Save to Photos, or touch and hold; ZIP via Files) or Android Chrome (Save to Gallery, or touch and hold, then Download image; ZIP via Files, Extract). The other device's steps are one tap away, and desktop visitors get a disclosure. Browser smoke used iPhone 13 and Pixel 7 emulation in headless Chromium. Not tried on a physical phone. |
| 7 | Video timecode comments | BUILT | In the lightbox, a comment on a video can be pinned to the current time (`Comment.timecodeSec`). The timecode chip seeks the video. Comments show in the gallery and in Activities ("Comment on clip at 0:03"). The server rejects timecodes past the end of the video and timecodes on photos. Smoke: 6 API checks and 3 browser checks (post, chip shows 0:05, click seeks to about 5s). |
| 8 | Preview renditions + quality | BUILT | Each upload generates 640, 1024 and 2048 px renditions in the background (on all three upload paths), at the account's quality setting and capped by its preview size. Grids use 640 (1024 for large thumbnails) and the lightbox uses the large rendition. The preview route reports `X-Preview-Cache`. Smoke: 11 checks, including exact widths, cache hits, the quality setting applying, and the original staying byte-identical. |
| 9 | Gallery multi-language | BUILT, with one gap (accounting row: PARTIAL) | Collections have a language: EN, ES, FR, DE, NL, ZH-Hans, PT, SV. Older "zh" values are read as ZH-Hans, and unknown values are not stored. All public gallery interface strings are translated in all 8 languages (`src/lib/gallery-i18n.ts`): navigation, cover, lightbox, comments, favorites, download dialog and steps, identify, exclusive and access-code dialogs, and the password, registration, pre-release, draft and expired pages. The page carries a `lang` tag and dates are localised. User content is never translated. **Gap:** the store cart and checkout dialogs inside the gallery, and error messages returned by the server (e.g. wrong PIN), are still English. Smoke: 21 checks plus a French gallery on an emulated iPhone. |
| stretch | Dashboard language switching | NOT ATTEMPTED | The brief allowed it only if everything above was green. Item 9 still has its gap, so I did not start it. |

## Books (FEATURE-ACCOUNTING.md)

- **Six 5f7b7a9 features:** each was verified by running it in the smoke suite (`books`), not only by reading code.
  - Folder share link: BUILT.
  - Preset auto-password: BUILT. Two galleries got two different passwords.
  - Multi-gallery bulk edit: BUILT.
  - Send-as-download from favorites: BUILT.
  - Team member logins: BUILT. An invited member accepted and signed in.
  - **CSV volume import: PARTIAL, not BUILT.** It creates the galleries, but the CSV has no client email column, so it does not "assign clients" as the row says.
- **Rows this batch built:** 17 rows changed in total: 9 NOT BUILT → BUILT, 2 NOT BUILT → PARTIAL, 6 PARTIAL → BUILT.
- **Summary counts:** 335/16/14 → **350 BUILT / 12 PARTIAL / 3 NOT BUILT** (365 rows, recounted from the table). The short list of real gaps was rewritten to match.

## Gates

- **Build:** `npm run build` ran under `flock /tmp/pixelset-build.lock` after every item. All green, including the final run (157 pages).
- **Smoke:** `scripts/smoke-server.sh` (78 PASS, 0 FAIL) and `BROWSER=1 scripts/smoke-server.sh` (11 PASS, 0 FAIL). Both run against the production build using a fresh local DB (`prisma/fixbatch.db`, gitignored). The repo's existing `prisma/pixelset.db` was stale against the schema, so I left it untouched.
- **Rules:**
  - Design language unchanged: existing classes and tokens only.
  - No payments or Prodigi work.
  - No em dashes in any new user-facing copy (checked by smoke). Em dashes in seeded demo content predate this batch.
  - No `npm install` was needed.

## Commit / deploy

- **Commit:** `1aa2604`, on top of `fa211ef`. Session logs and the stale local `prisma/pixelset.db` were deliberately not committed. This result file is not committed either.
- **Push: BLOCKED.**
  - `git push origin main` → `fatal: could not read Username for 'https://github.com'`. No credential helper, and `gh` is not logged in.
  - SSH to github.com is reset by the sandbox proxy (198.19.0.1:3128).
  - The repo is private, so even an anonymous `ls-remote` fails.
  - The local tracking ref shows `origin/main` at `e3c6b9b`. So `fa211ef` (Backblaze B2) may also be unpushed. The next push will carry both commits.
- **Deploy: NOT TRIGGERED.** pixelset.onrender.com is up on the previous build:
  - `/login` 200.
  - `/g/emma-james-wedding` 200 (password gate, title "Emma & James — Wedding").
  - `/api/campaigns` and `/api/support` 404, which confirms the new code is not live.
- **To finish:** from a machine with GitHub access, run `git push origin main` in this repo. Render auto-deploys. `npm start` runs `prisma db push`, which applies the two additive schema changes (`Comment.timecodeSec` and the `SupportMessage` table). Then set `SUPPORT_INBOX_EMAILS`. Once the deploy is up, `/api/campaigns` should return 401 instead of 404.

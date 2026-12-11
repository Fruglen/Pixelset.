# Build pack 2026-11-20: result

**Short version:** all four items are built. Items 1, 2 and 4 are BUILT. Item 3 (dashboard languages) is PARTIAL by design, because the brief scoped it to the dashboard chrome and primary screens. The final `npm run build` is green (159 pages). The smoke suite passes (141 PASS, 0 FAIL) and the browser smoke passes (16 PASS, 0 FAIL). The work is committed locally as **`b4877ca`** on top of `1aa2604`. **It is NOT pushed** (push is handled separately, per the brief).

## Per item

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | Gallery store i18n + server messages | BUILT | **Store dialogs:** the buy dialog, cart drawer, checkout and order confirmation inside a public gallery now use the collection language. This covers all 8 languages and 134 new strings in `src/lib/gallery-i18n-store.ts`, merged into `galleryT`. Category names, country names, shipping group labels and payment labels are translated too.<br>**Server messages:** the gallery translates server messages on display with `te()`. Covered: wrong password, wrong download PIN, PIN limit, download refusals, favorite list errors, comment errors, cart errors, coupon and gift card errors, and tax labels. The API still returns English, so the dashboard and logs are unchanged. Names inside messages (list names, access group names, region names) stay as written. Unknown text is shown as sent.<br>**Smoke (11 + 5 browser):** a static scan checks that every literal error in the gallery APIs, `/api/download` and `store.ts` is recognised (56 messages). A real wrong-PIN response is translated in French. A real wrong password is translated in Spanish and Chinese. A real coupon error from checkout is translated in Portuguese. A Spanish browser run covers the wrong password error, then buy, cart and checkout (with the server coupon error) in Spanish, with no English store text left. |
| 2 | CSV import client email column | BUILT | **New columns:** `clientEmail` (also read as `email` or `client`) and `clientName`. Each row is assigned to a Studio contact. An existing contact is matched by email, ignoring case, and promoted to CLIENT. Otherwise a new CLIENT contact is created with source IMPORT.<br>**Schema:** new nullable `Collection.contactId` (additive, SetNull on delete).<br>**Where it shows:** the collection header shows "Client: name" with a link. The contact page lists the assigned galleries. The import dialog documents the new columns and reports the assignments.<br>**Errors and old files:** an invalid email fails only its own row. CSVs without client columns import exactly as before.<br>**Smoke (11):** new contact created once for two rows with the same email; existing contact matched case-insensitively with no duplicate; row without an email left unassigned; header and contact page render; old CSV shape still works. The existing `books` CSV checks still pass. Invites are not sent automatically on import. The existing Share and Publish and Notify flows send them. |
| 3 | Dashboard languages (ES, PT) | PARTIAL (scoped as briefed) | **Pattern:** follows the gallery i18n pattern (`src/lib/dashboard-i18n.ts`, English base, typed ES/PT dictionaries, `t()` with English fallback).<br>**Storage:** uses the `User.locale` field that already existed (auto, en, es, pt), which had no UI. Auto follows the browser's Accept-Language. The language is picked in Settings > Account > Dashboard language (each option is shown in its own language).<br>**Translated:** sidebar, product switcher, top bar, all 29 product sub-navigation labels, dashboard home (stats, recent collections, activity labels, statuses), Settings title and tabs, and the Client Gallery collections screen (header, bulk bar, folders, folder sharing, cards, create dialog, import dialog title and buttons).<br>**Still English:** collection settings and photo pages, Studio Manager, Store and Website pages, the editor, help guide content, the Account form body and the Support bubble. Client galleries keep their own language.<br>**Smoke (19):** dictionary completeness, browser-language resolution, an unsupported language refused, ES and PT home, chrome, collections and settings with no English chrome left on the home page, user content untranslated, Auto with pt-BR vs en-US, galleries unaffected. Screenshots were checked by eye and the design is unchanged. |
| 4 | Lightroom groundwork | BUILT (no .lrplugin, as briefed) | **What I verified, then hardened:**<br>• Only the account Owner can create, rotate or revoke the token. Before this change, a second shooter could rotate it.<br>• Tokens are 32 unbiased base62 characters. GET on the token route reports whether a token is active and never returns it.<br>• The Bearer scheme is matched case-insensitively and whitespace is trimmed. A 401 carries a `WWW-Authenticate: Bearer` challenge. Team-login rows can never authenticate.<br>• New `GET /api/v1/me` connection test.<br>• The upload endpoint processes each file on its own: one failure does not block the others, and temp files are cleaned up on error. Empty files are refused. Limit of 20 files per request (413). Non-multipart bodies get 415. If nothing uploads, the answer is 422. Every file is listed with its photoId or error.<br>**Guide:** "Connect Lightroom Classic with the upload API" in the help centre, linked from Tools. Tools also shows a test-connection command and a Lightroom export action script. The site address is now rendered on the server so the copied script is complete.<br>**Smoke (22):** includes rotate and revoke taking effect immediately, a second shooter getting 403, and a token in the query string being rejected.<br>**Manual end-to-end:** I took the script exactly as the Tools page renders it and ran it against the server. It uploaded 2 files, including one with spaces in its name. Test data was cleaned up afterwards. |

## Smoke results (final run, production build, `prisma/fixbatch.db`)

- **`scripts/smoke-server.sh`: 141 PASS, 0 FAIL.**
  - Previous 78, all still passing.
  - New: storei18n 11, csvclients 11, dashi18n 19, lightroom 22.
- **`BROWSER=1 scripts/smoke-server.sh`: 16 PASS, 0 FAIL.**
  - Previous 11, all still passing.
  - New: storei18n 5.
- The smoke suite was also run after each item: 89 after item 1, 100 after item 2, 119 after item 3, and the final 141 after item 4.

## Rules check

- **Build lock:** every `npm run build` ran under `flock /tmp/pixelset-build.lock`.
- **Dependencies:** no `npm install` (node_modules reused).
- **Design language:** unchanged, existing classes only.
- **Payments and Prodigi:** no payments wiring, no Prodigi work. The checkout's mocked-payment wording is kept word for word in English and translated for the other languages.
- **Em dashes:** none in new user-facing copy. This is checked by smoke for every dictionary and for the guide, and by a diff scan.
- **Schema change:** one additive change, `Collection.contactId`. It was applied to the local smoke DB with `prisma db push`. On deploy, `npm start` runs `prisma db push` and adds it.
- **Accounting:** FEATURE-ACCOUNTING.md was updated.
  - CSV import: PARTIAL → BUILT.
  - Gallery languages: PARTIAL → BUILT.
  - Dashboard languages: NOT BUILT → PARTIAL.
  - Lightroom rows stay NOT BUILT / PARTIAL, with the groundwork noted.
  - Recounted row by row: **352 BUILT / 11 PARTIAL / 2 NOT BUILT** (365 rows).
  - The short list of real gaps was updated to match.

## Commit

- **`b4877ca`**, on top of `1aa2604`. Not pushed.
- Not committed (same as the last batch): session logs, the brief, this result file, and the stale `prisma/pixelset.db`.
- Files uploaded during smoke runs remain under `public/uploads/<collection id>/` for the smoke fixture. Their database rows were removed.

## Named blockers

None for the four items. Open items:
- Dashboard translation of deeper screens. This was out of scope for this pack and is noted in the accounting.
- The Lightroom `.lrplugin` itself. This was excluded by the brief.

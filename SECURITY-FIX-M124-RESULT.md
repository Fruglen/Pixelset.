# GLE-124 result: M3, M6, M7 (uploads and storage)

**Status: written, not run.** No build, type-check, test, or live Backblaze call was run. An attempt to execute the URL guard rules with Node was not approved, so those rules are also unexecuted. Read-only checks only: every call site was searched, and the Node `lookup` types were read. Nothing is committed.

## M3: storage errors reported as upload results

- `src/lib/storage.ts`: new `headObject(key)` returns `found` (with size), `missing` (a real 404), or `unverified` (403 download cap, 5xx, network, or no size returned). `headSize` is now a thin wrapper that returns a number only for `found`.
- `finalizeDirectUpload` (`src/lib/uploads.ts`):
  - `missing` reports that the upload did not reach storage.
  - `unverified` creates no Photo row, does **not** delete the object, and returns `pendingVerification`. The direct route answers 503.
  - The size comparison is now strict. Before, a declared size of 0 skipped it.
- `ingestFile`: a failed B2 write used to keep a local file and report success, and that URL would 404 on the ephemeral disk. It now cleans up and reports failure.
- `link-check.ts` shows "storage check failed" instead of "missing file" when the check itself failed.
- `get*`, `deleteKey`, and `abortMultipart` now log the real HTTP status (404s stay quiet). Their return values are unchanged, except `abortMultipart` now returns a boolean.

## M6: upload size caps and cleanup

**Size cap used:** the existing `uploadLimitBytes` in `src/lib/media.ts`, which matches the advertised `UPLOAD_LIMITS_TEXT`: JPEG/PNG 100 MB, GIF 85 MB, RAW 200 MB, video 4 GB.

Chunk flow (`src/lib/chunk-upload.ts`):
- The cap is checked on every chunk, because a resumed upload may never send index 0.
- Chunk count must match the declared size, and every chunk must be exactly 4 MB except the last, so stored bytes cannot exceed the declared size.
- Each upload id is bound to its owner, collection, and size through a `.meta` file. Another account can no longer write to or list someone else's upload id.
- New limit: 8 GB of unfinished chunk uploads per account (two maximum-size videos). This number is new, chosen by me.

Direct-to-B2 flow (`photos/direct/route.ts`):
- The presigned flow and client are unchanged.
- Part numbers are capped by the file type's limit.
- Before completing, the server lists the real parts and checks each part's size and the total against the declared size. A mismatch aborts the upload. If the listing itself fails, it answers 503 and keeps the parts so the upload can resume.

Cleanup (`src/lib/upload-sweep.ts`):
- Removes chunk folders and `.part` files, and aborts `direct-` multipart uploads, older than 48 hours.
- Runs from the existing `/api/cron/studio` route, and at most hourly when a new upload starts, because that cron is optional.

## M7: SSRF

New `src/lib/safe-fetch.ts`, no new dependencies:
- HTTPS on port 443 only, no embedded credentials, no localhost or `.local`/`.internal` names.
- Blocks private, loopback, link-local (including the 169.254.169.254 metadata address), CGNAT, reserved, and multicast IPv4. IPv6 is allow-listed to global unicast, which also rejects IPv4-mapped addresses.
- The address check runs inside the socket's DNS lookup, so the checked IP is the IP connected to (no DNS rebinding).
- Redirects are followed manually, at most 5, and each hop is fully re-validated.
- Limits: 100 MB and 30 seconds by default. Picflow gallery pages: 10 MB and 20 seconds.

Applied at add time in the add-by-URL and Picflow routes, and at fetch time in `photo-analysis`, `watermark` (which covers previews and ZIPs), app icon, editor photo, AI tools, and both store download routes.

## Deliberately left

- **`src/lib/link-check.ts` and `src/app/api/website/ai-alt/route.ts` still fetch user-supplied website URLs without the guard.** They are the same class of SSRF but are website features, outside add-by-URL. Recommend a follow-up ticket; `safeFetch` can be reused.
- **A single presigned part's byte size is not enforced by B2 at PUT time.** Signing the length could break the working direct flow and cannot be tested here. Oversized parts can never complete and are aborted within 48 hours, but they occupy the bucket until then.
- **An `unverified` object stays in the bucket with no Photo row** if the user never retries. Deleting it risks removing a good file.
- `account-export.ts` still lists an unverifiable file as "missing on disk". This does not affect uploads.

## Check before deploying

1. **Existing `http://` external photos will stop rendering through server previews**, because the ticket requires https only. The production database was not checked. Count them first:
   `SELECT count(*) FROM "Photo" WHERE "isExternal" AND url LIKE 'http://%';`
2. Run the build and type-check.
3. Test on staging: one direct upload, a resume, a RAW upload with preview, an external https photo, and add-by-URL with `https://169.254.169.254/` (must be rejected).
4. Confirm the sweep's `ListMultipartUploads` paging works against real B2.
5. Do not test external fetches in this sandbox. Its DNS has returned 198.18.x.x addresses, which the guard correctly blocks.

## Files changed

New: `src/lib/safe-fetch.ts`, `src/lib/upload-sweep.ts`

Modified:
- `src/lib/storage.ts`, `uploads.ts`, `chunk-upload.ts`, `link-check.ts`, `photo-analysis.ts`, `watermark.ts`
- `src/app/api/collections/[id]/photos/route.ts`, `photos/chunk/route.ts`, `photos/direct/route.ts`, `picflow/route.ts`
- `src/app/api/cron/studio/route.ts`, `app-icon/[slug]/route.ts`, `editor/photo/[id]/route.ts`, `editor/ai-tools/route.ts`, `store/download/[token]/route.ts`, `store/download/[token]/bundle/route.ts`

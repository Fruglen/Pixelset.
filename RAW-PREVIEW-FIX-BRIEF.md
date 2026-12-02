# Pixora RAW preview fix — build brief (2026-11-22)

## The bug (verified by reading the code)
RAW uploads (CR2, CR3, NEF, ARW, DNG, RAF, ORF, RW2) usually end up with an
EMPTY `posterUrl`, so galleries show a grey "RAW" badge tile instead of the
photo — the main image never loads. Cause: both upload paths generate the
preview by running the RAW file through sharp/libvips
(`makeRawPreview` in `src/lib/media.ts`, and an inline sharp call in
`finalizeDirectUpload` in `src/lib/uploads.ts`). libvips can only decode a
few TIFF-based RAW containers (some DNG). For Canon/Nikon/Sony/Fuji/Olympus/
Panasonic RAW it throws, `posterUrl` stays "", no renditions are warmed, and
the photo is excluded from the editor and AI tools.

## The better fix
Every camera RAW file embeds one or more JPEG previews inside it (that is
how the camera's back screen shows the photo instantly). Extract the largest
embedded JPEG instead of trying to decode the RAW sensor data. Pure Node,
no new dependencies, no external binaries (the host may not have exiftool or
perl, so do NOT depend on them).

### 1. NEW FILE `src/lib/raw-preview.ts`
Export:
- `makeRawPreviewFromFile(filePath: string, previewPath: string): Promise<{ width: number; height: number } | null>`
  Behaviour:
  a. Stream-scan the file in chunks (never load the whole file into memory;
     files can be 200 MB) collecting JPEG candidate spans: a span starts at
     a JPEG SOI marker (bytes FF D8 FF) and ends at the LAST EOI marker
     (FF D9) that occurs before the next SOI (or EOF). Keep spans with
     length >= 4096 bytes. Track byte offsets only.
  b. Sort candidate spans by length descending; try at most 6. For each,
     ranged-read just that span and validate with sharp metadata
     (format must be "jpeg", width/height sane). Prefer the first span
     whose long edge is >= 1024 px; otherwise the largest decodable span
     with long edge >= 320; otherwise the largest decodable span at all.
  c. Write the winner to `previewPath` via sharp: `.rotate()` (bake EXIF
     orientation), resize to fit inside 2560x2560 without enlargement,
     JPEG quality 88 mozjpeg. Write to a temp file in the same directory
     then rename into place. Return the output width/height.
  d. Fallback when no span validates: try decoding the file itself with
     sharp (today's DNG behaviour) with the same output settings.
  e. Return null when everything fails (caller keeps the badge tile).
- `ensureRawPreview(photo: { id: string; url: string; isExternal: boolean; collectionId: string }): Promise<string>`
  Heal-on-view for RAW photos already stored with an empty posterUrl:
  - Return "" for external photos or when the original cannot be resolved.
  - Resolve the original to a temp file: stored URL (`isStoredUrl`) ->
    `keyFromStoredUrl` + `getToFile` from `./storage`; a `/uploads/...`
    URL -> the file under `public/` on disk (copy or use in place read-only;
    do not modify the original).
  - Run `makeRawPreviewFromFile` into a temp preview file.
  - Store the preview next to the original exactly like the upload paths do:
    stored: key = original key with extension replaced by `-preview.jpg`,
    `putFile`, posterUrl = `storedUrlFor(key)`; local: write into
    `public/uploads/<collectionId>/` with the same `-preview.jpg` naming and
    posterUrl = `/uploads/<collectionId>/<name>`.
  - Update the Photo row (`posterUrl`, `width`, `height`) via `./db`, then
    `void warmRenditions(photo.id)` from `./previews`. Clean up temp files.
  - Never throw; on any failure return "".

### 2. `src/lib/media.ts`
- Replace the body of `makeRawPreview` so it delegates: write the buffer to
  a temp file if needed OR simply re-export the new path-based function and
  keep `makeRawPreview` as a thin wrapper (buffer -> temp file -> extract ->
  cleanup) so any other caller keeps working. Update the stale comment that
  says previews "usually" fail — extraction from embedded JPEGs is the
  primary path now, sharp decode is the fallback.

### 3. `src/lib/uploads.ts`
- `ingestFile` RAW branch: stop reading the whole file into a Buffer
  (`await readFile(storedPath)`); call `makeRawPreviewFromFile(storedPath,
  path.join(dir, previewStored))` and use its returned dimensions.
- `finalizeDirectUpload` RAW branch: replace the inline sharp block with
  `makeRawPreviewFromFile(tmpRaw, tmpPreview)` and its returned dimensions;
  keep the existing preview-key upload behaviour.

### 4. Heal on view — two routes
- `src/app/api/preview/[photoId]/route.ts`: when the photo is RAW and
  `posterUrl` is empty, call `ensureRawPreview(photo)` first and use its
  result as `src` (re-read or reuse the returned value). Keep all existing
  behaviour otherwise.
- `src/app/api/wm/[photoId]/route.ts`: same one-spot change (RAW + empty
  posterUrl -> heal, then use the result as `src`).

### 5. Display fallback so grids/lightboxes show the image before healing
In the serialized photo objects, when a RAW photo has an empty posterUrl,
substitute the preview route as the display posterUrl (display layer only,
never written to the DB):
- `src/app/g/[slug]/page.tsx`: in BOTH photo maps (the sets map and the
  cover-photo fallback object): `posterUrl: p.posterUrl || (p.mediaType ===
  "RAW" ? \`/api/preview/${p.id}?w=1024\` : p.posterUrl)`.
- `src/app/(dashboard)/collections/[id]/page.tsx`: same substitution in its
  photos map with `w=640`.

### Rules
- Do NOT touch `src/app/(dashboard)/collections/collections-client.tsx`
  (a separate verified fix is already in that file).
- No new npm dependencies. No schema changes. No em dashes in code comments
  you write (use commas or periods).
- Keep changes surgical: only the files above.

### Verify before you finish (report exactly what you ran and its output)
1. Unit-test the extractor with fixtures you create in /tmp:
   - a synthetic ".CR2": junk bytes + a real 2400x1600 JPEG made with sharp
     + junk + a small 320x240 JPEG + junk. Extractor must choose the
     2400x1600 image and write a valid JPEG preview with those dimensions.
   - a plain text file -> must return null.
   - a normal JPEG file -> must return a valid preview (its own span).
   Run the test with the repo's tooling (for example `npx tsx` if available,
   or compile the single module); state what you used.
2. `npm run build` must exit 0.
3. Heal-path end-to-end: run the built app locally against the scratch
   Postgres database `pixora_migration_test` (it already exists locally;
   DATABASE_URL=postgresql://... use the same local scratch setup as prior
   sessions, do NOT touch the `openreply` database). Insert or reuse a RAW
   Photo row with posterUrl = "" whose url points at your synthetic CR2
   fixture placed as a local `/uploads/...` file in a demo collection, then
   `GET /api/preview/<id>?w=1024` must return 200 image/jpeg, and the Photo
   row's posterUrl must afterwards be non-empty. Take one screenshot of the
   dashboard collection page showing that RAW photo's image rendering
   (not the badge tile) and save screenshots + logs in the repo root area
   you use for results.
4. Write `RAW-PREVIEW-FIX-RESULT.md` in the repo root: files changed, test
   outputs, build result, heal-test evidence, and any limits you found.
5. Do NOT push to GitHub and do NOT deploy. Leave the working tree ready.

## Refinements from the design pass (2026-11-22, a prior run that could not write files)
1. Candidate merging: a preview JPEG usually contains its own small EXIF
   thumbnail, whose EOI marker appears before the preview's own EOI. In
   addition to each plain span, also offer each candidate merged with the
   following span, so the main image is not cut in two at the thumbnail's
   end marker.
2. CR2 (and some other) sensor data is stored as lossless JPEG tiles that
   also begin with the SOI marker and would be the largest candidates in
   the file. Skip them cheaply BEFORE any decode attempt: parse the frame
   header marker after the SOI; lossless JPEG uses SOF3 (0xFFC3), which
   libjpeg cannot decode. Only attempt sharp validation on candidates
   whose frame header is a decodable type (SOF0/SOF1/SOF2).
3. `ensureRawPreview` must resolve stored originals in the same order as
   `readStoredBytes` in `src/lib/storage.ts`: local disk under `public/`
   first, then B2.

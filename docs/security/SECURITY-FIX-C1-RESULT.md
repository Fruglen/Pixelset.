# GLE-115 [SECURITY C1] result

Status: code changed, NOT run. The type checker needed an approval that was not available in this session, and there is no `.env` or database here, so no build, test, or live request was performed. Everything below comes from reading the code. Run `npx tsc --noEmit` and the checks at the end before deploying.

## Files changed
- `src/lib/media-access.ts` (new): `canReadMediaKey`, the entitlement decision for `/media`.
- `src/lib/gallery-auth.ts`: new shared `galleryGate` (draft, expired, prerelease, password, email).
- `src/app/media/[...path]/route.ts`: checks entitlement before presigning or reading a file. Denied or errored checks return 403. The local-file response is now `private`.
- `src/app/g/[slug]/page.tsx`: non-owners get rendition URLs only. Uses `galleryGate`.
- `src/app/g/[slug]/gallery-view.tsx`: shows the poster when a visitor has no video URL, and hides the video time pin for them.
- `src/app/api/preview/[photoId]/route.ts`: one change, the GIF redirect keeps the Quick Share token. H1 is not addressed.
- `src/components/site/blocks.tsx`: public website gallery blocks used the original URL, the same leak as C1. They now use renditions.

## The access rule
1. Photo files: the signed-in owner (including team logins, which resolve to the owner) gets everything.
2. A visitor gets only files the gallery displays: a video poster, a RAW preview, or an unwatermarked GIF. The photo must not be private, must pass exclusive-set and access-group rules, and the collection must be PUBLISHED with no unmet gate, or the request must carry a valid Quick Share token that includes that photo.
3. A visitor never gets an original through `/media`, even with a valid gallery cookie. This is stricter than the ticket on purpose: poster keys reveal the original's key, so allowing cookie holders would let them bypass download limits.
4. Inbox attachments: only the account that owns that inbox.
5. Other files in a collection's folder: the owner, or a visitor who may view the gallery if the file is that collection's cover or music.
6. Website media, fonts, and brand logos: public, only when the key is in a brand or site folder and matches a stored record.
7. Anything else: any signed-in session. Otherwise 403.

Rule 6 departs from the ticket's "brand assets require a session", because that would remove logos, images, and fonts from every public website and gallery. Rule 5 checks the folder because owners can type any value into the music URL, which could otherwise expose another account's file.

## Behaviour changes and known breakage (decisions needed)
1. **Visitors can no longer play videos.** No video rendition exists, so they see the poster only. A video cover also becomes its poster. Fixing this needs a transcoded preview rendition.
2. **Emailed message attachments will 403 for clients.** `api/studio/messages/send` emails `/media/uploads/inbox/...` links to recipients who have no session, including links already sent. This follows the ticket's rule but breaks that feature. It needs signed attachment links.
3. **Invoice featured photos can break.** `/pay/[token]` renders `featuredPhotoUrl` directly, so a value pointing at a Photo original will 403 for the client.
4. **Covers of gated galleries on website listings will 403.** An uploaded cover on a password or email gated gallery no longer loads for logged-out visitors in the gallery finder block.
5. **SCHEDULED collections:** the gallery page still opens them, but `/media` requires PUBLISHED, so their posters and GIFs will not load for visitors.

## Remaining exposure, not fixed
- Legacy `/uploads/...` files in `public/` are served statically by Next and never reach this check. That includes uploads where the B2 write failed and fell back to local storage.
- Presigned URLs already issued stay valid for up to 1 hour.
- `/api/preview` and `/api/wm` still have no access checks (H1), so renditions of protected photos remain reachable by photo ID.
- Rule 7 allows any registered account to read unclassified keys, such as `uploads/watermarks/`, if it knows the key.

## Checks to run before deploying
- `npx tsc --noEmit` and `npm run build`.
- Logged out: a `/media/<original key>` URL returns 403, and the gallery page source contains no original key.
- Public gallery: images, GIFs, video posters, and cover render.
- Password gallery: posters 403 before unlock and load after.
- Quick Share link on a gated gallery renders.
- Owner dashboard media and video playback load.
- A public website shows its logo, images, fonts, and gallery blocks.
- The download route still works.

## Refinement

Status: code changed, NOT run. No type check, build, or live request was performed in this session. Everything below comes from reading the code. This section replaces rule 3 for videos, and resolves items 1 (playback only) and 5 under "Behaviour changes".

### What changed
- `src/lib/media-access.ts`, `visitorMayLoad`: a video original is now a file a visitor may load. It goes through the same checks as a poster: not private, exclusive-set rule, access-group rule, then a valid Quick Share token that includes that photo or a clear `galleryGate`. The new condition requires `mediaType === "VIDEO"`, so image, GIF, and RAW originals are as locked as before.
- `src/lib/media-access.ts`, both visitor paths (photos, and collection cover/music): removed the `status === "PUBLISHED"` requirement. `galleryGate` alone now decides, which is the same call the gallery page makes.
- `src/app/g/[slug]/page.tsx`: new `entitledVideoUrl`, used only in the set mapping, after the exclusive-set, access-group, private, and Quick Share filters. Quick Share visitors get `?qs=<token>` on the URL so `/media` can authorize them.
- `visitorUrl` still returns an empty string for videos. The cover fallback loads its photo outside the set filters, so it must not receive a video URL. A visitor's video cover therefore stays its poster image.
- `gallery-view.tsx` needed no change: it already plays a video whenever `url` is present, and the time pin returns with it. Its two "original video URL is owner only" comments are now out of date and were left alone to keep this change in scope.

### Status decision
Visitors are blocked on DRAFT, PRERELEASE, and expired collections, and allowed otherwise, on both the page and `/media`. Quick Share bypasses the gate on both. The code has no SCHEDULED collection status: the collection API accepts only DRAFT, PRERELEASE, and PUBLISHED, and SCHEDULED appears only on invites. A row holding SCHEDULED or any other value is now open on both surfaces, matching the page.

### Remaining concerns
1. **Playback exposes the full video file.** No video rendition exists, so anyone entitled to watch can save the original, even when `videoDownloadEnabled` is off, and without using a download cap or access-group download right. The video watermark is a page overlay and is not in the file. Closing this needs a transcoded, watermarked playback rendition.
2. **Revocation lags.** A presigned video URL stays valid for up to 1 hour, and the `/media` redirect may be cached by the browser for 5 minutes, so a visitor can keep streaming briefly after a gallery is locked or a photo is made private.
3. **Local mode has no Range support.** Without B2, `/media` streams the whole file and ignores Range requests, so seeking may fail and Safari may not play the video. With B2, the redirect goes to storage, which is expected to handle Range. This was not tested.

### Additional checks before deploying
- `npx tsc --noEmit` and `npm run build`.
- Logged out on a public gallery: a video plays and seeks, including in Safari.
- Password gallery: the video URL returns 403 before unlock and plays after.
- Private video, locked exclusive set, and a set outside the visitor's access group: the video URL returns 403.
- Quick Share: an included video plays. The same token on a video not in the share returns 403.
- Logged out: an image, GIF on a watermarked gallery, and RAW original URL all still return 403.
- A collection with a video cover the visitor cannot access: the page source does not contain that video's URL.

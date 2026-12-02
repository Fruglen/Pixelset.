# GLE-116 [SECURITY H1] result

Status: code changed, NOT run. No type check, build, or live request was performed in this session. Everything below comes from reading the code. Nothing was committed. Run `npx tsc --noEmit`, `npm run build`, and the checks at the end before deploying.

## Files changed
- `src/lib/media-access.ts`: the visitor half of the C1 decision is now `visitorMayViewPhoto`, used by both `/media` and the rendition routes. New `canViewPhotoRendition` (owner or visitor, any error denies) and `isFullyPublicPhoto` (cache decision). The C1 `/media` rules are unchanged: its file-type checks still run first, then the same checks in the same order.
- `src/app/api/preview/[photoId]/route.ts`: access check before any rendering, RAW healing, or redirect. Conditional cache header. Quick Share token survives the redirect to `/api/wm`.
- `src/app/api/wm/[photoId]/route.ts`: same access check. Gated photos are `private, no-store`.
- `src/app/g/[slug]/page.tsx`: Quick Share token added to watermarked, RAW, and cover rendition URLs. A visitor's cover must now be a photo they may view.
- `src/app/g/[slug]/gallery-view.tsx`: keeps the Quick Share token on the `/api/wm` URLs it builds.

The two gallery files had to change because Quick Share visitors have no cookie. Without the token on these URLs, their watermarked and RAW photos would stop loading.

## The rule
A preview or watermarked image is served only when one of these is true:
1. The requester is the signed-in owner, including team logins that resolve to the owner.
2. The requester is a visitor, the photo is not private, the exclusive-set and access-group rules allow them, and either:
   - they have a valid Quick Share token for this collection that includes this photo, or
   - `galleryGate` is clear (not draft, prerelease, or expired, and any password or email gate is satisfied by the access cookie).

Everything else gets the same 404 as a missing photo, so a response does not reveal whether a photo ID exists.

Caching: `public, max-age=86400` remains only on `/api/preview` for a fully public photo. That means a PUBLISHED collection with no expiry, password, email gate, or access groups, and a photo that is neither private nor in an exclusive set. All other previews are `private, no-store`. `/api/wm` keeps `private, max-age=600` for fully public photos and is `private, no-store` otherwise.

## Edge cases
- RAW heal-on-view still runs for entitled viewers. It now runs after the check, so a denied request cannot trigger the work.
- Quick Share follows the page: it bypasses the gallery gate, but not the private, exclusive-set, or access-group rules.
- Cover set to a photo the visitor cannot view: they now see the first photo they can view. The owner still sees the chosen cover.
- GIFs still redirect to `/media`, which makes its own C1 decision.

## Behaviour changes and decisions needed
1. **Website "gallery finder" covers will break for gated galleries.** This block deliberately lists password, email-gated, and optionally prerelease galleries. A cover taken from a gallery photo now fails to load for logged-out visitors. An uploaded cover has the same problem from C1. Decide whether these listings should show a placeholder or whether the photographer should pick a public cover.
2. **Website "collection embed" blocks will show broken images for non-public galleries.** The block has no status or gate filter, so an embed of a draft, prerelease, expired, password, or email-gated gallery previously exposed its photos. Those images now fail. The block should hide itself in that case.
3. **Gallery homepage (`/gh/<slug>`) covers.** A watermarked cover from a password or email-gated gallery now fails. Separately, its non-watermarked covers use `first.url`, the original, which `/media` has refused for visitors since C1. That page needs a rendition URL. It was left alone as outside H1.

## Remaining exposure, not fixed
- Copies already stored under the old `public, max-age=86400` header can live in browsers or any CDN for up to a day. Purge the CDN at deploy if one is in front of the app.
- A fully public photo's cached copy can outlive a later change to private or gated, for up to a day in a shared cache.
- The gates are only as strong as the access cookie and email check: forgeable if `SESSION_SECRET` is unset (M1), and email identity is self-asserted (H7).

## Checks to run before deploying
- `npx tsc --noEmit` and `npm run build`.
- Logged out, both routes return 404 for a photo in: a draft, a prerelease, an expired gallery, a locked password gallery, an email-gated gallery, a locked exclusive set, a set outside the viewer's access group, and a private photo.
- Password gallery: renditions load after unlock.
- Owner and team login: dashboard thumbnails, private photos, and RAW previews load.
- Quick Share on a gated gallery: plain, watermarked, and RAW photos load. The same token on a photo outside the share returns 404.
- A RAW photo with an empty poster heals when an entitled viewer opens it.
- Response headers: `public` on a fully public photo, `private, no-store` on a password gallery photo.
- Public gallery with a private or exclusive cover photo: the hero shows a viewable photo.

# SECURITY FIX H7 (GLE-122): verify gallery client emails

**Status: code written, NOT run. Needs a build and the manual test below before it ships.**

## Not verified

- No build, typecheck, or runtime test was run (not possible in this session). Everything was written from reading the code.
- No real code email was sent. Delivery through Resend, spam placement, and the dialogs on a phone are untested.
- Static checks that passed: every `writeGalleryAccess` call spreads existing access or uses a helper, the only `GalleryAccess` literal has the new fields, all 8 languages have the new strings, and no old `clientEmail` ownership comparison remains in the gallery or download routes.
- The translations were written by the model and have not been reviewed by native speakers.

## The flow

1. A visitor types any email. This works exactly as before for viewing and comments.
2. The server decides whether that email carries ownership: it is a **named client** (an exclusive set's client email, or an invited address), or it **owns favorite lists this browser did not create**.
3. If not, the visitor never sees a code.
4. If so, the visitor keeps browsing but gets no ownership until they confirm. A code is emailed on request.
5. The code is 8 characters, lasts 10 minutes, works once, and only works in the browser that requested it.
6. On success the access cookie gets a verified mark tied to this collection and this email. It lasts as long as the existing gallery cookie (90 days, renewed when rewritten).

No schema change and no new dependency. The challenge lives in a signed `gv_<collectionId>` cookie that holds an HMAC of the code, never the code. Its signature is domain-separated, so it cannot be replayed as an access cookie.

Rate limits (GLE-118 limiter): code confirmation per IP + gallery + email; sending per IP + gallery and per recipient address, 10 per 15 minutes each.

## Decisions that now require verification

| Decision | Before | Now |
|---|---|---|
| See a favorite list | Typed email | Verified, or list created in this browser |
| Toggle, note, or submit a list | Typed email | Same |
| Download a list ZIP | Typed email | Same |
| Create a list under an email that is a named client or has other lists | Typed email | Verified |
| Client-only downloads when the gallery has named clients | Any typed email | Verified named client, or a photographer-issued credential |

Password, access-group, exclusive-set, and PIN unlocks are unchanged. A PIN is still required on top wherever one is set.

## What a real client experiences

1. Opens the gallery and enters their email as usual. The photos appear.
2. Sees "Your favorites and downloads are linked to you@example.com" with a **Confirm it's you** button. If they entered their email through the favorites dialog, the code is sent straight away.
3. Gets the email, types the code, and their lists and downloads appear.
4. Is not asked again in that browser for that gallery. A new browser or device asks once.

A guest using a different email never sees any of this and can still create and use their own favorites in their browser.

## Behavior changes to know about

- **Existing clients confirm once.** Current cookies carry no proof, so anyone with existing lists is asked for a code on their next visit.
- **Email service is now required for this path.** Without `RESEND_API_KEY` no code can be sent, so clients with existing lists cannot reach them from a new session. This fails closed with a "contact your photographer" message.
- **Client-only galleries with named clients get stricter.** A registered guest who is not a named client, such as a relative with the PIN, can no longer download unless they hold a group or exclusive-set credential.
- **Client-only galleries with no named clients behave as before** (any email plus PIN), because there is no client identity to protect. If you want these locked too, the photographer needs a way to name the client.

## Known limits

- **New finding, not fixed (out of H7 scope), should get its own ticket:** the access cookie signature does not include the collection ID. A valid `ga_A` cookie value copied into `ga_B` passes signature checks, so someone who unlocked gallery A could carry `pw: true` and unlocked set IDs to gallery B if they know its internal ID. The new verified mark is bound to the collection and is not affected. Passwords are. Fix: include the collection ID in the signed data.
- The prompt reveals that a typed email is a client of this gallery. This follows from the requirement that non-clients never need a code.
- Spent codes and rate limits are in process memory, so they reset on restart and are not shared across instances. A code still expires in 10 minutes.
- Someone can use up a client's 10 sends per 15 minutes, delaying their code. They cannot get the code.
- Comment author names and the free-download cap key still use the typed email. Neither was in this ticket's ownership scope, but someone typing a client's email can comment under it and draw down that email's free cap.
- The code email is in English. The gallery interface strings are translated.

## Files changed

- `src/lib/gallery-auth.ts`: verified mark, owned lists, challenge create/confirm, `ownsFavoriteList`
- `src/lib/gallery-verify.ts` (new): named clients, `needsEmailVerification`
- `src/app/api/gallery/[slug]/unlock/route.ts`: `verify-request` and `verify-confirm` modes, identity change clears ownership
- `src/app/api/gallery/[slug]/favorites/route.ts`
- `src/app/api/gallery/lists/[id]/toggle/route.ts`, `note/route.ts`, `submit/route.ts`
- `src/app/api/download/route.ts`
- `src/app/g/[slug]/page.tsx`, `src/app/g/[slug]/gallery-view.tsx`
- `src/lib/gallery-i18n.ts`: 9 strings in 8 languages

## Manual test before shipping

1. Set an exclusive-set client email and turn on client-only downloads. In a private window, type that email: photos show, lists do not, download asks for a code.
2. Enter a wrong code, then the right one: the lists and download open. Reuse the same code: it fails.
3. Type a different email: no code prompt, no client lists, client-only download refused, own new favorites work.
4. Confirm password, access-group, exclusive-set, and PIN unlocks still work.

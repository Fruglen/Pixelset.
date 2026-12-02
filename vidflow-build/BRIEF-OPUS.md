Build three Vidflow features in this Next.js 14 + Prisma app (Pixelset replica). Work in the existing code patterns. Do NOT push or deploy. Run `npx prisma generate` if you change the schema, and finish with `npm run build` passing.

Context: Photo model has mediaType IMAGE|VIDEO|RAW, durationSec, posterUrl. Public gallery: src/app/g/[slug]/gallery-view.tsx (has a lightbox that plays videos). Photo manager is under src/app/(dashboard)/collections. There is an existing Comment model related to Photo and Collection — inspect it before adding anything.

FEATURE 1 (Linear GLE-143) — Video film-type labels:
- Add `filmType` String @default("") to Photo in prisma/schema.prisma. Allowed values: "" (none), TRAILER, WEDDING_FILM, CEREMONY, HIGHLIGHTS, VERTICAL_TRAILER. Display labels: Trailer, Wedding Film, Ceremony, Highlights, Vertical Trailer.
- Photo manager: for video items, a film-type select in the item detail/edit UI (follow how other per-photo fields like watermarkMode are edited; if bulk edit exists for fields, a bulk set is a bonus, not required). Persist via the existing photo update API (extend it to accept filmType, validating against the allowed list).
- Public gallery: video cards/grid items with a filmType show a small badge with the display label. Also show the label in the lightbox when that video is open.

FEATURE 2 (Linear GLE-144) — Play All:
- Public gallery: when the collection contains 2+ videos, show a "Play All" button near the top of the gallery (and/or in the video area, following existing UI conventions).
- Clicking Play All opens the lightbox in a continuous playlist mode: plays videos in gallery order (set order, then photo order), auto-advances on 'ended', and between items briefly shows a title card (about 1.6s) with the film type label (or "Video") + the item name/filename. Provide prev/next controls and an exit that returns to normal lightbox/grid. Reuse the existing lightbox component where practical instead of duplicating a player.

FEATURE 3 (Linear GLE-146) — Timecode comments on videos:
- In the lightbox video player, a client can add a note pinned to the current playback time: a small "Add note at 0:42" affordance that captures currentTime, a text field, and the commenter's name/email following the existing gallery comment conventions (inspect how gallery comments/registrations identify visitors; respect gallery privacy: password/emailRegistration gates must still apply — reuse existing API guards).
- Store notes: prefer extending the existing Comment model with an optional timecodeSec Float? if that fits its shape; otherwise add a VideoNote model (photoId, collectionId, authorName, authorEmail, timecodeSec, text, createdAt). Notes list under the player for that video, sorted by timecode; clicking a note seeks the video to that time.
- Photo manager: for a video item, show its notes (timecode + author + text) in the item detail UI so the photographer can read them.

General: TypeScript strict-clean, no new dependencies, keep changes minimal and consistent. At the end print a summary of files changed per feature.

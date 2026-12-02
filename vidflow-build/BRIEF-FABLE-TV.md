Build the Vidflow TV viewing experience (Linear GLE-145) in this Next.js 14 + Prisma app (Pixelset replica). Work in existing code patterns. Do NOT push or deploy. Finish with `npm run build` passing.

Context: Public gallery lives at src/app/g/[slug]/ with gallery-view.tsx; Collection model is in prisma/schema.prisma; Collection Settings UI is under src/app/(dashboard)/collections (inspect how other collection settings fields are edited and saved via the collections API). A previous build may have added Photo.filmType (TRAILER/WEDDING_FILM/CEREMONY/HIGHLIGHTS/VERTICAL_TRAILER) and a Play All playlist in the gallery lightbox — inspect gallery-view.tsx and reuse its playlist logic/components if present.

BUILD:
1. Pairing code per collection:
- Add `tvCode` String @default("") to Collection. In Collection Settings, a "Watch on TV" section: shows the current code, a "Generate code" / "Regenerate" button that creates a fresh 6-character unambiguous code (A-Z 2-9, no 0/O/1/I), saved via the existing collection update API. Regenerating invalidates the old code.
- Public gallery page: when tvCode is set, show a "Watch on TV" hint with the code and the /tv path (e.g. "On your TV browser go to <host>/tv and enter code XXXXXX"). Keep it tasteful and small.

2. /tv route (src/app/tv/page.tsx + client component):
- Landing: huge type, a code entry (6 big character boxes or one large input), numeric/letter entry works with keyboard and on-screen focus; submit looks up the collection by code via a new API route (GET /api/tv/[code] or POST) that returns ONLY public-safe data for a PUBLISHED collection: collection name, studio/brand name, cover, and its videos (url, posterUrl, filename, filmType, durationSec, order across sets). Respect collection privacy: if the collection has a password set, the TV route must require that password after code entry (simple password field, verified server-side through the same API — never expose media URLs before password verification). Draft/unpublished collections must not resolve.
- Player experience (10-foot UI): dark background, very large type, grid/list of the collection's films with big poster cards; full keyboard/remote navigation: arrow keys move focus between cards with a clearly visible focus ring/scale, Enter plays, Escape/Backspace goes back. Playing a film uses a full-screen <video> with Play All as the default behaviour: auto-advance through all films in order with a brief title card between items (film type + name), a large on-screen title of the current film, and simple big controls (play/pause with Space/Enter, left/right seek). Focus management must be real: initial focus on first card, focus visible at all times, and after playback ends focus returns to the list.
- No new dependencies. No native app claims anywhere in copy — label it "TV browser experience" if copy is needed.

3. Keep it self-contained: new files under src/app/tv/ and src/app/api/tv/, minimal edits elsewhere (schema, settings UI, gallery hint, collection API allowlist for tvCode regeneration — make sure a public client cannot set tvCode through any public API; only the authenticated dashboard API may).

At the end print a summary of files changed and how the flow works.

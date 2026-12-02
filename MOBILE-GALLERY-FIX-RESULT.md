# Pixora: Client Gallery collections page, mobile layout fix

Date: 2026-11-22. Status: FIX BUILT AND VERIFIED LOCALLY. PUSH BLOCKED (see last section).

## What caused the squeeze

In `src/app/(dashboard)/collections/collections-client.tsx` nothing in the page's
layout responded to viewport width:

- The layout row was a plain `flex gap-8`, so the FOLDERS sidebar and the card
  area always sat side by side, even at 390px.
- The sidebar was fixed at `w-48 shrink-0` (192px), leaving roughly 150px of a
  390px screen for the cards.
- The card grid was hard-coded `grid-cols-3` at every width, so each card got
  about 45 to 60px: cover, status chip, name, photo count, and date were all
  truncated into vertical strips, exactly as in Glen's screenshot.
- The header row (title plus three buttons) also never wrapped.

Reproduced locally at 390x844 before the fix: see
`mobile-fix-shots/before-390.png` (identical squeeze to Glen's screenshot).

## The fix (one file, class changes only)

File changed: `src/app/(dashboard)/collections/collections-client.tsx`

1. Header: `flex items-center justify-between mb-6` became
   `flex flex-wrap items-center justify-between gap-3 mb-6`; its button row
   `flex gap-2` became `flex flex-wrap gap-2`.
2. Layout row: `flex gap-8` became `flex flex-col md:flex-row gap-8` (stacked
   below md, side by side from md up, as before).
3. Sidebar: `w-48 shrink-0` became `w-full md:w-48 shrink-0` (full width above
   the cards on mobile, 192px on desktop, as before).
4. Content column: `flex-1` became `flex-1 min-w-0` (prevents flex overflow).
5. Card grid: `grid grid-cols-3 gap-5` became
   `grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5`.

No markup, text, logic, or other files were touched. Verified: a find for
recently modified files under src/, prisma/, and package.json returns only
this one file.

One deliberate nuance: between 768px and 1023px (tablet widths, sidebar back
beside the cards) the grid now shows 2 columns instead of the old 3, because
3 columns there are about 155px each and squeeze the same way. At 1024px and
up the layout is byte-for-byte the old desktop layout.

## Verification

- Production build (`next build`, serialized with flock /tmp/pixelset-build.lock):
  exit 0. Build ID XjhXZ3DqF1aGWeWPei3Xv.
- Local run against a scratch Postgres (embedded Postgres 18 binaries in
  /var/tmp/pgfix, database `pixora_mobile_test`, prisma db push + seed; the
  openreply database was not touched), demo login demo@pixelset.app.
- AFTER screenshot at 390x844 (`mobile-fix-shots/after-390.png` and
  `after-390-full.png`): read directly. Folders panel is full width above the
  content; cards are full width, one per row; names fully legible
  ("Northline Coffee — Brand Shoot", "Rivera Family — Fall Portraits",
  "Emma & James — Wedding"); status chips fully readable (DRAFT, PRE-RELEASE,
  PUBLISHED); photo counts and dates on one line ("6 photos · November 8, 2026",
  "25 photos · October 18, 2026"); no horizontal overflow (scrollWidth 390).
- Desktop check at 1440x900 (`mobile-fix-shots/after-desktop.png`): sidebar
  left, 3-column grid, single-row header. Unchanged from the original.
- Local-test artifact only: the first seeded collection's cover is an external
  reference image that did not load inside the sandbox browser, so its alt text
  shows in the cover box in the local screenshots. The box is correctly sized;
  the other two covers load fine, and Glen's live screenshot showed that cover
  loading. Not related to this fix.

## Push: BLOCKED, needs approval

The fix is NOT yet pushed or deployed. The push command was run once:

  /opt/hatch/bin/github push-files --owner Fruglen --repo "Pixelset." --branch main \
    --message "Pixora: fix Client Gallery collections layout on mobile" \
    --source-dir ~/workspace/pixelset-isolated-build \
    --paths-file ~/workspace/pixora-mobile-fix-paths.bin

It failed with `approval_expired`: the GitHub egress approval card timed out
unanswered, and the tool states the action was not performed. Per instructions
it was not retried. The paths file (NUL-delimited, the single changed file)
is still at ~/workspace/pixora-mobile-fix-paths.bin, ready to re-run as-is.

Remaining once approval is given:
1. Re-run the push command above.
2. Wait for the Render auto-deploy from main.
3. Confirm `curl https://pixelset.onrender.com/login` returns 200.

## Screenshots

- Before (390x844): mobile-fix-shots/before-390.png, before-390-full.png
- After (390x844): mobile-fix-shots/after-390.png, after-390-full.png
- After desktop (1440x900): mobile-fix-shots/after-desktop.png, after-desktop-full.png
  (all under ~/workspace/pixelset-isolated-build/mobile-fix-shots/)

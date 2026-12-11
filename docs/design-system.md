# Pixora design system: "Contact Sheet"

The look Glen picked for Pixora (Dec 2026). Bright white paper, crisp black type, frame numbers like a
printed proof sheet. Red marks picks, like a grease pencil.

Source designs: `B-Gallery` (client gallery) and `B-Home` (photographer home), both 390 x 844.

The theme is shared. If you build a screen with the token classes below, it is on-theme with no extra
work. Do not write hex colours, `teal-*`, `emerald-*`, `stone-*` or font names in components.

## Where it lives

| What | File |
| --- | --- |
| Colour, font, radius and shadow tokens | `tailwind.config.ts` |
| Fonts (`@font-face`), shared classes, marketing styles | `src/app/globals.css` |
| Font files and their licences (SIL OFL 1.1) | `public/fonts/` |
| Default brand colour and heading weight on client pages | `src/lib/brand.ts`, `src/lib/doc-theme.ts` |
| Default gallery pairing and "Bright" palette | `src/lib/design.ts` |

## Colour

| Token | Value | Use |
| --- | --- | --- |
| `paper` / `bg-white` | `#FFFFFF` | Page and card background |
| `ink` / `neutral-900` | `#111111` | Text, primary buttons, strong rules |
| `brand-500` / `accent` | `#D7261E` | Picks, favourites, selected photos, the current tab, alerts that need you |
| `rule` / `neutral-200` | `#E2E2E2` | Hairline rules and card borders |
| `neutral-500` | `#555555` | Secondary text, mono labels |
| `neutral-400` | `#767676` | Muted text (the lightest gray allowed for text: 4.5:1 on white) |
| `neutral-100` / `neutral-50` | `#F4F4F4` / `#FAFAFA` | Quiet fills, hover |
| `ok-*` | green, `ok-600` `#1F7438` | Success only: paid, saved, connected |

Rules:

- Red is rare. One red thing per view is the goal: the pick, the count that needs attention, the active tab.
  Never use red for decoration or for a plain link in body text.
- `brand-500` on white is 5.0:1, so it passes AA. For small red text prefer `brand-600` (6.2:1).
- Body text is always `text-ink` or `text-neutral-600` and darker. Do not put text in `neutral-300` or lighter.
- Warnings keep `amber-*`, errors use `brand-*` (red), success uses `ok-*`.
- The old names `emerald`, `green`, `stone`, `gray`, `zinc`, `slate` are aliased to the tokens so a stray class
  does not break the look, but write `ok-*` and `neutral-*` in new code.

## Type

| Family | Class | Use |
| --- | --- | --- |
| Inter Tight (400 to 900) | `font-sans` (default), `font-display` | All UI text and headings |
| IBM Plex Mono (400, 500, 600) | `font-mono` | Frame numbers, counts, labels, dates, money in tables, status lines |

`font-display` is heavy and tight by default (800, -0.02em). `font-serif` is only for photographers' own templates.

| Role | Classes |
| --- | --- |
| Page title | `font-display text-[34px] leading-none tracking-[-0.03em]` (42px on a gallery cover) |
| Section title | `font-display text-[22px]` |
| Row title | `font-bold text-base` |
| Body | `text-sm` or `text-base`, `text-neutral-600` for secondary |
| Mono label | `.sheet-label` (12px caps, 0.06em), add `.is-alert` for red |
| Mono meta line | `.frame-meta` (12px caps), e.g. `248 FRAMES · SHARED` |
| Frame number | `.frame-no` (11px), three digits: `001` |

Write mono labels in normal case in the code; the classes upper-case them.

## Shape

- Corners are square-ish. `rounded` = 2px, `rounded-lg` = 3px, `rounded-xl` and `rounded-2xl` = 4px.
  `rounded-full` is only for avatars, switches and dots.
- No heavy shadows. Cards are a 1px rule (`.card`). Only things that float (menus, dialogs, toasts) take
  `shadow-lift` / `shadow-lg`.
- Rules: `border-neutral-200` hairlines between rows; `border-ink` (1.5px) for the strong line, e.g. on top of
  the phone tab bar (`.rule-ink`).

## Components (classes in `globals.css`)

| Class | What it is |
| --- | --- |
| `.btn-primary` | Ink black button. The main action on a screen ("Download all", "New gallery") |
| `.btn-secondary` | White button with a 1.5px ink keyline ("Pick favorites") |
| `.btn-accent` | Red button. Only for a pick or the single action that must stand out |
| `.btn-danger` | Red keyline button for destructive actions |
| `.input`, `.label` | Form field and its mono caps label |
| `.card` | White box with a hairline border, no shadow |
| `.tab-active` / `.tab-inactive` | Text tabs with an ink underline |
| `.nav-active` | Current item in a sidebar (gray bar, red mark on the left) |
| `.sheet-row` | List row with a hairline under it, 56px tall or more |
| `.sheet-label`, `.frame-meta`, `.frame-no` | Mono text styles above |
| `.frame-tag` | Frame number sitting on a photo (dense grids). `.is-picked` turns it red |
| `.pick-ring` | Red 2px ring, 3px outside the photo: a picked or selected photo |
| `.pick-ring-inset` | Same ring drawn inside the photo, for tight masonry grids |
| `.tabbar-item` | Phone tab bar item; `.is-active` gets the red underline |
| `PxToggle` (`src/components/px-toggle.tsx`) | On/off switch, ink when on |

Public pages (landing, pricing, features, login, signup) use the `.mkt` scope: `mk-display`, `mk-h2`, `mk-h3`,
`mk-eyebrow`, `mk-mono`, `mk-btn mk-btn-dark|ghost|light`, `mk-input`, `mk-card`, `mk-alert`.

## Photo grids

Every photo grid is a contact sheet:

1. Show the frame number in mono under the photo (`.frame-no`, `String(i + 1).padStart(3, "0")`), or on the
   photo with `.frame-tag` when the grid has no room.
2. A picked, favourited or selected photo gets `.pick-ring` (or `.pick-ring-inset`) and its number turns red
   with a heart: `002 ♥` (`.frame-no.is-picked`).
3. Photos have no rounded corners and no shadow.

Examples: `GridItem` in `src/app/g/[slug]/gallery-view.tsx`, the photo grid in
`src/app/(dashboard)/collections/[id]/photos-client.tsx`, the tiles in `src/app/app/[slug]/app-experience.tsx`,
and the home screen in `src/app/(dashboard)/dashboard/page.tsx`.

## Phones

- Design at 390px first. Side padding 16 to 20px.
- Tap targets are at least 44px. `.btn` and `.input` grow to 44px on touch screens by themselves; give icon
  buttons `h-11 w-11`.
- The home screen has a bottom tab bar (`SuiteTabBar` in `shells/suite-shell.tsx`). Leave 68px of room at the
  bottom of a page that shows it.

## What keeps its own look

Photographers choose palettes, fonts and templates for their own client galleries, websites, store and phone
app. Those template styles are theirs (`src/lib/website.ts`, `src/lib/design.ts`, `src/lib/store-layouts.ts`,
`src/lib/mobile-app-design.ts`, `src/components/site/**`). Only Pixora's own chrome and the defaults follow
Contact Sheet: an account with no brand set gets ink, white and Inter Tight on its client pages.

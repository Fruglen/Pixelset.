# Pixora Photo Editor: architecture and contracts

The editor is one workspace at `/editor` with three modes: **Cull**, **Edit**, **Deliver**.
A "project" is one collection. Every edit is a non-destructive **recipe** (JSON) stored
per photo; the original file is never changed. The same pure TypeScript engine renders a
recipe in the browser (preview, Web Worker, local export), on the server and in tests.
Heavy pixel work runs on the photographer's device (the server has run out of memory
before; never decode full-size photos on the server except one at a time with sharp).

## Engine (`src/lib/editor/`, pure TS, no DOM, no Node APIs)

| File | Exports |
|---|---|
| `types.ts` | `RGBAImage {width,height,data:Uint8ClampedArray}`, `FloatMap {width,height,data:Float32Array}`, `makeImage`, `clamp` |
| `recipe.ts` | `Recipe`, `Mask`, `neutralRecipe()`, `sanitizeRecipe(x)`, `cloneRecipe`, `isNeutral`, `describeRecipe`, `SYNC_GROUPS`, `DEFAULT_SYNC_GROUPS`, `copyGroups(from,to,groups)`, `lookOf(r)` |
| `pipeline.ts` | `renderRecipe(img, recipe, {maxEdge?, ignoreCrop?, aiMasks?, fast?})`, `makeInverseMap(w,h,r)` (output px -> original px), `makeForwardMap`, `outputSize`, `fitLongEdge` |
| `masks.ts` | `rasterizeMask`, `resizeMap`, `mapFromRgba` (turn a decoded mask PNG into a FloatMap) |
| `analysis.ts` | `computeStats(img) -> ImageStats`, `cull(items,{sensitivity 0..100, topPicks})`, `similarTo`, `exposureIssues`, `blurFlag`, `downscale` |
| `straighten.ts` | `autoStraighten(img) -> {angle, confidence}` (angle goes straight into `recipe.geo.straighten`) |
| `autocrop.ts` | `suggestCrop(img,{aspect, faces?}) -> {x,y,w,h}` (0..1 of the rotated frame, goes into `recipe.geo.crop`) |
| `sky.ts` | `skyMask(img)` |
| `heal.ts` | `applyHeal`, `removeObject(img, mask)` (on-device object removal) |
| `style.ts` | styles (see below) |
| `sync.ts` | `syncRecipe(source, sourceStats, targetThumb, groups, mode)` |
| `encode.ts` | `convertFromSrgb`, `iccProfile`, `jpegWithIcc`, `encodeTiff`, `encodePsd`, `exportFilename`, `uniqueNames`, `COLOR_SPACES`, `EXPORT_NAME_PRESETS` |

Coordinates for masks, heal spots and AI masks are 0..1 of the **original** photo.
Recipe crop is 0..1 of the rotated, straightened frame.

### style.ts
```ts
interface StyleTarget { brightness; contrast; saturation; warmth; tint; p01; p99 }
interface EditorStyleData { id; name; source: "builtin"|"gallery"|"references"|"edits"; target: StyleTarget; look: Recipe; samples: number; description?: string }
BUILTIN_STYLES: EditorStyleData[]
targetFromStats(stats): StyleTarget
trainStyle(name, source, samples: {stats: ImageStats; recipe?: Recipe; weight?: number}[]): EditorStyleData
refineStyle(style, sample: {stats, recipe?}, weight?): EditorStyleData   // learn from each saved edit
adaptToStyle(thumb: RGBAImage /* <=256px original */, style, strength 0..100): Recipe  // per-photo adapted recipe
```

## Data (Prisma, additive models, ids as plain strings, no relations)

- `EditorPhoto` one row per photo the editor touched: `userId, collectionId, photoId @unique, flag "NONE"|"PICK"|"REJECT", rating 0..5, label ""|"red"|"yellow"|"green"|"blue"|"purple", inEdit, recipe Json?, analysis Json? (stats, cull result, ai {faces, eyesClosed, subject, scene, verdict}), styleId, reference, editedAt`.
- `EditorStyle` personal styles: `userId, name, source, target Json, look Json, samples, description`.
- `EditorPreset` presets: `userId, name, recipe Json, groups Json`.
- `EditorDelivery` scheduled publishes: `userId, collectionId, setId, photoIds Json, publishAt, status "scheduled"|"published"|"cancelled", notifyEmail, message`.
- `EditorAiUsage` generative credits: `userId, month "YYYY-MM", count` (unique userId+month).

## HTTP API (`/api/editor/*`, owner-only, `getCurrentUser`, JSON)

| Route | Request | Response |
|---|---|---|
| `GET /api/editor/state?collectionId=` | | `{ photos: EditorState[] }` |
| `PATCH /api/editor/state` | `{ collectionId, updates: Array<{photoId} & Partial<EditorState>> }` (<=500) | `{ ok: true, count }` |
| `GET /api/editor/styles` | | `{ styles: EditorStyleData[] (personal), builtin: EditorStyleData[] }` |
| `POST /api/editor/styles` | `{ name, source: "gallery", collectionIds: string[] }` or `{ name, source: "references"\|"edits", samples: {stats, recipe?, weight?}[] }` | `{ style }` |
| `PATCH /api/editor/styles` | `{ id, name? , refine?: {stats, recipe} }` | `{ style }` |
| `DELETE /api/editor/styles?id=` | | `{ ok }` |
| `GET/POST/PATCH/DELETE /api/editor/presets` | `{ name, recipe, groups? }` / `{ id, name?, recipe? }` / `?id=` | `{ presets }` / `{ preset }` |
| `POST /api/editor/ai-faces` | `{ photoIds: string[] }` | `{ results: Record<photoId, AiInfo>, connected }` |
| `POST /api/editor/ai-cull` | existing route, no 120 cap | existing shape |
| `POST /api/editor/ai-mask` | `{ photoId, kind: "subject"\|"person"\|"sky"\|"background" }` | `{ url }` (grayscale PNG, white = selected, size = photo preview) |
| `POST /api/editor/ai-retouch` | `{ photoId, mode: "erase"\|"generate"\|"replace-sky", prompt?, mask: dataURL PNG (white = area to change), image: dataURL JPEG (the current base: original or previous retouch, heal applied, <=2560px) }` | `{ url, credits: {used, limit} }` (stored JPEG; the client sets `recipe.retouchUrl = url`, and the pipeline then starts from that picture instead of the original) |
| `GET /api/editor/ai-credits` | | `{ used, limit, connected }` |
| `POST /api/editor/save` | existing + `watermark?: boolean`, `hidden?: boolean` (scheduled, isPrivate until release), `sourcePhotoId?` | `{ photo }` |
| `POST /api/editor/deliveries` | `{ collectionId, setId?, photoIds, publishAt (ISO), notifyEmail?, message? }` | `{ delivery }` |
| `GET /api/editor/deliveries?collectionId=` / `DELETE ?id=` | | `{ deliveries }` |
| `GET /api/cron/editor` | Bearer `CRON_SECRET` | releases due deliveries |

`EditorState = { photoId, flag, rating, label, inEdit, recipe: Recipe|null, analysis: any|null, styleId: string|null, reference: boolean, editedAt: string|null }`

## UI (`src/app/(dashboard)/editor/`)

- `page.tsx` server page, loads projects (collections) and renders `workspace.tsx`.
- `editor-store.ts` client store contract (`EditorItem`, `useEditorStore`).
- `workspace.tsx` shell: project picker, mode tabs, filmstrip, selection, keyboard map, saving.
- `cull-view.tsx`, `deliver-view.tsx` (export to device + publish to gallery).
- `render-client.ts` (lead): `loadOriginal(photo, maxEdge?, recipe?) -> RGBAImage` (uses `recipe.retouchUrl` when set; caches),
  `renderPreview(photo, recipe, {maxEdge, fast?, ignoreCrop?}) -> RGBAImage` (Web Worker `render-worker.ts`),
  `renderFull(photo, recipe, {maxEdge?}) -> RGBAImage`, `thumbStats(photo) -> {stats, thumb}` (256px, cached),
  `loadAiMask(url) -> FloatMap`, `toCanvas(img)`, `toBlob(img, type, quality)`, `toDataUrl(img, type, quality)`.
- `edit-view.tsx`, `panels/*`.
- `editor-client.tsx` (old editor) kept as **Pro mode** (Photopea layers) at `/editor?pro=1`.
- PWA: `/editor-manifest.webmanifest`, `/editor-sw.js`, `pwa.tsx` (install button, file handling), local files open without uploading.

Look: Contact Sheet (docs/design-system.md). Mobile first at 390px, 44px tap targets.

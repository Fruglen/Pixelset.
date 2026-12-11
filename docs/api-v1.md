# Pixora API, version 1

This is the token API for tools that publish into Pixora: a desktop publish
plugin (for example a Lightroom Classic publish service), export scripts, and
the future native phone apps. It is plain JSON over HTTPS.

Base address: your Pixora address followed by `/api/v1`.

Every error has the same shape:

```json
{ "error": "A sentence a person can read." }
```

Some errors add a machine readable field such as `reason` or `needsConfirm`.

## 1. Photographer endpoints (token)

### Sign in

Create a token in Pixora under Client Gallery, Tools, API token. Send it on
every call:

```
Authorization: Bearer pxs_xxxxxxxxxxxxxxxxxxxxxxxx
```

A missing or wrong token gets `401` with a `WWW-Authenticate: Bearer` header.
Making a new token in Pixora stops the old one at once. The token belongs to
the account owner; team logins do not have one.

### Test the connection

`GET /api/v1/me`

Returns the account name, how many collections it has, and the list of
endpoints. Use it for a "Test connection" button.

### Collections

| Call | What it does |
| --- | --- |
| `GET /api/v1/collections` | Every collection with its sets and photo count, newest first. |
| `POST /api/v1/collections` | Make a collection. Body: `{ "name": "Smith Wedding", "eventDate": "2026-12-31", "sets": ["Ceremony", "Party"] }`. Only `name` is needed. Answers `201` with `id`, `slug`, `galleryUrl` and the new `sets`. |
| `GET /api/v1/collections/{id}` | One collection with a photo count per set. |
| `PATCH /api/v1/collections/{id}` | Rename: `{ "name": "New name" }`. `eventDate` can be changed the same way, or cleared with `null`. The gallery link stays the same. |
| `DELETE /api/v1/collections/{id}?confirm={id}` | Removes the collection, its sets and all its photos for good. Without `confirm` equal to the collection id the call answers `400` and nothing is deleted. |

A collection made through the API starts as a draft. Clients see nothing
until the photographer publishes it in Pixora. It gets its own four digit
download PIN, which the photographer can read in the collection settings.

### Sets

| Call | What it does |
| --- | --- |
| `GET /api/v1/collections/{id}/sets` | The sets in order, with photo counts. |
| `POST /api/v1/collections/{id}/sets` | Add a set: `{ "name": "Portraits" }`. If a set with that name is already there it is returned with `"existing": true` instead of making a second one, so a publish can be retried safely. |
| `PATCH /api/v1/sets/{setId}` | Rename: `{ "name": "Family" }`. |
| `DELETE /api/v1/sets/{setId}` | Removes an empty set. A set that still holds photos answers `409` unless you add `?photos=delete`, which removes the set and its photos for good. The last set of a collection cannot be removed. |

### Photos

| Call | What it does |
| --- | --- |
| `GET /api/v1/collections/{id}/photos` | Photos in gallery order. Options: `setId`, `limit` (1 to 500, default 200), `cursor` (the `nextCursor` of the page before). |
| `POST /api/v1/collections/{id}/photos` | Upload. `multipart/form-data` with one or more `file` fields (20 at most) and an optional `setId` (defaults to the first set). The answer lists every file with `ok` and `photoId` or `error`, so you can retry exactly the ones that failed. |
| `GET /api/v1/photos/{photoId}` | One photo. |
| `PATCH /api/v1/photos/{photoId}` | Rename sync: `{ "filename": "smith-0042" }`. The file type never changes, so the real extension is kept whatever you send. Also accepts `setId` (move to another set of the same collection), `isPrivate` and `starred`. |
| `PUT /api/v1/photos/{photoId}/file` | Republish. `multipart/form-data` with exactly one `file`. The photo keeps its id, its place in the set, and its favorites and comments. The picture changes and the file name becomes the name of the new file. If the new file is refused the old one stays. `POST` works too. |
| `DELETE /api/v1/photos/{photoId}` | Moves the photo to Trash, where it can be restored for 30 days. Add `?forever=1` to remove it straight away. |

A photo looks like this:

```json
{
  "id": "cmabc123",
  "setId": "cmset456",
  "filename": "smith-0042.jpg",
  "mediaType": "IMAGE",
  "width": 6000,
  "height": 4000,
  "bytes": 18432000,
  "order": 41,
  "isPrivate": false,
  "starred": false,
  "capturedAt": "2026-12-05T15:04:11.000Z",
  "uploadedAt": "2026-12-11T09:30:00.000Z",
  "replacedAt": null,
  "previewUrl": "/api/preview/cmabc123?w=1024"
}
```

Uploads and replacements go through the same checks as uploads in the
dashboard: file type, file size and the storage left on the plan. When
storage is full the error says so in words the photographer can act on.

### Client favorites, for the photographer

`GET /api/v1/collections/{id}/favorites`

Every favorite list in the collection with the client's name and the file
names picked. A plugin can turn this into a filter or a pick flag.

### How a publish plugin uses these

1. `GET /me` when the photographer pastes the token.
2. `POST /collections` when a new published collection is made, and
   `POST /collections/{id}/sets` for each published set. Keep the ids.
3. For each exported photo that has no Pixora id yet:
   `POST /collections/{id}/photos` with `setId`. Store the `photoId` on the
   photo in the catalogue.
4. For a photo that is marked "modified, republish":
   `PUT /photos/{photoId}/file`.
5. Renamed in the catalogue: `PATCH /photos/{photoId}`,
   `PATCH /sets/{setId}` or `PATCH /collections/{id}`.
6. Removed from the published set: `DELETE /photos/{photoId}`.
   Deleted published set or collection: the matching `DELETE`.

### Push alerts for the phone apps

Every alert that lands in the bell in Pixora (new booking, invoice paid,
contract signed, message and the rest) is also pushed to the
photographer's devices. Settings > Notifications decides which kinds go out.

```
POST   /api/v1/push/devices   register this phone
GET    /api/v1/push/devices   list devices and what the server can send to
DELETE /api/v1/push/devices   remove a device: {"id": "..."} or {"token": "..."}
POST   /api/v1/push/test      send a test alert to every device
```

Register body for iPhone or iPad (APNs device token as hex):

```json
{ "platform": "ios", "token": "a1b2...", "appId": "<bundle id>", "sandbox": false, "label": "Studio iPhone" }
```

Register body for Android (Firebase registration token):

```json
{ "platform": "android", "token": "fcm-registration-token", "label": "Pixel 8" }
```

Call register again on every app start and whenever the system hands the
app a new token. The same token is updated, not added twice. A device
that Apple or Google reports as gone is removed on the next send.

Each alert carries `href`, the Pixora page to open when it is tapped:
APNs puts it at the top level of the payload next to `aps`, and Firebase
puts it in `data.href` with `kind` and `tag`.

`GET` returns `ready: {"web": true, "ios": bool, "android": bool}`. `ios`
is true once the server has `APNS_KEY_P8`, `APNS_KEY_ID`, `APNS_TEAM_ID`
and `APNS_BUNDLE_ID`; `android` once it has `FCM_SERVICE_ACCOUNT_JSON`.
Browser alerts need no keys: the server makes its own VAPID pair the first
time (or uses `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT`).

## 2. Client gallery endpoints (for phone apps)

These calls show a gallery the way a visitor sees it. They do not use the
photographer token. A visitor is the same visitor the web gallery knows, held
in the signed gallery cookie, so an app must keep cookies between calls.

### Getting in

- An open gallery needs nothing.
- A gallery with a password: send it once in the `X-Gallery-Password` header
  on any call below. A correct password is remembered in the cookie. Wrong
  guesses are limited (ten in fifteen minutes) and then answer `429`.
- A gallery that asks for an email, and anything about favorites:
  `POST /api/gallery/{slug}/unlock` with
  `{ "mode": "identify", "email": "...", "name": "..." }`. Where the
  photographer named their clients, the visitor also confirms a code sent to
  that email (`mode: "verify-request"`, then `mode: "verify-confirm"` with
  `code`). This is the same flow the web gallery uses.

A gallery that cannot be opened answers with a `reason`:
`password`, `email`, `prerelease` or `expired`. A draft answers `404`.

### Read a gallery

`GET /api/v1/galleries/{slug}`

Options: `setId`, `limit`, `cursor`.

Returns the gallery name, studio name, the sets this visitor may see, and
the photos with `thumbUrl` (640 px) and `previewUrl` (2048 px). These are
the same sized previews the web gallery shows, so the watermark and privacy
settings apply. Private photos, hidden photos and locked private sets are
left out. Films return their poster image; linked videos return `embedUrl`.

### Favorites

`GET /api/v1/galleries/{slug}/favorites`

The visitor's own lists with the photos in each. The visitor must have
identified with their email in this session, and where the photographer
named their clients, confirmed it. A typed email alone never opens someone
else's list.

`GET /api/v1/galleries/{slug}/favorites?share={token}`

One list that a client chose to share, by its share token. Private notes are
left out.

Adding and removing favorites uses the web gallery calls:
`POST /api/gallery/{slug}/favorites` to make a list and
`POST /api/gallery/lists/{listId}/toggle` with `{ "photoId": "..." }` to add or
remove a photo.

### Downloads

`GET /api/v1/galleries/{slug}/downloads`

Says what this visitor can download: whether single photos, the whole
gallery and films are allowed, which sizes are offered, whether a PIN or an
email is needed, and the address pattern to use. It never hands out a file.

Files come from `GET /api/download`, which checks every rule on each
request:

```
/api/download?slug={slug}&photo={photoId}&size={sizeId}&pin={pin}
/api/download?slug={slug}&all=1&size={sizeId}&pin={pin}
/api/download?slug={slug}&list={listId}&size={sizeId}&pin={pin}
```

Paid downloads are not part of this version: when a gallery sells its
downloads the charge is taken in the web gallery.

## 3. What is not here yet

- The Lightroom Classic plugin itself. This API is what it will call; the
  plugin is a separate desktop deliverable.
- Webhooks. A plugin asks for favorites when the photographer wants them.
- Changing favorites through `/api/v1`. Apps use the web gallery calls above.
- Paid downloads and store orders.

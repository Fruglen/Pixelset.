"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PxToggle } from "@/components/px-toggle";
import { ensureDefaultPreset } from "./default-preset";
import { COLLECTION_SORTS, DEFAULT_STATUSES, PHOTO_SORTS, readGalleryDefaults } from "@/lib/gallery-prefs";
import { GALLERY_NOTIFICATIONS, type NotificationPrefs } from "@/lib/account-prefs";

type Preset = { id: string; name: string; settings: string };

function parse(s: string | undefined): Record<string, unknown> {
  try {
    return s ? (JSON.parse(s) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 py-3.5">
      <p className="text-sm text-neutral-900">{label}</p>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 mt-8 mb-1 first:mt-0">{children}</h2>;
}

// GLE-211: Settings > Preferences. Collection Defaults live in the account's
// default preset (the existing mechanism new collections inherit from):
// Privacy Private = auto-generated gallery password, Download PIN = pinEnabled,
// Favorite = favoritesEnabled, Store = storeEnabled, Price Sheet = priceSheetId.
export function PreferencesTab({
  presets,
  defaultPresetId,
  priceSheets,
  galleryNotifications,
}: {
  presets: Preset[];
  defaultPresetId: string;
  priceSheets: { id: string; name: string }[];
  galleryNotifications: NotificationPrefs["gallery"];
}) {
  const router = useRouter();
  const current = presets.find((p) => p.id === defaultPresetId);
  const s = parse(current?.settings);
  const g = readGalleryDefaults(s);
  const [notify, setNotify] = useState(galleryNotifications);
  const [v, setV] = useState({
    defaultStatus: g.defaultStatus as string,
    collectionSort: g.collectionSort as string,
    photoSort: g.photoSort as string,
    privacy: s.autoPassword === true ? "private" : "public",
    pin: s.pinEnabled === true,
    favorite: s.favoritesEnabled !== false,
    store: s.storeEnabled !== false,
    priceSheetId: typeof s.priceSheetId === "string" ? s.priceSheetId : "",
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    setBusy(true);
    setMsg(null);
    const id = await ensureDefaultPreset(defaultPresetId);
    let ok = !!id;
    if (id) {
      const res = await fetch(`/api/presets/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          autoPassword: v.privacy === "private",
          settings: { pinEnabled: v.pin, favoritesEnabled: v.favorite, storeEnabled: v.store, priceSheetId: v.priceSheetId || null },
          galleryDefaults: { defaultStatus: v.defaultStatus, collectionSort: v.collectionSort, photoSort: v.photoSort },
        }),
      });
      ok = res.ok;
    }
    if (ok) {
      const res = await fetch("/api/account/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gallery: notify }),
      });
      ok = res.ok;
    }
    setBusy(false);
    setMsg({ ok, text: ok ? "Preferences saved. New collections start with these defaults." : "Could not save" });
    if (ok) router.refresh();
  }

  return (
    <div className="max-w-2xl">
      <Heading>Collection Defaults</Heading>
      <p className="text-xs text-neutral-500 mb-2">
        Applied to every new collection{current ? ` (saved in your default preset “${current.name}”)` : ""}.
      </p>
      <div className="divide-y divide-neutral-100 border-y border-neutral-100">
        <Row label="Status">
          <select className="input !w-44" value={v.defaultStatus} onChange={(e) => setV({ ...v, defaultStatus: e.target.value })}>
            {DEFAULT_STATUSES.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Privacy">
          <select className="input !w-44" value={v.privacy} onChange={(e) => setV({ ...v, privacy: e.target.value })}>
            <option value="public">Public</option>
            <option value="private">Private (password)</option>
          </select>
        </Row>
        <Row label="Download PIN">
          <PxToggle checked={v.pin} onChange={(on) => setV({ ...v, pin: on })} label="Download PIN" />
        </Row>
        <Row label="Favorite">
          <PxToggle checked={v.favorite} onChange={(on) => setV({ ...v, favorite: on })} label="Favorite" />
        </Row>
        <Row label="Store">
          <PxToggle checked={v.store} onChange={(on) => setV({ ...v, store: on })} label="Store" />
        </Row>
        <Row label="Price Sheet">
          <select className="input !w-44" value={v.priceSheetId} onChange={(e) => setV({ ...v, priceSheetId: e.target.value })}>
            <option value="">None</option>
            {priceSheets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Row>
      </div>

      <Heading>Gallery Defaults</Heading>
      <div className="divide-y divide-neutral-100 border-y border-neutral-100">
        <Row label="Collection Sort">
          <select className="input !w-52" value={v.collectionSort} onChange={(e) => setV({ ...v, collectionSort: e.target.value })}>
            {COLLECTION_SORTS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Photo Sort">
          <select className="input !w-52" value={v.photoSort} onChange={(e) => setV({ ...v, photoSort: e.target.value })}>
            {PHOTO_SORTS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </Row>
      </div>

      <Heading>Notifications</Heading>
      <p className="text-xs text-neutral-500 mb-2">Email me when these gallery events happen. Activity always appears in collection Activities.</p>
      <div className="divide-y divide-neutral-100 border-y border-neutral-100">
        {GALLERY_NOTIFICATIONS.map(({ key, label }) => (
          <Row key={key} label={label}>
            <PxToggle checked={notify[key]} onChange={(on) => setNotify({ ...notify, [key]: on })} label={label} />
          </Row>
        ))}
      </div>

      <div className="mt-6 flex items-center gap-3">
        <button className="btn-primary" onClick={save} disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
        {msg && <span className={`text-sm ${msg.ok ? "text-emerald-600" : "text-red-600"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}

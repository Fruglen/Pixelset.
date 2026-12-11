"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { DOWNLOAD_SIZES } from "@/lib/design";

export type MoreOptionsData = {
  id: string;
  customBg: string;
  customText: string;
  customAccent: string;
  showFilenames: boolean;
  clientCanHide: boolean;
  assistCards: string;
  signupPopup: boolean;
  signupPopupDelay: number;
  favoriteLimit: number | null;
  pinEnabled: boolean;
  pinSingle: boolean;
  emailSingle: boolean;
  singleSize: string;
  downloadCapTotal: number | null;
  downloadAllowedEmails: string;
  tags: string;
  contactId: string | null;
  expiryReminderDays2: number | null;
  expiryReminderDays3: number | null;
  expiryReminderText: string;
  expiryReminderIncludePin: boolean;
  expiryReminderIncludePassword: boolean;
};
type PresetList = { id: string; name: string; instructions: string; selectionLimit: number | null };
type SetRow = { id: string; name: string; downloadEnabled: boolean };

const ASSIST = [
  { id: "fullscreen", label: "View photos full screen" },
  { id: "favorites", label: "Pick favorites" },
  { id: "downloads", label: "Download photos" },
  { id: "store", label: "Order prints" },
  { id: "share", label: "Share the gallery" },
];

// Gallery build 2026-12-11: the extra collection options, grouped by what they
// do. Each card saves on its own so nothing is lost on a phone.
export default function MoreOptions({
  initial,
  presets: initialPresets,
  sets: initialSets,
  contacts,
  allTags,
}: {
  initial: MoreOptionsData;
  presets: PresetList[];
  sets: SetRow[];
  contacts: { id: string; name: string; email: string }[];
  allTags: string[];
}) {
  const router = useRouter();
  const [c, setC] = useState(initial);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [presets, setPresets] = useState(initialPresets);
  const [sets, setSets] = useState(initialSets);
  const [pin, setPin] = useState("");
  const [pinMsg, setPinMsg] = useState("");
  const [draft, setDraft] = useState({ name: "", instructions: "", limit: "" });
  const set = <K extends keyof MoreOptionsData>(k: K, v: MoreOptionsData[K]) => setC((p) => ({ ...p, [k]: v }));

  async function save(card: string, body: Record<string, unknown>) {
    setBusy(card);
    try {
      const res = await fetch(`/api/collections/${c.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      setNote((n) => ({ ...n, [card]: res.ok ? { ok: true, text: "Saved" } : { ok: false, text: data.error || "Could not save" } }));
      if (res.ok) router.refresh();
      return res.ok ? data : null;
    } finally {
      setBusy("");
    }
  }

  async function showPin() {
    setPinMsg("");
    const res = await fetch(`/api/collections/${c.id}/pin`);
    const data = await res.json().catch(() => ({}));
    if (data.pin) setPin(data.pin);
    else setPinMsg(data.unreadable ? "This PIN was made before PINs could be looked up. Press New PIN to make one you can see." : "This collection has no PIN yet. Turn the PIN on in the Download PIN tab.");
  }
  async function newPin() {
    if (!confirm("Make a new PIN? The old PIN stops working straight away.")) return;
    const data = await save("pin", { pinEnabled: true, regeneratePin: true });
    if (data?.pin) {
      setPin(data.pin);
      set("pinEnabled", true);
    }
  }

  async function addPreset() {
    setBusy("presets");
    const res = await fetch(`/api/collections/${c.id}/preset-lists`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: draft.name, instructions: draft.instructions, selectionLimit: draft.limit ? Number(draft.limit) : null }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) return setNote((n) => ({ ...n, presets: { ok: false, text: data.error || "Could not add the list" } }));
    setPresets((p) => [...p, data.list]);
    setDraft({ name: "", instructions: "", limit: "" });
    setNote((n) => ({ ...n, presets: { ok: true, text: "List added. Clients see it in their favorites." } }));
  }
  async function removePreset(id: string) {
    if (!confirm("Remove this prepared list? Lists clients already started are kept.")) return;
    const res = await fetch(`/api/gallery/lists/${id}`, { method: "DELETE" });
    if (res.ok) setPresets((p) => p.filter((x) => x.id !== id));
  }
  async function toggleSet(s: SetRow) {
    const next = !s.downloadEnabled;
    setSets((all) => all.map((x) => (x.id === s.id ? { ...x, downloadEnabled: next } : x)));
    await fetch(`/api/sets/${s.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ downloadEnabled: next }) });
  }

  const assist = c.assistCards.split(",").filter(Boolean);
  const tags = c.tags.split(",").filter(Boolean);
  const SaveRow = ({ card, body }: { card: string; body: Record<string, unknown> }) => (
    <div className="flex items-center gap-3 mt-4">
      <button type="button" className="btn-primary min-h-[44px]" disabled={busy === card} onClick={() => save(card, body)} data-testid={`save-${card}`}>
        {busy === card ? "Saving…" : "Save"}
      </button>
      {note[card] && <span className={`text-xs ${note[card].ok ? "text-emerald-600" : "text-red-600"}`}>{note[card].text}</span>}
    </div>
  );
  const check = "flex items-start gap-3 cursor-pointer py-1.5";
  const box = "mt-0.5 h-5 w-5 accent-brand-600 shrink-0";

  return (
    <div className="space-y-6" data-testid="more-options">
      <section className="card p-5 sm:p-6">
        <h2 className="font-display text-lg mb-1">Your own colours</h2>
        <p className="text-xs text-neutral-500 mb-4">Pick a background, text and button colour for this gallery. Leave them empty to use the colour palette from the Design tab.</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {(
            [
              ["customBg", "Background"],
              ["customText", "Text"],
              ["customAccent", "Buttons and links"],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="block">
              <span className="label">{label}</span>
              <span className="flex items-center gap-2">
                <input type="color" className="h-11 w-14 rounded border border-neutral-200 bg-white p-1" value={c[k] || "#ffffff"} onChange={(e) => set(k, e.target.value)} aria-label={label} />
                <input className="input font-mono" placeholder="#1a2b3c" value={c[k]} onChange={(e) => set(k, e.target.value.trim())} />
              </span>
            </label>
          ))}
        </div>
        {(c.customBg || c.customText) && (
          <div className="mt-4 rounded-lg border border-neutral-200 p-4 text-sm" style={{ background: c.customBg || undefined, color: c.customText || undefined }}>
            This is how text looks on your background.{" "}
            <span className="inline-block rounded px-2 py-1 text-xs" style={{ background: c.customAccent || "#111", color: c.customBg || "#fff" }}>
              Button
            </span>
          </div>
        )}
        <div className="flex items-center gap-3">
          <SaveRow card="colours" body={{ customBg: c.customBg, customText: c.customText, customAccent: c.customAccent }} />
          <button
            type="button"
            className="text-xs underline text-neutral-500 mt-4 min-h-[44px]"
            onClick={() => {
              setC((p) => ({ ...p, customBg: "", customText: "", customAccent: "" }));
              save("colours", { customBg: "", customText: "", customAccent: "" });
            }}
          >
            Use the palette instead
          </button>
        </div>
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="font-display text-lg mb-3">What clients see</h2>
        <label className={check}>
          <input type="checkbox" className={box} checked={c.showFilenames} onChange={(e) => set("showFilenames", e.target.checked)} />
          <span>
            <span className="text-sm font-medium block">Let clients show file names</span>
            <span className="text-xs text-neutral-500 block">Adds a switch in the gallery that shows each photo’s file name.</span>
          </span>
        </label>
        <label className={check}>
          <input type="checkbox" className={box} checked={c.clientCanHide} onChange={(e) => set("clientCanHide", e.target.checked)} />
          <span>
            <span className="text-sm font-medium block">Let your client hide photos from guests</span>
            <span className="text-xs text-neutral-500 block">Your client (the people in Client-only access) can mark photos private. You see them under Activities, Private Photos.</span>
          </span>
        </label>
        <label className={check}>
          <input type="checkbox" className={box} checked={c.signupPopup} onChange={(e) => set("signupPopup", e.target.checked)} />
          <span>
            <span className="text-sm font-medium block">Show a sign-up pop-up to visitors</span>
            <span className="text-xs text-neutral-500 block">Invites visitors to join your email list. It shows once per visitor.</span>
          </span>
        </label>
        {c.signupPopup && (
          <label className="block mt-2 max-w-[200px]">
            <span className="label">Show it after (seconds)</span>
            <input type="number" min={3} max={300} className="input" value={c.signupPopupDelay} onChange={(e) => set("signupPopupDelay", Number(e.target.value) || 20)} />
          </label>
        )}
        <p className="label mt-5">Helper tips shown to first-time visitors</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
          {ASSIST.map((a) => (
            <label key={a.id} className={check}>
              <input
                type="checkbox"
                className={box}
                checked={assist.includes(a.id)}
                onChange={(e) => set("assistCards", (e.target.checked ? [...assist, a.id] : assist.filter((x) => x !== a.id)).join(","))}
              />
              <span className="text-sm">{a.label}</span>
            </label>
          ))}
        </div>
        <SaveRow
          card="clients"
          body={{ showFilenames: c.showFilenames, clientCanHide: c.clientCanHide, signupPopup: c.signupPopup, signupPopupDelay: c.signupPopupDelay, assistCards: c.assistCards }}
        />
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="font-display text-lg mb-1">Favorites</h2>
        <p className="text-xs text-neutral-500 mb-4">Set how many photos a client can pick, and prepare lists with instructions, for example “Album picks, choose 40”.</p>
        <label className="block max-w-[260px]">
          <span className="label">Most picks per list (empty = no limit)</span>
          <input type="number" min={1} className="input" value={c.favoriteLimit ?? ""} onChange={(e) => set("favoriteLimit", e.target.value === "" ? null : Number(e.target.value))} />
        </label>
        <SaveRow card="favorites" body={{ favoriteLimit: c.favoriteLimit }} />
        <p className="label mt-6">Prepared lists</p>
        {presets.length === 0 && <p className="text-xs text-neutral-500 mb-2">No prepared lists yet.</p>}
        <ul className="divide-y divide-neutral-100 mb-3">
          {presets.map((p) => (
            <li key={p.id} className="py-2 flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {p.name}
                  {p.selectionLimit ? <span className="text-neutral-400 font-normal"> · up to {p.selectionLimit}</span> : null}
                </p>
                {p.instructions && <p className="text-xs text-neutral-500 whitespace-pre-line">{p.instructions}</p>}
              </div>
              <button type="button" className="text-xs underline text-red-600 min-h-[44px] px-2" onClick={() => removePreset(p.id)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_120px] gap-3">
          <input className="input" placeholder="List name, for example Album picks" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} data-testid="preset-name" />
          <input className="input" type="number" min={1} placeholder="Limit" value={draft.limit} onChange={(e) => setDraft({ ...draft, limit: e.target.value })} />
        </div>
        <textarea className="input mt-3" rows={2} placeholder="Instructions for your client (optional)" value={draft.instructions} onChange={(e) => setDraft({ ...draft, instructions: e.target.value })} />
        <div className="flex items-center gap-3 mt-3">
          <button type="button" className="btn-secondary min-h-[44px]" onClick={addPreset} disabled={busy === "presets" || !draft.name.trim()} data-testid="preset-add">
            Add list
          </button>
          {note.presets && <span className={`text-xs ${note.presets.ok ? "text-emerald-600" : "text-red-600"}`}>{note.presets.text}</span>}
        </div>
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="font-display text-lg mb-3">Download rules</h2>
        <div className="rounded-lg bg-neutral-50 p-4 mb-4">
          <p className="text-sm font-medium">Download PIN</p>
          <p className="text-xs text-neutral-500 mb-3">{c.pinEnabled ? "Clients need this PIN to download." : "The PIN is off. Turn it on in the Download PIN tab."}</p>
          <div className="flex flex-wrap items-center gap-3">
            {pin ? (
              <span className="font-mono text-2xl tracking-[0.3em] bg-white border border-neutral-200 rounded px-3 py-1.5 select-all" data-testid="pin-value">
                {pin}
              </span>
            ) : (
              <button type="button" className="btn-secondary min-h-[44px]" onClick={showPin} data-testid="pin-show">
                Show PIN
              </button>
            )}
            <button type="button" className="btn-secondary min-h-[44px]" onClick={newPin} disabled={busy === "pin"}>
              New PIN
            </button>
          </div>
          {pinMsg && <p className="text-xs text-amber-700 mt-2">{pinMsg}</p>}
        </div>
        <label className={check}>
          <input type="checkbox" className={box} checked={c.pinSingle} onChange={(e) => set("pinSingle", e.target.checked)} />
          <span>
            <span className="text-sm font-medium block">Ask for the PIN on single photo downloads too</span>
            <span className="text-xs text-neutral-500 block">Turn off to ask for the PIN only when someone downloads the whole gallery.</span>
          </span>
        </label>
        <label className={check}>
          <input type="checkbox" className={box} checked={c.emailSingle} onChange={(e) => set("emailSingle", e.target.checked)} />
          <span>
            <span className="text-sm font-medium block">Ask for an email before a single photo download</span>
            <span className="text-xs text-neutral-500 block">You see who downloaded what under Activities.</span>
          </span>
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-3">
          <label className="block">
            <span className="label">Single photo size</span>
            <select className="input" value={c.singleSize} onChange={(e) => set("singleSize", e.target.value)}>
              <option value="">Client chooses</option>
              {DOWNLOAD_SIZES.map((d) => (
                <option key={d.id} value={d.id}>
                  Always {d.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">Total downloads allowed (empty = no limit)</span>
            <input type="number" min={1} className="input" value={c.downloadCapTotal ?? ""} onChange={(e) => set("downloadCapTotal", e.target.value === "" ? null : Number(e.target.value))} />
          </label>
        </div>
        <label className="block mt-4">
          <span className="label">Only these emails can download (one per line, empty = anyone)</span>
          <textarea className="input font-mono text-xs" rows={3} value={c.downloadAllowedEmails} onChange={(e) => set("downloadAllowedEmails", e.target.value)} placeholder={"anna@example.com\nben@example.com"} />
        </label>
        <SaveRow
          card="download"
          body={{ pinSingle: c.pinSingle, emailSingle: c.emailSingle, singleSize: c.singleSize, downloadCapTotal: c.downloadCapTotal, downloadAllowedEmails: c.downloadAllowedEmails }}
        />
        {sets.length > 0 && (
          <>
            <p className="label mt-6">Downloads per set</p>
            <p className="text-xs text-neutral-500 mb-2">Turn downloads off for a set, for example a sneak peek. These save straight away.</p>
            {sets.map((s) => (
              <label key={s.id} className={check}>
                <input type="checkbox" className={box} checked={s.downloadEnabled} onChange={() => toggleSet(s)} />
                <span className="text-sm">{s.name}</span>
              </label>
            ))}
          </>
        )}
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="font-display text-lg mb-1">Extra expiry reminders</h2>
        <p className="text-xs text-neutral-500 mb-4">
          The first reminder is set under General. Add up to two more here. You also get a notification when a collection is about to expire, with a link to extend it.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="label">Second reminder (days before, empty = off)</span>
            <input type="number" min={0} max={60} className="input" value={c.expiryReminderDays2 ?? ""} onChange={(e) => set("expiryReminderDays2", e.target.value === "" ? null : Number(e.target.value))} />
          </label>
          <label className="block">
            <span className="label">Third reminder (days before, empty = off)</span>
            <input type="number" min={0} max={60} className="input" value={c.expiryReminderDays3 ?? ""} onChange={(e) => set("expiryReminderDays3", e.target.value === "" ? null : Number(e.target.value))} />
          </label>
        </div>
        <label className="block mt-4">
          <span className="label">Your own note in the reminder email (optional)</span>
          <textarea className="input" rows={3} value={c.expiryReminderText} onChange={(e) => set("expiryReminderText", e.target.value)} />
        </label>
        <label className={check}>
          <input type="checkbox" className={box} checked={c.expiryReminderIncludePin} onChange={(e) => set("expiryReminderIncludePin", e.target.checked)} />
          <span className="text-sm">Include the download PIN in the reminder</span>
        </label>
        <label className={check}>
          <input type="checkbox" className={box} checked={c.expiryReminderIncludePassword} onChange={(e) => set("expiryReminderIncludePassword", e.target.checked)} />
          <span className="text-sm">Include the gallery password in the reminder</span>
        </label>
        <SaveRow
          card="expiry"
          body={{
            expiryReminderDays2: c.expiryReminderDays2,
            expiryReminderDays3: c.expiryReminderDays3,
            expiryReminderText: c.expiryReminderText,
            expiryReminderIncludePin: c.expiryReminderIncludePin,
            expiryReminderIncludePassword: c.expiryReminderIncludePassword,
          }}
        />
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="font-display text-lg mb-1">Tags and client</h2>
        <p className="text-xs text-neutral-500 mb-4">Tags help you filter your collections. Linking a client shows this gallery on their contact page.</p>
        <label className="block">
          <span className="label">Tags (comma separated)</span>
          <input className="input" value={c.tags} onChange={(e) => set("tags", e.target.value)} placeholder="wedding, 2026, lakeside" data-testid="tags-input" />
        </label>
        {allTags.filter((t) => !tags.includes(t)).length > 0 && (
          <div className="flex flex-wrap gap-2 mt-2">
            {allTags
              .filter((t) => !tags.includes(t))
              .slice(0, 12)
              .map((t) => (
                <button key={t} type="button" className="text-xs rounded-full border border-neutral-200 px-3 py-1.5 hover:bg-neutral-50" onClick={() => set("tags", [...tags, t].join(", "))}>
                  + {t}
                </button>
              ))}
          </div>
        )}
        <label className="block mt-4">
          <span className="label">Client</span>
          <select className="input" value={c.contactId ?? ""} onChange={(e) => set("contactId", e.target.value || null)}>
            <option value="">No client linked</option>
            {contacts.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name || k.email}
                {k.name && k.email ? ` (${k.email})` : ""}
              </option>
            ))}
          </select>
        </label>
        <SaveRow card="organise" body={{ tags: c.tags, contactId: c.contactId }} />
      </section>
    </div>
  );
}

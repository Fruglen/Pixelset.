"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ALL_COUNTRIES } from "@/lib/store-rules";

// Store build 2026-12-11: choose a print lab, see honestly whether it is
// connected, and set how lab orders are made (colour correction, packaging,
// shipping speed, where pickup and at-cost orders are sent).

export type LabInfo = {
  id: string;
  name: string;
  regions: string;
  ready: boolean;
  mode: "live" | "test" | null;
  missing: string[];
  colorCorrection: string;
  packaging: { id: string; label: string }[];
  needsEndpoint: boolean;
  needsEmail: boolean;
};
type Address = { name: string; line1: string; line2: string; city: string; region: string; postal: string; country: string; phone: string };

export default function LabSettings({
  labs,
  directory,
  initial,
}: {
  labs: LabInfo[];
  directory: { name: string; region: string; via: string; api: boolean }[];
  initial: { labEnabled: boolean; labProvider: string; labEmail: string; labEndpoint: string; labColorCorrection: boolean; labPackaging: string; labShipSpeed: string; studioAddress: Address };
}) {
  const router = useRouter();
  const [s, setS] = useState(initial);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const choice = s.labProvider || "auto";
  const lab = labs.find((l) => l.id === choice) ?? null;
  const anyReady = labs.some((l) => l.ready && (l.id === "whcc" || l.id === "prodigi"));
  const connected = s.labEnabled && (choice === "auto" ? anyReady : !!lab?.ready && (!lab.needsEmail || !!s.labEmail) && (!lab.needsEndpoint || !!s.labEndpoint));
  const packs = choice === "auto" ? labs.flatMap((l) => l.packaging) : lab?.packaging ?? [];
  const addr = (patch: Partial<Address>) => setS({ ...s, studioAddress: { ...s.studioAddress, ...patch } });

  async function save() {
    setNote(null);
    const res = await fetch("/api/store/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(s) });
    const json = await res.json().catch(() => ({}));
    setNote({ ok: res.ok, text: res.ok ? "Lab settings saved." : json.error || "Could not save" });
    router.refresh();
  }

  return (
    <div className="card p-5 space-y-4" data-testid="lab-settings">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Print lab</h2>
        <span className={`text-xs px-2 py-1 rounded-full ${connected ? "bg-green-50 text-green-700" : "bg-amber-50 text-amber-800"}`} data-testid="lab-settings-status">
          {!s.labEnabled ? "Lab printing is off" : connected ? (lab?.mode === "test" || (choice === "auto" && labs.some((l) => l.ready && l.mode === "test")) ? "Connected (test mode)" : "Connected") : "Lab not connected yet"}
        </span>
      </div>
      <p className="text-sm text-neutral-500">
        Products on a lab price sheet are printed and shipped for you. A paid order goes to the lab by itself after your review time; you only step in
        if you want to change something. Orders with both lab items and your own items are split for you.
      </p>
      <label className="flex items-center gap-3 min-h-[44px] text-sm cursor-pointer">
        <input type="checkbox" className="h-5 w-5" checked={s.labEnabled} onChange={(e) => setS({ ...s, labEnabled: e.target.checked })} data-testid="lab-enabled" />
        Send lab products to a print lab
      </label>

      <div>
        <label className="label" htmlFor="lab-provider">Which lab</label>
        <select id="lab-provider" className="input" value={choice} onChange={(e) => setS({ ...s, labProvider: e.target.value })} data-testid="lab-provider">
          <option value="auto">Pick for me by where the order is going</option>
          {labs.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <p className="text-xs text-neutral-500 mt-1">
          {choice === "auto" ? "WHCC prints orders for the United States and Canada; Prodigi prints for everywhere else. Each needs its own connection." : lab?.regions}
        </p>
      </div>

      {(choice === "auto" ? labs.filter((l) => l.id === "whcc" || l.id === "prodigi") : lab ? [lab] : []).map((l) => (
        <div key={l.id} className={`rounded-md p-3 text-sm ${l.ready ? "bg-green-50 text-green-800" : "bg-amber-50 text-amber-900"}`} data-testid={`lab-state-${l.id}`}>
          <p className="font-medium">
            {l.name}: {l.ready ? (l.mode === "test" ? "connected in test mode. Orders go to its test system, nothing is printed or billed." : "connected.") : "Lab not connected yet"}
          </p>
          {!l.ready && (
            <p className="text-xs mt-1">
              Orders are saved and wait safely; nothing is sent or printed, and clients are never told it was. Still needed on the server: {l.missing.join(", ") || "its key"}.
            </p>
          )}
        </div>
      ))}

      {(lab?.needsEmail || lab?.needsEndpoint) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {lab.needsEmail && (
            <div>
              <label className="label">Where the lab takes orders (email)</label>
              <input className="input" type="email" value={s.labEmail} onChange={(e) => setS({ ...s, labEmail: e.target.value })} placeholder="orders@yourlab.com" />
            </div>
          )}
          {lab.needsEndpoint && (
            <div>
              <label className="label">Lab order address (https)</label>
              <input className="input" value={s.labEndpoint} onChange={(e) => setS({ ...s, labEndpoint: e.target.value })} placeholder="https://lab.example.com/orders" />
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="label" htmlFor="lab-cc">Colour correction</label>
          <select id="lab-cc" className="input" value={s.labColorCorrection ? "on" : "off"} onChange={(e) => setS({ ...s, labColorCorrection: e.target.value === "on" })} data-testid="lab-cc-default">
            <option value="off">Off: print my files as they are</option>
            <option value="on">On: the lab corrects colour</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="lab-pk">Packaging</label>
          <select id="lab-pk" className="input" value={s.labPackaging} onChange={(e) => setS({ ...s, labPackaging: e.target.value })} data-testid="lab-pack-default">
            <option value="">Standard</option>
            {packs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="lab-sp">Shipping speed</label>
          <select id="lab-sp" className="input" value={s.labShipSpeed} onChange={(e) => setS({ ...s, labShipSpeed: e.target.value })}>
            <option value="economy">Economy</option>
            <option value="expedited">Faster</option>
            <option value="express">Fastest</option>
          </select>
        </div>
      </div>
      <p className="text-xs text-neutral-500">
        These are your defaults. You can change colour correction and packaging on any single order while it waits. Parcels sent to clients never show
        the lab&rsquo;s name or what you paid.
      </p>

      <fieldset className="space-y-2">
        <legend className="label">Your studio address</legend>
        <p className="text-xs text-neutral-500">Used for pickup orders and for prints you order for yourself at cost.</p>
        <input className="input" placeholder="Studio or your name" value={s.studioAddress.name} onChange={(e) => addr({ name: e.target.value })} />
        <input className="input" placeholder="Street address" value={s.studioAddress.line1} onChange={(e) => addr({ line1: e.target.value })} data-testid="studio-line1" />
        <div className="grid grid-cols-2 gap-2">
          <input className="input" placeholder="Town or city" value={s.studioAddress.city} onChange={(e) => addr({ city: e.target.value })} />
          <input className="input" placeholder="State or province" value={s.studioAddress.region} onChange={(e) => addr({ region: e.target.value.toUpperCase() })} />
          <input className="input" placeholder="ZIP or postcode" value={s.studioAddress.postal} onChange={(e) => addr({ postal: e.target.value })} />
          <select className="input" aria-label="Country" value={s.studioAddress.country || "US"} onChange={(e) => addr({ country: e.target.value })}>
            {ALL_COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </fieldset>

      <div className="flex items-center gap-3">
        <button type="button" className="btn-primary min-h-[44px]" onClick={save} data-testid="lab-save">
          Save lab settings
        </button>
        {note && <span className={`text-sm ${note.ok ? "text-green-600" : "text-red-600"}`}>{note.text}</span>}
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer min-h-[44px] flex items-center text-neutral-600">Labs you can use ({directory.length})</summary>
        <div className="divide-y divide-neutral-100 border border-neutral-100 rounded-md mt-1" data-testid="lab-directory">
          {directory.map((d) => (
            <div key={d.name} className="px-3 py-2 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3">
              <span className="font-medium sm:w-40">{d.name}</span>
              <span className="text-xs text-neutral-500 flex-1">{d.region}</span>
              <span className="text-xs text-neutral-600">{d.api ? "Orders sent automatically" : "Order sheet emailed to the lab; you add tracking"}</span>
            </div>
          ))}
        </div>
        <p className="text-xs text-neutral-500 mt-2">
          Labs marked &ldquo;order sheet emailed&rdquo; do not offer a way for software to place orders, so Pixora emails them a complete order sheet with
          print files, sizes, options and the delivery address. Choose &ldquo;Email order sheet&rdquo; above and enter the lab&rsquo;s order email.
        </p>
      </details>
    </div>
  );
}

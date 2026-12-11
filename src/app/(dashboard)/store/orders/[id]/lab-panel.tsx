"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Lab fulfilment on the order page (Store build, labs builder, Dec 11).
// Each lab order shows where it stands: held for the order delay ("Goes to
// the lab at …" with Send now), waiting for a lab account, sent, and its
// timeline. Before it goes, the photographer can edit the ship-to address,
// quantities and a note to the lab, or cancel it. After it goes, they move
// it along by hand (with tracking) until the lab reports back itself.

const LABELS: Record<string, string> = {
  QUEUED: "Queued",
  SENT: "Sent to lab",
  IN_PRODUCTION: "In production",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
  REPRINT_REQUESTED: "Reprint, not sent yet",
  CANCELLED: "Cancelled",
};
const STATUS_STYLE: Record<string, string> = {
  QUEUED: "bg-amber-50 text-amber-700",
  REPRINT_REQUESTED: "bg-violet-50 text-violet-700",
  SENT: "bg-blue-50 text-blue-700",
  IN_PRODUCTION: "bg-blue-50 text-blue-700",
  SHIPPED: "bg-emerald-50 text-emerald-700",
  DELIVERED: "bg-emerald-50 text-emerald-700",
  CANCELLED: "bg-neutral-100 text-neutral-500",
};
const NEXT_STATUSES = ["SENT", "IN_PRODUCTION", "SHIPPED", "DELIVERED"];
const SOURCE: Record<string, string> = { SYSTEM: "Pixora", PHOTOGRAPHER: "You", LAB: "Lab" };

type ShipTo = { name: string; line1: string; line2: string; city: string; state: string; zip: string; country: string; email: string; phone: string };

export interface LabOrderView {
  id: string;
  status: string;
  lab: string;
  kind: "api" | "email";
  isReprint: boolean;
  sentAt: string;
  response: string;
  createdAt: string;
  trackingNumber: string;
  carrier: string;
  labReference: string;
  holdUntil: string;
  ready: { ok: boolean; note: string };
  colorCorrection: { supported: boolean; note: string };
  packaging: string;
  whiteLabel: boolean;
  sheet: {
    shipTo: ShipTo;
    note: string;
    items: { itemId: string; product: string; size: string; frame: string; quantity: number; colorCorrect: boolean; sku: string; filename: string; source: string }[];
  } | null;
  events: { id: string; status: string; note: string; source: string; at: string }[];
}

async function post(orderId: string, body: Record<string, unknown>) {
  const res = await fetch(`/api/store/orders/${orderId}/lab`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, json };
}

export default function LabPanel({
  orderId,
  labOrders,
  hasLabItems,
  canCreate,
  held,
  atCost,
  labCount,
}: {
  orderId: string;
  labOrders: LabOrderView[];
  hasLabItems: boolean;
  canCreate: boolean;
  held?: boolean;
  atCost?: boolean;
  labCount: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  if (!hasLabItems && labOrders.length === 0) return null;

  async function run(key: string, body: Record<string, unknown>) {
    setBusy(key);
    setMessage("");
    const r = await post(orderId, body);
    setBusy("");
    setMessage(r.json.detail || r.json.error || (r.ok ? "Done." : "Something went wrong"));
    router.refresh();
  }

  return (
    <div className="card p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <p className="label !mb-0">Sent to the lab</p>
          <p className="text-xs text-neutral-500">
            {labCount} item{labCount === 1 ? "" : "s"} printed by the lab{atCost ? ", your own order at lab cost" : ""}
          </p>
        </div>
        {canCreate && (
          <button className="btn-primary min-h-[44px]" disabled={busy === "create"} onClick={() => run("create", { action: "create" })}>
            {busy === "create" ? "Making…" : "Make lab order"}
          </button>
        )}
      </div>
      {held && (
        <p className="text-xs rounded-md bg-amber-50 text-amber-800 px-3 py-2">
          The client hasn&rsquo;t paid yet. The lab order goes out once the payment is received.
        </p>
      )}
      {message && <p className="text-sm text-neutral-700 rounded-md bg-neutral-50 px-3 py-2">{message}</p>}
      {labOrders.length === 0 && !canCreate && <p className="text-sm text-neutral-500">No lab order yet.</p>}
      {labOrders.map((lo) => (
        <LabOrderCard key={lo.id} orderId={orderId} lo={lo} busy={busy} run={run} held={Boolean(held)} />
      ))}
    </div>
  );
}

function LabOrderCard({
  orderId,
  lo,
  busy,
  run,
  held,
}: {
  orderId: string;
  lo: LabOrderView;
  busy: string;
  run: (key: string, body: Record<string, unknown>) => Promise<void>;
  held: boolean;
}) {
  const router = useRouter();
  const pending = lo.status === "QUEUED" || lo.status === "REPRINT_REQUESTED";
  const [editing, setEditing] = useState(false);
  const [ship, setShip] = useState<ShipTo>(lo.sheet?.shipTo ?? { name: "", line1: "", line2: "", city: "", state: "", zip: "", country: "", email: "", phone: "" });
  const [note, setNote] = useState(lo.sheet?.note ?? "");
  const [qty, setQty] = useState<Record<string, string>>(Object.fromEntries((lo.sheet?.items ?? []).map((i) => [i.itemId, String(i.quantity)])));
  const [removed, setRemoved] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [status, setStatus] = useState(NEXT_STATUSES.find((s) => NEXT_STATUSES.indexOf(s) > NEXT_STATUSES.indexOf(lo.status)) ?? "DELIVERED");
  const [tracking, setTracking] = useState(lo.trackingNumber);
  const [carrier, setCarrier] = useState(lo.carrier);
  const [showSheet, setShowSheet] = useState(false);

  async function saveEdit() {
    setError("");
    const res = await post(orderId, {
      action: "edit",
      labOrderId: lo.id,
      shipTo: ship,
      note,
      items: (lo.sheet?.items ?? []).map((i) => ({ itemId: i.itemId, quantity: Number(qty[i.itemId] || i.quantity), remove: removed.includes(i.itemId) })),
    });
    if (!res.ok) return setError(res.json.error || "Could not save");
    setEditing(false);
    router.refresh();
  }

  const field = (k: keyof ShipTo, label: string, cls = "") => (
    <div className={cls}>
      <label className="label" htmlFor={`${lo.id}-${k}`}>
        {label}
      </label>
      <input id={`${lo.id}-${k}`} className="input min-h-[44px]" value={ship[k]} onChange={(e) => setShip({ ...ship, [k]: e.target.value })} />
    </div>
  );
  const shipLine = lo.sheet
    ? [lo.sheet.shipTo.name, lo.sheet.shipTo.line1, lo.sheet.shipTo.line2, [lo.sheet.shipTo.city, lo.sheet.shipTo.state, lo.sheet.shipTo.zip].filter(Boolean).join(" "), lo.sheet.shipTo.country]
        .filter(Boolean)
        .join(", ")
    : "";

  return (
    <div className="border border-neutral-200 rounded-lg p-3 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{lo.lab}</span>
        {lo.isReprint && <span className="text-xs px-2 py-0.5 rounded-full bg-violet-50 text-violet-700">Reprint</span>}
        <span className={`text-xs px-2 py-0.5 rounded-full ${STATUS_STYLE[lo.status] ?? "bg-neutral-100 text-neutral-600"}`}>{LABELS[lo.status] ?? lo.status}</span>
        <span className="text-xs text-neutral-400">{lo.kind === "api" ? "through the lab's API" : "by email"}</span>
        {lo.sentAt && <span className="text-xs text-neutral-400">sent {lo.sentAt}</span>}
        {lo.labReference && <span className="text-xs text-neutral-400">lab ref {lo.labReference}</span>}
      </div>

      {pending && lo.holdUntil && !held && (
        <p className="text-sm rounded-md bg-amber-50 text-amber-900 px-3 py-2">
          Goes to the lab at <span className="font-medium">{lo.holdUntil}</span>. You can edit it until then, or send it now.
        </p>
      )}
      {pending && !lo.ready.ok && (
        <p className="text-sm rounded-md bg-neutral-50 text-neutral-700 px-3 py-2">
          {lo.lab}: {lo.ready.note}.{" "}
          <a className="underline" href="/store/settings#lab-connections">
            Connect it in Store settings
          </a>
        </p>
      )}
      {pending && lo.ready.ok && <p className="text-xs text-neutral-500">{lo.ready.note}</p>}
      {lo.response && pending && <p className="text-xs text-neutral-500">Last attempt: {lo.response}</p>}
      {lo.trackingNumber && (
        <p className="text-xs text-neutral-600">
          Tracking: {lo.carrier ? `${lo.carrier} ` : ""}
          <span className="font-mono">{lo.trackingNumber}</span>
        </p>
      )}

      {lo.sheet && !editing && (
        <div className="text-sm space-y-1">
          <ul className="space-y-1">
            {lo.sheet.items.map((i) => (
              <li key={i.itemId} className="flex flex-wrap gap-x-2 text-neutral-700">
                <span>
                  {i.quantity} × {i.product}
                  {i.size ? `, ${i.size}` : ""}
                  {i.frame ? `, ${i.frame}` : ""}
                </span>
                <span className="text-xs text-neutral-400">{i.filename}</span>
                {i.source === "render" && <span className="text-xs text-neutral-400">finished design file</span>}
                {i.colorCorrect && (
                  <span className={`text-xs ${lo.colorCorrection.supported ? "text-emerald-700" : "text-amber-700"}`}>
                    {lo.colorCorrection.supported ? "colour correction asked for" : "colour correction not available at this lab"}
                  </span>
                )}
                {!i.sku && lo.kind === "api" && <span className="text-xs text-red-600">no lab product code</span>}
              </li>
            ))}
          </ul>
          <p className="text-xs text-neutral-500">Ships to: {shipLine || "no address yet"}</p>
          {lo.sheet.note && <p className="text-xs text-neutral-500">Note to the lab: {lo.sheet.note}</p>}
          {lo.sheet.items.some((i) => i.colorCorrect) && !lo.colorCorrection.supported && <p className="text-xs text-amber-700">{lo.colorCorrection.note}</p>}
          {lo.whiteLabel && <p className="text-xs text-neutral-500">White label packaging: {lo.packaging}</p>}
        </div>
      )}

      {editing && lo.sheet && (
        <div className="space-y-3 border-t border-neutral-100 pt-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {field("name", "Name", "sm:col-span-2")}
            {field("line1", "Street", "sm:col-span-2")}
            {field("line2", "Apartment, suite (optional)", "sm:col-span-2")}
            {field("city", "City")}
            {field("state", "State or province")}
            {field("zip", "ZIP or postal code")}
            {field("country", "Country code (US, CA, GB…)")}
            {field("phone", "Phone (optional)")}
            {field("email", "Email (optional)")}
          </div>
          <div className="space-y-2">
            <p className="label">Items</p>
            {lo.sheet.items.map((i) => (
              <div key={i.itemId} className={`flex items-center gap-2 ${removed.includes(i.itemId) ? "opacity-40" : ""}`}>
                <input
                  aria-label={`Quantity of ${i.product}`}
                  type="number"
                  min={1}
                  max={500}
                  className="input !w-20 min-h-[44px]"
                  value={qty[i.itemId] ?? ""}
                  onChange={(e) => setQty({ ...qty, [i.itemId]: e.target.value })}
                  disabled={removed.includes(i.itemId)}
                />
                <span className="text-sm flex-1 min-w-0">
                  {i.product}
                  {i.size ? `, ${i.size}` : ""} <span className="text-xs text-neutral-400 break-all">{i.filename}</span>
                </span>
                <button
                  type="button"
                  className="btn-secondary min-h-[44px]"
                  onClick={() => setRemoved(removed.includes(i.itemId) ? removed.filter((x) => x !== i.itemId) : [...removed, i.itemId])}
                >
                  {removed.includes(i.itemId) ? "Keep" : "Remove"}
                </button>
              </div>
            ))}
          </div>
          <div>
            <label className="label" htmlFor={`${lo.id}-note`}>
              Note to the lab (optional)
            </label>
            <textarea id={`${lo.id}-note`} className="input h-20" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary min-h-[44px]" onClick={saveEdit}>
              Save changes
            </button>
            <button className="btn-secondary min-h-[44px]" onClick={() => setEditing(false)}>
              Close
            </button>
          </div>
        </div>
      )}

      {pending && !editing && (
        <div className="flex flex-wrap gap-2">
          <button
            className="btn-primary min-h-[44px]"
            disabled={busy === `send-${lo.id}` || held || !lo.ready.ok}
            onClick={() => run(`send-${lo.id}`, { action: "send", labOrderId: lo.id })}
          >
            {busy === `send-${lo.id}` ? "Sending…" : lo.holdUntil ? "Send now" : lo.isReprint ? "Send reprint" : "Send to lab"}
          </button>
          {lo.sheet && (
            <button className="btn-secondary min-h-[44px]" onClick={() => setEditing(true)}>
              Edit before it goes
            </button>
          )}
          <button
            className="btn-danger min-h-[44px]"
            disabled={busy === `cancel-${lo.id}`}
            onClick={() => {
              if (confirm("Cancel this lab order? Nothing has been sent to the lab yet.")) void run(`cancel-${lo.id}`, { action: "cancel", labOrderId: lo.id });
            }}
          >
            Cancel lab order
          </button>
        </div>
      )}

      {!pending && lo.status !== "CANCELLED" && lo.status !== "DELIVERED" && (
        <div className="border-t border-neutral-100 pt-3 space-y-2">
          <p className="text-xs text-neutral-500">{lo.kind === "email" ? "The lab replies by email. " : ""}Update the status here as the lab reports back.</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select aria-label="New status" className="input min-h-[44px]" value={status} onChange={(e) => setStatus(e.target.value)}>
              {NEXT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {LABELS[s]}
                </option>
              ))}
            </select>
            <input aria-label="Carrier" className="input min-h-[44px]" placeholder="Carrier (optional)" value={carrier} onChange={(e) => setCarrier(e.target.value)} />
            <input aria-label="Tracking number" className="input min-h-[44px]" placeholder="Tracking (optional)" value={tracking} onChange={(e) => setTracking(e.target.value)} />
          </div>
          <button
            className="btn-secondary min-h-[44px]"
            disabled={busy === `status-${lo.id}`}
            onClick={() => run(`status-${lo.id}`, { action: "setStatus", labOrderId: lo.id, status, trackingNumber: tracking, carrier })}
          >
            Update status
          </button>
        </div>
      )}

      <ol className="border-l border-neutral-200 ml-1.5 space-y-2 py-1">
        {lo.events.map((e) => (
          <li key={e.id} className="pl-3 relative text-xs">
            <span className="absolute -left-[4.5px] top-1 h-2 w-2 rounded-full bg-neutral-400" />
            <span className="font-medium">{LABELS[e.status] ?? e.status}</span>
            <span className="text-neutral-400">
              {" "}
              · {e.at} · {SOURCE[e.source] ?? e.source}
            </span>
            {e.note && <p className="text-neutral-500 break-words">{e.note}</p>}
          </li>
        ))}
        {lo.events.length === 0 && <li className="pl-3 text-xs text-neutral-400">No timeline events yet.</li>}
      </ol>
      {lo.sheet && (
        <button type="button" className="text-xs underline text-neutral-500 min-h-[44px]" onClick={() => setShowSheet(!showSheet)}>
          {showSheet ? "Hide order sheet" : "Show order sheet"}
        </button>
      )}
      {showSheet && lo.sheet && <pre className="text-[11px] bg-neutral-50 rounded p-3 overflow-x-auto">{JSON.stringify(lo.sheet, null, 2)}</pre>}
    </div>
  );
}

const SELF_LABEL: Record<string, string> = { NOT_STARTED: "To do", IN_PRODUCTION: "Making it", SHIPPED: "Shipped or handed over", DELIVERED: "Delivered" };

/** The photographer's own half of a mixed order, with its own status. */
export function SelfHalfCard({
  orderId,
  status,
  items,
  events,
}: {
  orderId: string;
  status: string;
  items: { id: string; label: string; qty: number; filename: string }[];
  events: { id: string; status: string; note: string; at: string }[];
}) {
  const router = useRouter();
  const [value, setValue] = useState(status);
  const [busy, setBusy] = useState(false);
  async function save(next: string) {
    setValue(next);
    setBusy(true);
    await post(orderId, { action: "selfStatus", status: next });
    setBusy(false);
    router.refresh();
  }
  return (
    <div className="card p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <p className="label !mb-0">Made by you</p>
          <p className="text-xs text-neutral-500">
            {items.length} item{items.length === 1 ? "" : "s"} you fulfil yourself; the lab doesn&rsquo;t get these
          </p>
        </div>
        <span
          className={`text-xs px-2 py-0.5 rounded-full ${value === "DELIVERED" || value === "SHIPPED" ? "bg-emerald-50 text-emerald-700" : value === "IN_PRODUCTION" ? "bg-blue-50 text-blue-700" : "bg-amber-50 text-amber-700"}`}
        >
          {SELF_LABEL[value] ?? value}
        </span>
      </div>
      <ul className="text-sm space-y-1">
        {items.map((i) => (
          <li key={i.id} className="text-neutral-700">
            {i.qty} × {i.label} <span className="text-xs text-neutral-400 break-all">{i.filename}</span>
          </li>
        ))}
      </ul>
      <div>
        <label className="label" htmlFor="self-status">
          Your half
        </label>
        <select id="self-status" className="input min-h-[44px] sm:max-w-xs" value={value} disabled={busy} onChange={(e) => save(e.target.value)}>
          {Object.entries(SELF_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {events.length > 0 && (
        <ol className="border-l border-neutral-200 ml-1.5 space-y-1 py-1">
          {events.map((e) => (
            <li key={e.id} className="pl-3 relative text-xs">
              <span className="absolute -left-[4.5px] top-1 h-2 w-2 rounded-full bg-neutral-400" />
              <span className="font-medium">{SELF_LABEL[e.status] ?? e.status}</span>
              <span className="text-neutral-400"> · {e.at}</span>
              {e.note && <p className="text-neutral-500">{e.note}</p>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

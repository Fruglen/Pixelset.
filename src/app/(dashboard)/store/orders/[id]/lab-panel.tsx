"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Store build 2026-12-11: the lab side of an order. Shows honestly whether a
// lab is connected, holds the order for review, and lets the photographer
// swap in a retouched photo, change crop, colour correction and packaging,
// send now, check progress, or ask for a reprint.

const LABELS: Record<string, string> = {
  QUEUED: "Waiting to be sent",
  SENT: "Sent to lab",
  IN_PRODUCTION: "Being printed",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
  REPRINT_REQUESTED: "Reprint waiting",
  REJECTED: "Lab needs a fix",
  CANCELLED: "Cancelled by lab",
};
const TONE: Record<string, string> = {
  QUEUED: "bg-amber-50 text-amber-800",
  REPRINT_REQUESTED: "bg-violet-50 text-violet-700",
  SENT: "bg-blue-50 text-blue-700",
  IN_PRODUCTION: "bg-blue-50 text-blue-700",
  SHIPPED: "bg-green-50 text-green-700",
  DELIVERED: "bg-green-50 text-green-700",
  REJECTED: "bg-red-50 text-red-700",
  CANCELLED: "bg-neutral-100 text-neutral-600",
};

export interface LabOrderView {
  id: string;
  status: string;
  lab: string;
  provider: string;
  payload: string;
  isReprint: boolean;
  sentAt: string;
  response: string;
  createdAt: string;
  trackingNumber: string;
  trackingUrl: string;
  carrier: string;
  labReference: string;
  costLabel: string;
  events: { id: string; status: string; note: string; source: string; at: string }[];
}
export interface LabItemView {
  id: string;
  label: string;
  photoName: string;
  photoUrl: string;
  cropMode: string;
  isDesign: boolean;
}

const SOURCE: Record<string, string> = { SYSTEM: "Pixora", PHOTOGRAPHER: "You", LAB: "Lab" };
const HOLDS: [number, string][] = [
  [6, "6 hours"],
  [12, "12 hours"],
  [24, "1 day"],
  [48, "2 days"],
  [72, "3 days"],
  [168, "1 week"],
];

export default function LabPanel({
  orderId,
  labOrders,
  hasLabItems,
  connected,
  connectionLabel,
  connectionNote,
  held,
  holdUntil,
  items,
  photos,
  colorCorrection,
  colorDefault,
  colorSupport,
  packaging,
  packagingDefault,
  packagingOptions,
  pickup,
  pickupReadyAt,
  atCost,
  fulfillment,
}: {
  orderId: string;
  labOrders: LabOrderView[];
  hasLabItems: boolean;
  connected: boolean;
  connectionLabel: string;
  connectionNote: string;
  held?: boolean; // waiting for payment
  holdUntil: string; // "" = no review hold running
  items: LabItemView[];
  photos: { id: string; filename: string }[];
  colorCorrection: string;
  colorDefault: boolean;
  colorSupport: string;
  packaging: string;
  packagingDefault: string;
  packagingOptions: { id: string; label: string }[];
  pickup: boolean;
  pickupReadyAt: string;
  atCost: boolean;
  fulfillment: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [swap, setSwap] = useState<Record<string, string>>({});
  const [manual, setManual] = useState<{ id: string; status: string; tracking: string; carrier: string } | null>(null);
  const [showPayload, setShowPayload] = useState("");

  async function act(action: string, extra: Record<string, unknown> = {}) {
    setBusy(action);
    setMsg(null);
    const res = await fetch(`/api/store/orders/${orderId}/lab`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...extra }) });
    const json = await res.json().catch(() => ({}));
    setBusy("");
    setMsg({ ok: res.ok, text: json.detail || json.error || (res.ok ? "Done." : "That did not work.") });
    router.refresh();
  }

  if (!hasLabItems && !pickup) return null;
  const waiting = labOrders.filter((l) => ["QUEUED", "REPRINT_REQUESTED", "REJECTED"].includes(l.status));
  const editable = hasLabItems && (waiting.length > 0 || labOrders.length === 0);
  const sentAny = labOrders.some((l) => ["SENT", "IN_PRODUCTION", "SHIPPED", "DELIVERED"].includes(l.status));

  return (
    <div className="card p-4 space-y-4" data-testid="lab-panel">
      {pickup && (
        <div className="border border-neutral-200 rounded-lg p-3 space-y-2" data-testid="pickup-panel">
          <p className="label !mb-0">Pickup order</p>
          <p className="text-sm text-neutral-600">
            The client collects this order from you. {hasLabItems ? "Lab items are sent to your studio address, not to the client. " : ""}
            {pickupReadyAt ? `You told the client it was ready on ${pickupReadyAt}.` : "When it is ready, let them know with one tap."}
          </p>
          <button className="btn-primary min-h-[44px]" disabled={busy !== "" || held} onClick={() => act("pickupReady")} data-testid="pickup-ready">
            {pickupReadyAt ? "Send the ready email again" : "Tell the client it is ready"}
          </button>
          {held && <p className="text-xs text-neutral-500">Waiting for payment first.</p>}
        </div>
      )}

      {hasLabItems && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="label !mb-0">Lab printing{fulfillment === "MIXED" ? " (part of this order)" : ""}</p>
            <span className={`text-xs px-2 py-1 rounded-full ${connected ? "bg-green-50 text-green-700" : "bg-amber-50 text-amber-800"}`} data-testid="lab-connection">
              {connectionLabel}
            </span>
          </div>
          <p className="text-sm text-neutral-500">{connectionNote}</p>
          {fulfillment === "MIXED" && <p className="text-xs text-neutral-500">This order is split: the lab prints and ships its items, and you send the rest yourself. The client is told about each part.</p>}
          {atCost && <p className="text-xs text-neutral-500">This is your own order at lab cost. It ships to your studio and is not counted as a sale.</p>}

          {held && <p className="text-sm text-amber-800 bg-amber-50 rounded-md p-3">Waiting for payment. The lab order is sent by itself as soon as the order is paid{holdUntil ? " and your review time has passed" : ""}.</p>}
          {!held && holdUntil && waiting.length > 0 && (
            <div className="bg-amber-50 rounded-md p-3 text-sm space-y-2" data-testid="lab-hold">
              <p className="text-amber-900">
                On hold for your review until <span className="font-medium">{holdUntil}</span>. After that it goes to the lab by itself.
              </p>
              <p className="text-xs text-amber-900/80">Use this time to swap in a retouched photo or change the crop below.</p>
            </div>
          )}

          {editable && (
            <div className="flex flex-wrap items-center gap-2">
              <button className="btn-primary min-h-[44px]" disabled={busy !== "" || held || labOrders.length === 0} onClick={() => act("send")} data-testid="lab-send">
                {busy === "send" ? "Sending..." : "Send to lab now"}
              </button>
              {labOrders.length === 0 && (
                <button className="btn-secondary min-h-[44px]" disabled={busy !== ""} onClick={() => act("create")}>
                  Prepare lab order
                </button>
              )}
              <label className="sr-only" htmlFor="lab-hold-for">Hold for longer</label>
              <select id="lab-hold-for" className="input !w-auto min-h-[44px]" value="" disabled={busy !== "" || waiting.length === 0} onChange={(e) => e.target.value && act("hold", { hours: Number(e.target.value) })} data-testid="lab-hold-select">
                <option value="">Hold for longer...</option>
                {HOLDS.map(([h, label]) => (
                  <option key={h} value={h}>
                    Hold {label} from now
                  </option>
                ))}
              </select>
            </div>
          )}
          {msg && (
            <p className={`text-sm ${msg.ok ? "text-green-700" : "text-red-600"}`} data-testid="lab-msg">
              {msg.text}
            </p>
          )}

          {editable && (
            <div className="border border-neutral-100 rounded-lg p-3 space-y-3">
              <p className="text-sm font-medium">Before it prints</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label" htmlFor="lab-colour">Colour correction by the lab</label>
                  <select id="lab-colour" className="input" value={colorCorrection} disabled={busy !== ""} onChange={(e) => act("options", { colorCorrection: e.target.value })} data-testid="lab-colour">
                    <option value="">Store setting ({colorDefault ? "on" : "off"})</option>
                    <option value="on">On for this order</option>
                    <option value="off">Off for this order</option>
                  </select>
                  <p className="text-xs text-neutral-500 mt-1">
                    {colorSupport === "yes"
                      ? "The lab adjusts colour and density by eye. Leave it off for photos you have already edited."
                      : colorSupport === "per-product"
                        ? "Sent to the lab as an option on each product that offers it. Leave it off for photos you have already edited."
                        : "This lab prints files as sent, so this is passed along as a note only."}
                  </p>
                </div>
                <div>
                  <label className="label" htmlFor="lab-pack">Packaging</label>
                  <select id="lab-pack" className="input" value={packaging} disabled={busy !== "" || packagingOptions.length === 0} onChange={(e) => act("options", { packaging: e.target.value })} data-testid="lab-packaging">
                    <option value="">Store setting ({packagingOptions.find((p) => p.id === packagingDefault)?.label ?? "standard"})</option>
                    <option value="standard">Standard</option>
                    {packagingOptions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-neutral-500 mt-1">{packagingOptions.length ? "Gift packaging is added by the lab. Parcels never carry the lab's name or prices." : "This lab has one kind of packaging."}</p>
                </div>
              </div>
              {items.map((it) => (
                <div key={it.id} className="flex flex-col sm:flex-row sm:items-center gap-2 border-t border-neutral-100 pt-3" data-testid="lab-item">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={it.photoUrl} alt="" className="h-12 w-12 rounded object-cover shrink-0" />
                  <div className="flex-1 min-w-0 text-sm">
                    <p className="truncate">{it.label}</p>
                    <p className="text-xs text-neutral-500 truncate">{it.isDesign ? "Client's design, printed as approved" : it.photoName}</p>
                  </div>
                  {!it.isDesign && (
                    <div className="flex flex-wrap items-center gap-2">
                      <select className="input !w-auto min-h-[44px]" aria-label="Crop" value={it.cropMode === "fit" ? "fit" : "fill"} disabled={busy !== ""} onChange={(e) => act("crop", { itemId: it.id, mode: e.target.value })}>
                        <option value="fill">Fill the paper</option>
                        <option value="fit">Show the whole photo</option>
                      </select>
                      <select className="input !w-auto max-w-[180px] min-h-[44px]" aria-label="Swap photo" value={swap[it.id] ?? ""} onChange={(e) => setSwap({ ...swap, [it.id]: e.target.value })} data-testid="lab-swap-select">
                        <option value="">Swap photo...</option>
                        {photos.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.filename}
                          </option>
                        ))}
                      </select>
                      {swap[it.id] && (
                        <button className="btn-secondary min-h-[44px]" disabled={busy !== ""} onClick={() => act("swapPhoto", { itemId: it.id, photoId: swap[it.id] }).then(() => setSwap({ ...swap, [it.id]: "" }))} data-testid="lab-swap">
                          Use it
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
              <p className="text-xs text-neutral-500">To print a retouched version, upload it to this order&rsquo;s gallery, then choose it under Swap photo.</p>
            </div>
          )}

          {labOrders.map((lo) => (
            <div key={lo.id} className="border border-neutral-100 rounded-lg p-3 space-y-2" data-testid="lab-order">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">{lo.lab}</span>
                {lo.isReprint && <span className="text-xs px-2 py-0.5 rounded-full bg-violet-50 text-violet-700">Reprint</span>}
                <span className={`text-xs px-2 py-0.5 rounded-full ${TONE[lo.status] ?? "bg-neutral-100 text-neutral-600"}`} data-testid="lab-status">
                  {LABELS[lo.status] ?? lo.status}
                </span>
                {lo.sentAt && <span className="text-xs text-neutral-400">sent {lo.sentAt}</span>}
                {lo.labReference && <span className="text-xs text-neutral-400">lab ref {lo.labReference}</span>}
                {lo.costLabel && <span className="text-xs text-neutral-400">lab charge {lo.costLabel}</span>}
              </div>
              {lo.trackingNumber && (
                <p className="text-xs text-neutral-600">
                  Tracking: {lo.carrier ? `${lo.carrier} ` : ""}
                  {lo.trackingUrl ? (
                    <a className="font-mono underline" href={lo.trackingUrl} target="_blank" rel="noreferrer">
                      {lo.trackingNumber}
                    </a>
                  ) : (
                    <span className="font-mono">{lo.trackingNumber}</span>
                  )}
                </p>
              )}
              {["QUEUED", "REJECTED"].includes(lo.status) && lo.response && <p className="text-xs text-neutral-600 bg-neutral-50 rounded p-2">{lo.response.split("\n")[0].slice(0, 400)}</p>}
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
                {lo.events.length === 0 && <li className="pl-3 text-xs text-neutral-400">No timeline events recorded yet.</li>}
              </ol>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {lo.labReference && (lo.provider === "whcc" || lo.provider === "prodigi") && (
                  <button className="text-xs underline text-neutral-600 min-h-[44px]" disabled={busy !== ""} onClick={() => act("refresh", { labOrderId: lo.id })}>
                    Check with the lab
                  </button>
                )}
                <button className="text-xs underline text-neutral-600 min-h-[44px]" onClick={() => setManual({ id: lo.id, status: lo.status === "QUEUED" ? "SENT" : lo.status, tracking: lo.trackingNumber, carrier: lo.carrier })}>
                  Update by hand
                </button>
                <button className="text-xs underline text-neutral-600 min-h-[44px]" onClick={() => setShowPayload(showPayload === lo.id ? "" : lo.id)}>
                  {showPayload === lo.id ? "Hide what the lab gets" : "See what the lab gets"}
                </button>
              </div>
              {showPayload === lo.id && <pre className="text-[11px] bg-neutral-50 rounded p-2 overflow-x-auto max-h-64">{lo.payload}</pre>}
              {manual?.id === lo.id && (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end bg-neutral-50 rounded p-2">
                  <div>
                    <label className="label">Status</label>
                    <select className="input" value={manual.status} onChange={(e) => setManual({ ...manual, status: e.target.value })}>
                      {Object.entries(LABELS)
                        .filter(([k]) => k !== "QUEUED" && k !== "REPRINT_REQUESTED")
                        .map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label className="label">Carrier</label>
                    <input className="input" value={manual.carrier} onChange={(e) => setManual({ ...manual, carrier: e.target.value })} placeholder="UPS" />
                  </div>
                  <div>
                    <label className="label">Tracking number</label>
                    <input className="input" value={manual.tracking} onChange={(e) => setManual({ ...manual, tracking: e.target.value })} />
                  </div>
                  <button className="btn-secondary min-h-[44px]" disabled={busy !== ""} onClick={() => act("setStatus", { labOrderId: lo.id, status: manual.status, trackingNumber: manual.tracking, carrier: manual.carrier }).then(() => setManual(null))}>
                    Save
                  </button>
                </div>
              )}
            </div>
          ))}

          {sentAny && (
            <button
              className="btn-secondary min-h-[44px]"
              disabled={busy !== ""}
              onClick={() => {
                const note = prompt("What went wrong with the print? This note goes on the order timeline.");
                if (note !== null) act("reprint", { note });
              }}
              data-testid="lab-reprint"
            >
              Ask for a reprint
            </button>
          )}
        </>
      )}
    </div>
  );
}

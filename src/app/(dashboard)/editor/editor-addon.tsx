"use client";

import { useState } from "react";

// The Photo Editor comes with the Pixora plan ($10 a month, everything
// included). On the Free plan this screen starts the same Stripe checkout as
// Settings, Plan. A separate editor add-on is not sold, because it would cost
// more than the whole plan. Without Stripe keys the server answers "Payments
// not connected yet" and nothing changes.
export default function EditorAddonWall({
  planLabel,
  paidTiers,
  priceLabel,
}: {
  planLabel: string;
  paidTiers: { gallery: string; website: string; studio: string };
  priceLabel: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function upgrade() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/account/billing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "subscribe", ...paidTiers, cycle: "monthly" }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.url) {
      window.location.href = json.url as string;
      return;
    }
    setBusy(false);
    if (res.ok) {
      window.location.reload();
      return;
    }
    setError(json.error || "Could not start the upgrade.");
  }
  return (
    <div className="max-w-xl">
      <h1 className="text-2xl font-display mb-2">Photo Editor</h1>
      <p className="text-sm text-neutral-500 mb-6">
        The Photo Editor comes with the Pixora plan. You are on the {planLabel} plan, so upgrade to open it.
      </p>
      <div className="card p-6 space-y-4">
        <p className="font-medium">What you get with the editor</p>
        <ul className="text-sm text-neutral-600 space-y-1.5 list-disc pl-5">
          <li>Edit with presets, adjustments, crop, rotate and straighten</li>
          <li>Pro Editor with layers, masks and full retouching</li>
          <li>AI tools: background removal, object removal, upscaling and face restore</li>
          <li>AI culling, editing suggestions and your own learned style</li>
          <li>RAW editing through full size previews</li>
          <li>Edited copies saved straight back into any client gallery</li>
        </ul>
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
        <button className="btn-primary" disabled={busy} onClick={upgrade}>
          {busy ? "Opening secure checkout..." : `Upgrade to Pixora, ${priceLabel} a month`}
        </button>
        <p className="text-xs text-neutral-400">
          Galleries, website, bookings, store and the editor, all in one plan. Cancel any time in Settings, Plan.
        </p>
      </div>
    </div>
  );
}

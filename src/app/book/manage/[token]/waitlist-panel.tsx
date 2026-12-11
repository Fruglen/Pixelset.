"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Studio builder M17: the client side of the waitlist. When a spot opens the
// client gets a time-limited offer and claims it here.
export function WaitlistPanel({ token, offerOpen, expiresLabel }: { token: string; offerOpen: boolean; expiresLabel: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function act(action: "claim-spot" | "leave-waitlist") {
    if (action === "leave-waitlist" && !confirm("Leave the waitlist for this session?")) return;
    setBusy(true);
    setError("");
    const res = await fetch(`/api/book/manage/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(out.error ?? "Something went wrong.");
      return;
    }
    setDone(action === "claim-spot" ? "The spot is yours. A confirmation is on its way." : "You have left the waitlist.");
    router.refresh();
  }

  return (
    <div className="card p-5 space-y-3">
      {offerOpen ? (
        <>
          <h2 className="font-display text-lg">A spot opened up for you</h2>
          <p className="text-sm text-neutral-600">It is held for you until {expiresLabel}. After that it goes to the next person on the list.</p>
        </>
      ) : (
        <>
          <h2 className="font-display text-lg">You are on the waitlist</h2>
          <p className="text-sm text-neutral-600">If a spot opens, we will email you a link to claim it.</p>
        </>
      )}
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {done ? <p className="text-sm text-emerald-700">{done}</p> : null}
      <div className="flex flex-wrap gap-2">
        {offerOpen ? (
          <button className="btn-primary min-h-[44px]" disabled={busy} onClick={() => act("claim-spot")}>
            {busy ? "Working..." : "Claim this spot"}
          </button>
        ) : null}
        <button className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => act("leave-waitlist")}>
          Leave the waitlist
        </button>
      </div>
    </div>
  );
}

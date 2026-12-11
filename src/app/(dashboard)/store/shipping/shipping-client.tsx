"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatStoreMoney } from "@/lib/store-rates";
import { ALL_COUNTRIES } from "@/lib/store-rules";
import { CountryPicker } from "../country-picker";

type Method = {
  id: string;
  name: string;
  speed: string;
  appliesTo: string;
  baseCents: number;
  perItemCents: number;
  freeOverCents: number;
  active: boolean;
  kind: string;
  pickupAddress: string;
  pickupNote: string;
  countries: string;
};

type Draft = {
  id: string | null;
  kind: "SHIP" | "PICKUP";
  name: string;
  speed: string;
  appliesTo: string;
  base: string;
  perItem: string;
  freeOver: string;
  pickupAddress: string;
  pickupNote: string;
  countries: string[];
};

const APPLIES: Record<string, string> = {
  ALL: "All orders",
  SELF: "Items you make yourself",
  LAB: "Items the lab makes",
};

const cents = (v: string) => Math.round((parseFloat(v || "0") || 0) * 100);
const split = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean);
const names = (codes: string[]) => codes.map((c) => ALL_COUNTRIES.find((x) => x.code === c)?.name ?? c);

export default function ShippingClient({ methods, currency, hasLab, shipCountries }: { methods: Method[]; currency: string; hasLab: boolean; shipCountries: string }) {
  const router = useRouter();
  const money = (c: number) => formatStoreMoney(c, currency);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [countries, setCountries] = useState<string[]>(split(shipCountries));
  const [savedNote, setSavedNote] = useState("");

  const blank = (kind: "SHIP" | "PICKUP"): Draft => ({
    id: null,
    kind,
    name: kind === "PICKUP" ? "Pick up from the studio" : "",
    speed: kind === "PICKUP" ? "Ready in about a week" : "",
    appliesTo: "ALL",
    base: kind === "PICKUP" ? "0" : "",
    perItem: "0",
    freeOver: "",
    pickupAddress: "",
    pickupNote: "",
    countries: [],
  });

  function edit(m: Method) {
    setDraft({
      id: m.id,
      kind: m.kind === "PICKUP" ? "PICKUP" : "SHIP",
      name: m.name,
      speed: m.speed,
      appliesTo: m.appliesTo,
      base: (m.baseCents / 100).toFixed(2),
      perItem: (m.perItemCents / 100).toFixed(2),
      freeOver: m.freeOverCents ? (m.freeOverCents / 100).toFixed(2) : "",
      pickupAddress: m.pickupAddress,
      pickupNote: m.pickupNote,
      countries: split(m.countries),
    });
    setError("");
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    if (draft.kind === "PICKUP" && !draft.pickupAddress.trim()) return setError("Add the address clients collect from");
    const res = await fetch(draft.id ? `/api/store/shipping-methods/${draft.id}` : "/api/store/shipping-methods", {
      method: draft.id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: draft.kind,
        name: draft.name,
        speed: draft.speed,
        appliesTo: draft.appliesTo,
        baseCents: cents(draft.base),
        perItemCents: draft.kind === "PICKUP" ? 0 : cents(draft.perItem),
        freeOverCents: draft.kind === "PICKUP" ? 0 : cents(draft.freeOver),
        pickupAddress: draft.kind === "PICKUP" ? draft.pickupAddress : "",
        pickupNote: draft.kind === "PICKUP" ? draft.pickupNote : "",
        countries: draft.kind === "PICKUP" ? [] : draft.countries,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return setError(json.error || "Could not save");
    setDraft(null);
    router.refresh();
  }

  async function patch(id: string, data: Record<string, unknown>) {
    await fetch(`/api/store/shipping-methods/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    router.refresh();
  }

  async function remove(id: string) {
    if (!confirm("Delete this shipping method?")) return;
    await fetch(`/api/store/shipping-methods/${id}`, { method: "DELETE" });
    router.refresh();
  }

  async function saveCountries(next: string[]) {
    setCountries(next);
    setSavedNote("Saving...");
    const res = await fetch("/api/store/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ shipCountries: next }) });
    setSavedNote(res.ok ? "Saved" : "Could not save");
    router.refresh();
  }

  const covers = (g: "SELF" | "LAB") => methods.some((m) => m.active && (m.appliesTo === "ALL" || m.appliesTo === g));
  // A country you ship to that no delivery method serves would leave the client without a rate.
  const shipMethods = methods.filter((m) => m.active && m.kind !== "PICKUP");
  const uncovered =
    shipMethods.length > 0 && shipMethods.every((m) => split(m.countries).length > 0)
      ? (countries.length ? countries : ALL_COUNTRIES.map((c) => c.code)).filter((c) => !shipMethods.some((m) => split(m.countries).includes(c)))
      : [];

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <p className="text-sm text-neutral-500">
          The delivery choices your client sees at checkout. Each one has its own price and speed. You can also let clients collect
          their order from you.
        </p>
        <div className="flex gap-2 shrink-0">
          <button className="btn-secondary min-h-[44px]" data-testid="add-pickup" onClick={() => setDraft(blank("PICKUP"))}>
            + Pickup
          </button>
          <button className="btn-primary min-h-[44px]" onClick={() => setDraft(blank("SHIP"))}>
            + Delivery method
          </button>
        </div>
      </div>

      <div className="card p-4 space-y-2" data-testid="ship-countries">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-medium text-sm">Countries you ship to</h3>
          {savedNote && <span className="text-xs text-neutral-400">{savedNote}</span>}
        </div>
        <p className="text-xs text-neutral-500">
          Clients can only enter a delivery address in these countries. Anyone else is told kindly before they pay, and can still choose
          pickup if you offer it.
        </p>
        <CountryPicker value={countries} onChange={saveCountries} allLabel="Ship everywhere" />
        {uncovered.length > 0 && (
          <p className="text-xs text-amber-700" data-testid="ship-uncovered">
            No delivery method covers {names(uncovered.slice(0, 5)).join(", ")}
            {uncovered.length > 5 ? ` and ${uncovered.length - 5} more` : ""}. Add a method for {uncovered.length === 1 ? "it" : "them"}, or leave one method open to all countries.
          </p>
        )}
      </div>

      <div className="grid md:grid-cols-2 gap-3 text-sm">
        {(["SELF", "LAB"] as const).map((g) => (
          <div key={g} className="card p-3">
            <p className="font-medium">{g === "SELF" ? "Items you make yourself" : "Items the lab makes"}</p>
            <p className="text-xs text-neutral-500 mt-1">
              {covers(g)
                ? `${methods.filter((m) => m.active && (m.appliesTo === "ALL" || m.appliesTo === g)).length} choice(s) offered at checkout.`
                : "No method yet, so each product's flat shipping amount from its price sheet applies."}
              {g === "LAB" && !hasLab ? " You have no lab price sheet yet." : ""}
            </p>
          </div>
        ))}
      </div>

      {methods.length === 0 ? (
        <p className="text-sm text-neutral-400">No shipping methods yet. Add Standard and Express, for example, or a pickup option.</p>
      ) : (
        <div className="card divide-y divide-neutral-100">
          {methods.map((m) => (
            <div key={m.id} className={`px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 text-sm ${m.active ? "" : "opacity-50"}`}>
              <div className="flex-1 min-w-0">
                <p className="font-medium">
                  {m.name}
                  {m.kind === "PICKUP" && <span className="ml-2 text-[11px] uppercase tracking-wide bg-neutral-100 rounded px-1.5 py-0.5">Pickup</span>}
                  {m.speed && <span className="text-neutral-400 font-normal"> · {m.speed}</span>}
                </p>
                <p className="text-xs text-neutral-500">
                  {APPLIES[m.appliesTo] ?? m.appliesTo} · {m.baseCents === 0 ? "Free" : money(m.baseCents)}
                  {m.perItemCents ? ` + ${money(m.perItemCents)} each extra item` : ""}
                  {m.freeOverCents ? ` · free over ${money(m.freeOverCents)}` : ""}
                  {m.kind === "PICKUP" ? ` · ${m.pickupAddress}` : split(m.countries).length ? ` · ${names(split(m.countries).slice(0, 4)).join(", ")}${split(m.countries).length > 4 ? ` +${split(m.countries).length - 4}` : ""}` : " · all countries"}
                </p>
              </div>
              <div className="flex gap-4">
                <button className="text-xs underline text-neutral-500 min-h-[44px]" onClick={() => edit(m)}>
                  Edit
                </button>
                <button className="text-xs underline text-neutral-500 min-h-[44px]" onClick={() => patch(m.id, { active: !m.active })}>
                  {m.active ? "Pause" : "Activate"}
                </button>
                <button className="text-xs underline text-red-500 min-h-[44px]" onClick={() => remove(m.id)}>
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {draft && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center sm:p-4">
          <form onSubmit={save} className="bg-white rounded-t-lg sm:rounded-lg p-5 w-full max-w-md space-y-3 max-h-[92vh] overflow-y-auto">
            <h3 className="font-display text-lg">{draft.kind === "PICKUP" ? (draft.id ? "Edit pickup" : "New pickup option") : draft.id ? "Edit delivery method" : "New delivery method"}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="label">Name</label>
                <input className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Express" required />
              </div>
              <div>
                <label className="label">{draft.kind === "PICKUP" ? "When it is ready" : "Delivery speed"}</label>
                <input className="input" value={draft.speed} onChange={(e) => setDraft({ ...draft, speed: e.target.value })} placeholder={draft.kind === "PICKUP" ? "Ready in about a week" : "1-2 business days"} />
              </div>
            </div>
            {draft.kind === "PICKUP" && (
              <>
                <div>
                  <label className="label">Where clients collect</label>
                  <input className="input" data-testid="pickup-address" value={draft.pickupAddress} onChange={(e) => setDraft({ ...draft, pickupAddress: e.target.value })} placeholder="12 Main Street, Dallas, TX" />
                </div>
                <div>
                  <label className="label">Note for the client (optional)</label>
                  <input className="input" value={draft.pickupNote} onChange={(e) => setDraft({ ...draft, pickupNote: e.target.value })} placeholder="Weekdays 10 to 4. We email you when it is ready." />
                </div>
              </>
            )}
            <div>
              <label className="label">Applies to</label>
              <select className="input" value={draft.appliesTo} onChange={(e) => setDraft({ ...draft, appliesTo: e.target.value })}>
                {Object.entries(APPLIES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div className={`grid grid-cols-1 ${draft.kind === "PICKUP" ? "" : "sm:grid-cols-3"} gap-3`}>
              <div>
                <label className="label">{draft.kind === "PICKUP" ? "Pickup fee (0 for free)" : "Rate"}</label>
                <input className="input" inputMode="decimal" value={draft.base} onChange={(e) => setDraft({ ...draft, base: e.target.value })} placeholder="9.00" required />
              </div>
              {draft.kind !== "PICKUP" && (
                <>
                  <div>
                    <label className="label">Each extra item</label>
                    <input className="input" inputMode="decimal" value={draft.perItem} onChange={(e) => setDraft({ ...draft, perItem: e.target.value })} />
                  </div>
                  <div>
                    <label className="label">Free over</label>
                    <input className="input" inputMode="decimal" value={draft.freeOver} onChange={(e) => setDraft({ ...draft, freeOver: e.target.value })} placeholder="Never" />
                  </div>
                </>
              )}
            </div>
            {draft.kind !== "PICKUP" && (
              <div>
                <label className="label">Countries this method delivers to</label>
                <CountryPicker value={draft.countries} onChange={(c) => setDraft({ ...draft, countries: c })} allLabel="All countries" />
              </div>
            )}
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setDraft(null)}>
                Cancel
              </button>
              <button className="btn-primary min-h-[44px]">{draft.id ? "Save" : "Add"}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

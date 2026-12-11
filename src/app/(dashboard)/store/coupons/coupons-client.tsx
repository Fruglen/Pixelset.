"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { CreditCardIcon } from "@/components/icons";
import { describeCoupon } from "@/lib/store-rules";

type Coupon = {
  id: string;
  code: string;
  type: string;
  value: number;
  minSpendCents: number;
  active: boolean;
  useLimit: number | null;
  useCount: number;
  startsAt: string | null;
  expiresAt: string | null;
  showBanner: boolean;
  bannerText: string;
  scope: string;
  productIds: string;
  categories: string;
  priceSheetIds: string;
  perCollectionLimit: number | null;
  buyProductId: string;
  buyQty: number;
  getProductId: string;
};
type Sheet = { id: string; name: string; products: { id: string; name: string; category: string }[] };

const KINDS: { id: string; label: string; hint: string }[] = [
  { id: "PERCENT", label: "Percent off", hint: "Take a percentage off the order, or off chosen products." },
  { id: "FIXED", label: "Amount off", hint: "Take a set amount off the order, or off chosen products." },
  { id: "FREE_SHIPPING", label: "Free shipping", hint: "Shipping costs nothing with this code." },
  { id: "BOGO", label: "Buy some, get one free", hint: "For example: buy 2 of the 8×10 print, get a 5×7 free." },
  { id: "FREE_PRODUCT", label: "Cheapest item free", hint: "The lowest priced item in the cart is free." },
];
const CATS = ["PRINT", "CANVAS", "METAL", "ACRYLIC", "WOOD", "FRAMED", "ALBUM", "CARD", "DIGITAL", "PACKAGE"];
const catName = (c: string) => (c === "DIGITAL" ? "Downloads" : c === "FRAMED" ? "Framed prints" : c === "PACKAGE" ? "Packages" : `${c[0]}${c.slice(1).toLowerCase()}${c === "CANVAS" ? "" : "s"}`);
const split = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean);

type Draft = {
  id: string | null;
  code: string;
  kind: string;
  value: string;
  minSpend: string;
  useLimit: string;
  perGallery: string;
  startsAt: string;
  expiresAt: string;
  appliesTo: "ORDER" | "ITEMS";
  productIds: string[];
  categories: string[];
  priceSheetIds: string[];
  buyProductId: string;
  buyQty: string;
  getProductId: string;
  showBanner: boolean;
  bannerText: string;
};

const blank: Draft = {
  id: null,
  code: "",
  kind: "PERCENT",
  value: "10",
  minSpend: "",
  useLimit: "",
  perGallery: "",
  startsAt: "",
  expiresAt: "",
  appliesTo: "ORDER",
  productIds: [],
  categories: [],
  priceSheetIds: [],
  buyProductId: "",
  buyQty: "2",
  getProductId: "",
  showBanner: false,
  bannerText: "",
};

export default function CouponsClient({ coupons, sheets }: { coupons: Coupon[]; sheets: Sheet[] }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const products = sheets.flatMap((s) => s.products.map((p) => ({ ...p, sheet: s.name })));
  const names = Object.fromEntries(products.map((p) => [p.id, p.name]));
  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const tick = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  function edit(c: Coupon) {
    setError("");
    setDraft({
      id: c.id,
      code: c.code,
      kind: c.type === "FREE_PRODUCT" && c.buyProductId ? "BOGO" : c.type,
      value: c.type === "FIXED" ? (c.value / 100).toFixed(2) : String(c.value),
      minSpend: c.minSpendCents ? (c.minSpendCents / 100).toFixed(2) : "",
      useLimit: c.useLimit ? String(c.useLimit) : "",
      perGallery: c.perCollectionLimit ? String(c.perCollectionLimit) : "",
      startsAt: c.startsAt ?? "",
      expiresAt: c.expiresAt ?? "",
      appliesTo: c.scope === "ITEMS" ? "ITEMS" : "ORDER",
      productIds: split(c.productIds),
      categories: split(c.categories),
      priceSheetIds: split(c.priceSheetIds),
      buyProductId: c.buyProductId,
      buyQty: String(c.buyQty || 1),
      getProductId: c.getProductId,
      showBanner: c.showBanner,
      bannerText: c.bannerText,
    });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setError("");
    if (draft.kind === "BOGO" && !draft.buyProductId) return setError("Choose the product clients have to buy");
    if (draft.startsAt && draft.expiresAt && draft.startsAt > draft.expiresAt) return setError("The end date is before the start date");
    const type = draft.kind === "BOGO" ? "FREE_PRODUCT" : draft.kind;
    const itemScope = (draft.kind === "PERCENT" || draft.kind === "FIXED") && draft.appliesTo === "ITEMS";
    const payload = {
      rules: true,
      code: draft.code,
      type,
      value: type === "FIXED" ? Math.round(parseFloat(draft.value || "0") * 100) : type === "PERCENT" ? Math.round(parseFloat(draft.value || "0")) : 0,
      minSpendCents: draft.minSpend ? Math.round(parseFloat(draft.minSpend) * 100) : 0,
      useLimit: draft.useLimit ? Number(draft.useLimit) : null,
      perCollectionLimit: draft.perGallery ? Number(draft.perGallery) : null,
      startsAt: draft.startsAt || null,
      expiresAt: draft.expiresAt || null,
      scope: itemScope ? "ITEMS" : "ORDER",
      productIds: itemScope ? draft.productIds : [],
      categories: itemScope ? draft.categories : [],
      priceSheetIds: draft.priceSheetIds,
      buyProductId: draft.kind === "BOGO" ? draft.buyProductId : "",
      buyQty: draft.kind === "BOGO" ? Number(draft.buyQty) || 1 : 1,
      getProductId: draft.kind === "BOGO" ? draft.getProductId : "",
      showBanner: draft.showBanner,
      bannerText: draft.bannerText,
    };
    const res = await fetch(draft.id ? `/api/store/coupons/${draft.id}` : "/api/store/coupons", {
      method: draft.id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return setError(json.error || "Could not save");
    setDraft(null);
    router.refresh();
  }

  async function patch(id: string, data: Record<string, unknown>) {
    await fetch(`/api/store/coupons/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    router.refresh();
  }

  async function remove(id: string) {
    if (!confirm("Delete this coupon?")) return;
    await fetch(`/api/store/coupons/${id}`, { method: "DELETE" });
    router.refresh();
  }

  const state = (c: Coupon) => {
    const today = new Date().toISOString().slice(0, 10);
    if (!c.active) return "Off";
    if (c.startsAt && c.startsAt > today) return `Starts ${c.startsAt}`;
    if (c.expiresAt && c.expiresAt < today) return "Ended";
    if (c.useLimit && c.useCount >= c.useLimit) return "Used up";
    return "Live";
  };

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <p className="text-sm text-neutral-500">Clients enter a code at gallery checkout. A coupon can cover the whole order, chosen products, or a buy-and-get-free offer.</p>
        <button className="btn-primary min-h-[44px] shrink-0" data-testid="new-coupon" onClick={() => { setError(""); setDraft({ ...blank }); }}>
          + New coupon
        </button>
      </div>

      {coupons.length === 0 ? (
        <EmptyState icon={CreditCardIcon} line="No coupons yet. Create one to offer clients a discount on prints and downloads.">
          <button className="btn-primary mt-5" onClick={() => setDraft({ ...blank })}>
            New coupon
          </button>
        </EmptyState>
      ) : (
        <div className="card divide-y divide-neutral-100">
          {coupons.map((c) => (
            <div key={c.id} className={`flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 px-4 py-3 ${c.active ? "" : "opacity-60"}`} data-testid="coupon-row">
              <div className="flex items-center gap-2">
                <code className="text-sm font-mono bg-neutral-100 rounded px-2 py-1">{c.code}</code>
                <span className={`text-[11px] rounded px-1.5 py-0.5 ${state(c) === "Live" ? "bg-green-50 text-green-700" : "bg-neutral-100 text-neutral-600"}`}>{state(c)}</span>
              </div>
              <div className="flex-1 text-sm min-w-0">
                <span className="font-medium">{describeCoupon({ ...c, startsAt: null, expiresAt: null }, names)}</span>
                {(c.startsAt || c.expiresAt) && (
                  <span className="text-neutral-500">
                    {" "}
                    · {c.startsAt ? `from ${c.startsAt}` : ""}
                    {c.startsAt && c.expiresAt ? " " : ""}
                    {c.expiresAt ? `until ${c.expiresAt}` : ""}
                  </span>
                )}
                {c.showBanner && <span className="block text-xs text-neutral-500 mt-0.5">Banner in galleries: {c.bannerText || "on"}</span>}
              </div>
              <span className="text-xs text-neutral-400">
                used {c.useCount}
                {c.useLimit ? `/${c.useLimit}` : ""}
              </span>
              <div className="flex gap-4">
                <button className="text-xs underline text-neutral-500 min-h-[44px]" onClick={() => edit(c)}>
                  Edit
                </button>
                <button className="text-xs underline text-neutral-500 min-h-[44px]" onClick={() => patch(c.id, { active: !c.active })}>
                  {c.active ? "Turn off" : "Turn on"}
                </button>
                <button className="text-xs underline text-red-500 min-h-[44px]" onClick={() => remove(c.id)}>
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {draft && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center sm:p-4">
          <form onSubmit={save} className="bg-white rounded-t-lg sm:rounded-lg p-5 w-full max-w-xl space-y-4 max-h-[92vh] overflow-y-auto" data-testid="coupon-form">
            <h3 className="font-display text-lg">{draft.id ? `Edit ${draft.code}` : "New coupon"}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="label">Code</label>
                <input className="input uppercase" value={draft.code} disabled={!!draft.id} onChange={(e) => set({ code: e.target.value.toUpperCase() })} placeholder="PRINTS10" required />
              </div>
              <div>
                <label className="label">What it does</label>
                <select className="input" value={draft.kind} onChange={(e) => set({ kind: e.target.value })} data-testid="coupon-kind">
                  {KINDS.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p className="text-xs text-neutral-500 -mt-2">{KINDS.find((k) => k.id === draft.kind)?.hint}</p>

            {(draft.kind === "PERCENT" || draft.kind === "FIXED") && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label">{draft.kind === "PERCENT" ? "Percent off" : "Amount off ($)"}</label>
                    <input className="input" inputMode="decimal" value={draft.value} onChange={(e) => set({ value: e.target.value })} required />
                  </div>
                  <div>
                    <label className="label">Applies to</label>
                    <select className="input" value={draft.appliesTo} onChange={(e) => set({ appliesTo: e.target.value as "ORDER" | "ITEMS" })} data-testid="coupon-scope">
                      <option value="ORDER">The whole order</option>
                      <option value="ITEMS">Chosen products only</option>
                    </select>
                  </div>
                </div>
                {draft.appliesTo === "ITEMS" && (
                  <div className="border border-neutral-200 rounded-md p-3 space-y-3">
                    <div>
                      <p className="label">Kinds of product</p>
                      <div className="flex flex-wrap gap-2">
                        {CATS.map((c) => (
                          <button key={c} type="button" onClick={() => set({ categories: tick(draft.categories, c) })} className={`min-h-[44px] px-3 rounded-full border text-sm ${draft.categories.includes(c) ? "bg-neutral-900 text-white border-neutral-900" : "border-neutral-300"}`}>
                            {catName(c)}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="label">Or single products</p>
                      <div className="max-h-44 overflow-y-auto">
                        {products.length === 0 && <p className="text-sm text-neutral-400">Add products to a price sheet first.</p>}
                        {products.map((p) => (
                          <label key={p.id} className="flex items-center gap-3 min-h-[44px] text-sm cursor-pointer">
                            <input type="checkbox" className="h-5 w-5" checked={draft.productIds.includes(p.id)} onChange={() => set({ productIds: tick(draft.productIds, p.id) })} />
                            <span>
                              {p.name} <span className="text-neutral-400">· {p.sheet}</span>
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            {draft.kind === "BOGO" && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border border-neutral-200 rounded-md p-3">
                <div>
                  <label className="label">Buy this many</label>
                  <input className="input" inputMode="numeric" value={draft.buyQty} onChange={(e) => set({ buyQty: e.target.value })} />
                </div>
                <div>
                  <label className="label">Of this product</label>
                  <select className="input" value={draft.buyProductId} onChange={(e) => set({ buyProductId: e.target.value })} data-testid="coupon-buy">
                    <option value="">Choose</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.sheet})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label">Get one free</label>
                  <select className="input" value={draft.getProductId} onChange={(e) => set({ getProductId: e.target.value })}>
                    <option value="">The same product</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.sheet})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Starts (optional)</label>
                <input className="input" type="date" value={draft.startsAt} onChange={(e) => set({ startsAt: e.target.value })} data-testid="coupon-starts" />
              </div>
              <div>
                <label className="label">Ends (optional)</label>
                <input className="input" type="date" value={draft.expiresAt} onChange={(e) => set({ expiresAt: e.target.value })} />
              </div>
              <div>
                <label className="label">Minimum spend $</label>
                <input className="input" inputMode="decimal" value={draft.minSpend} onChange={(e) => set({ minSpend: e.target.value })} placeholder="None" />
              </div>
              <div>
                <label className="label">Total uses</label>
                <input className="input" inputMode="numeric" value={draft.useLimit} onChange={(e) => set({ useLimit: e.target.value })} placeholder="No limit" />
              </div>
              <div className="col-span-2 sm:col-span-1">
                <label className="label">Uses per gallery</label>
                <input className="input" inputMode="numeric" value={draft.perGallery} onChange={(e) => set({ perGallery: e.target.value })} placeholder="No limit" data-testid="coupon-per-gallery" />
              </div>
            </div>

            {sheets.length > 0 && (
              <div>
                <p className="label">Where it works</p>
                <p className="text-xs text-neutral-500 mb-1">Leave all unticked to allow every gallery. Tick price sheets to limit the code to galleries that use them.</p>
                {sheets.map((s) => (
                  <label key={s.id} className="flex items-center gap-3 min-h-[44px] text-sm cursor-pointer">
                    <input type="checkbox" className="h-5 w-5" checked={draft.priceSheetIds.includes(s.id)} onChange={() => set({ priceSheetIds: tick(draft.priceSheetIds, s.id) })} />
                    {s.name}
                  </label>
                ))}
              </div>
            )}

            <label className="flex items-center gap-3 min-h-[44px] text-sm cursor-pointer">
              <input type="checkbox" className="h-5 w-5" checked={draft.showBanner} onChange={(e) => set({ showBanner: e.target.checked })} />
              Show as a banner in client galleries
            </label>
            {draft.showBanner && <input className="input" placeholder="Banner text, for example: Holiday sale, 10% off prints with PRINTS10" value={draft.bannerText} maxLength={140} onChange={(e) => set({ bannerText: e.target.value })} />}

            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setDraft(null)}>
                Cancel
              </button>
              <button className="btn-primary min-h-[44px]">{draft.id ? "Save" : "Create"}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

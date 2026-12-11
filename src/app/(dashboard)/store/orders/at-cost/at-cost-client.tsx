"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

type Variant = { id: string; name: string; labCostCents: number };
type Product = { id: string; name: string; category: string; labSku: string; variants: Variant[] };
type Sheet = { id: string; name: string; lab: string; labName: string; ready: boolean; readyNote: string; products: Product[] };
type Photo = { id: string; filename: string; thumb: string };
type ShipTo = { name: string; line1: string; line2: string; city: string; state: string; zip: string; country: string; email: string; phone: string };
type Line = { key: string; photoId: string; productId: string; variantId: string; qty: number };

export default function AtCostClient({
  collections,
  initialCollection,
  sheets,
  shipTo: initialShip,
  currencySymbol,
  currency,
}: {
  collections: { id: string; name: string }[];
  initialCollection: string;
  sheets: Sheet[];
  shipTo: ShipTo;
  currencySymbol: string;
  currency: string;
}) {
  const router = useRouter();
  const [collectionId, setCollectionId] = useState(initialCollection || collections[0]?.id || "");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const allProducts = useMemo(() => sheets.flatMap((s) => s.products.map((p) => ({ ...p, sheet: s }))), [sheets]);
  const firstPriced = allProducts.find((p) => p.variants.some((v) => v.labCostCents > 0));
  const [productId, setProductId] = useState(firstPriced?.id ?? allProducts[0]?.id ?? "");
  const product = allProducts.find((p) => p.id === productId);
  const [variantId, setVariantId] = useState(product?.variants.find((v) => v.labCostCents > 0)?.id ?? product?.variants[0]?.id ?? "");
  const [qty, setQty] = useState(1);
  const [lines, setLines] = useState<Line[]>([]);
  const [ship, setShip] = useState<ShipTo>(initialShip);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!collectionId) return;
    setLoading(true);
    setSelected([]);
    fetch(`/api/store/orders/at-cost?collectionId=${encodeURIComponent(collectionId)}`)
      .then((r) => r.json())
      .then((j) => setPhotos(Array.isArray(j.photos) ? j.photos : []))
      .catch(() => setPhotos([]))
      .finally(() => setLoading(false));
  }, [collectionId]);

  const money = (c: number) => `${currencySymbol}${(c / 100).toFixed(2)}`;
  const variantOf = (l: Line) => allProducts.find((p) => p.id === l.productId)?.variants.find((v) => v.id === l.variantId);
  const total = lines.reduce((s, l) => s + (variantOf(l)?.labCostCents ?? 0) * l.qty, 0);
  const labsUsed = Array.from(new Set(lines.map((l) => allProducts.find((p) => p.id === l.productId)?.sheet).filter(Boolean))) as Sheet[];
  const notReady = labsUsed.filter((s) => !s.ready);

  function addLines() {
    if (!product || !variantId || selected.length === 0) return;
    setLines([
      ...lines,
      ...selected.map((photoId) => ({ key: `${photoId}-${variantId}-${Date.now()}-${Math.random()}`, photoId, productId: product.id, variantId, qty })),
    ]);
    setSelected([]);
  }

  async function place() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/store/orders/at-cost", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ collectionId, lines: lines.map(({ photoId, productId, variantId, qty }) => ({ photoId, productId, variantId, qty })), shipTo: ship, note }),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(json.error || "Could not place the order");
    router.push(`/store/orders/${json.orderId}`);
  }

  const shipField = (k: keyof ShipTo, label: string, cls = "") => (
    <div className={cls}>
      <label className="label" htmlFor={`ship-${k}`}>
        {label}
      </label>
      <input id={`ship-${k}`} className="input min-h-[44px]" value={ship[k]} onChange={(e) => setShip({ ...ship, [k]: e.target.value })} />
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="card p-4 space-y-3">
        <p className="label !mb-0">1. Choose photos</p>
        <select aria-label="Gallery" className="input min-h-[44px]" value={collectionId} onChange={(e) => setCollectionId(e.target.value)}>
          {collections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        {loading ? (
          <p className="text-sm text-neutral-400">Loading photos…</p>
        ) : photos.length === 0 ? (
          <p className="text-sm text-neutral-400">No photos in this gallery.</p>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 max-h-[420px] overflow-y-auto">
            {photos.map((p) => {
              const on = selected.includes(p.id);
              return (
                <button
                  type="button"
                  key={p.id}
                  aria-pressed={on}
                  aria-label={p.filename}
                  onClick={() => setSelected(on ? selected.filter((x) => x !== p.id) : [...selected, p.id])}
                  className={`relative aspect-square rounded overflow-hidden border-2 ${on ? "border-brand-500" : "border-transparent"}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.thumb} alt="" className="h-full w-full object-cover" loading="lazy" />
                  {on && <span className="absolute top-1 right-1 h-6 w-6 rounded-full bg-brand-500 text-white text-xs flex items-center justify-center">✓</span>}
                </button>
              );
            })}
          </div>
        )}
        <p className="text-xs text-neutral-500">{selected.length} selected</p>
      </div>

      <div className="card p-4 space-y-3">
        <p className="label !mb-0">2. Choose the print</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <select
            aria-label="Product"
            className="input min-h-[44px]"
            value={productId}
            onChange={(e) => {
              setProductId(e.target.value);
              const p = allProducts.find((x) => x.id === e.target.value);
              setVariantId(p?.variants.find((v) => v.labCostCents > 0)?.id ?? p?.variants[0]?.id ?? "");
            }}
          >
            {sheets.map((s) => (
              <optgroup key={s.id} label={`${s.name} (${s.labName})`}>
                {s.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <select aria-label="Size" className="input min-h-[44px]" value={variantId} onChange={(e) => setVariantId(e.target.value)}>
            {product?.variants.map((v) => (
              <option key={v.id} value={v.id} disabled={!(v.labCostCents > 0)}>
                {v.name} · {v.labCostCents > 0 ? money(v.labCostCents) : "no lab cost set"}
              </option>
            ))}
          </select>
          <input aria-label="Copies of each" type="number" min={1} max={500} className="input min-h-[44px]" value={qty} onChange={(e) => setQty(Math.max(1, Math.min(500, Number(e.target.value) || 1)))} />
        </div>
        <button type="button" className="btn-secondary min-h-[44px] w-full sm:w-auto" disabled={selected.length === 0 || !variantId} onClick={addLines}>
          Add {selected.length || ""} {selected.length === 1 ? "print" : "prints"}
        </button>
      </div>

      <div className="card p-4 space-y-3">
        <p className="label !mb-0">3. Your order</p>
        {lines.length === 0 ? (
          <p className="text-sm text-neutral-400">Nothing added yet.</p>
        ) : (
          <ul className="divide-y divide-neutral-100">
            {lines.map((l) => {
              const p = allProducts.find((x) => x.id === l.productId);
              const v = variantOf(l);
              const photo = photos.find((x) => x.id === l.photoId);
              return (
                <li key={l.key} className="flex items-center gap-3 py-2">
                  {photo && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={photo.thumb} alt="" className="h-11 w-11 rounded object-cover" />
                  )}
                  <span className="flex-1 min-w-0 text-sm">
                    {l.qty} × {p?.name}, {v?.name}
                    <span className="block text-xs text-neutral-400 truncate">{photo?.filename}</span>
                  </span>
                  <span className="text-sm">{money((v?.labCostCents ?? 0) * l.qty)}</span>
                  <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setLines(lines.filter((x) => x.key !== l.key))} aria-label="Remove">
                    ✕
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex justify-between text-sm font-medium border-t border-neutral-100 pt-2">
          <span>Lab cost ({currency}, before the lab&rsquo;s shipping and tax)</span>
          <span>{money(total)}</span>
        </div>
        <p className="text-xs text-neutral-500">No markup, no Pixora commission. The lab bills your lab account; Pixora charges nothing.</p>
      </div>

      <div className="card p-4 space-y-3">
        <p className="label !mb-0">4. Ship to</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {shipField("name", "Name", "sm:col-span-2")}
          {shipField("line1", "Street", "sm:col-span-2")}
          {shipField("line2", "Apartment, suite (optional)", "sm:col-span-2")}
          {shipField("city", "City")}
          {shipField("state", "State or province")}
          {shipField("zip", "ZIP or postal code")}
          {shipField("country", "Country code (US, CA, GB…)")}
          {shipField("phone", "Phone (optional)")}
          {shipField("email", "Email (optional)")}
        </div>
        <div>
          <label className="label" htmlFor="at-cost-note">
            Note to the lab (optional)
          </label>
          <textarea id="at-cost-note" className="input h-20" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>

      {notReady.length > 0 && (
        <p className="text-sm rounded-md bg-amber-50 text-amber-900 px-3 py-2">
          {notReady.map((s) => `${s.labName}: ${s.readyNote}`).join(". ")}. The order is saved and waits on its page until you{" "}
          <a className="underline" href="/store/settings#lab-connections">
            connect the lab
          </a>
          .
        </p>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button className="btn-primary min-h-[44px] w-full sm:w-auto" disabled={busy || lines.length === 0} onClick={place}>
        {busy ? "Sending…" : `Send to the lab · ${money(total)} at cost`}
      </button>
    </div>
  );
}

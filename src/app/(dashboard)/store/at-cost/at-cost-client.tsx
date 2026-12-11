"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface Size {
  id: string;
  name: string;
  cost: number;
  costLabel: string;
  priceLabel: string;
}
interface Quote {
  lines: { productName: string; variantName: string; photoName: string; qty: number; unitCents: number }[];
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  currency: string;
  studioAddress: string;
  problems: string[];
  lab: { connected: boolean; label: string; note: string };
  payments: { ready: boolean; mode: "test" | "live" | null };
}

export default function AtCostClient({
  cancelled,
  galleries,
  galleryId,
  photos,
  products,
}: {
  cancelled: boolean;
  galleries: { id: string; name: string }[];
  galleryId: string;
  photos: { id: string; url: string; filename: string }[];
  products: { id: string; name: string; sizes: Size[] }[];
}) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>([]);
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const product = products.find((p) => p.id === productId);
  const [sizeId, setSizeId] = useState(product?.sizes[0]?.id ?? "");
  const size = product?.sizes.find((s) => s.id === sizeId) ?? product?.sizes[0];
  const [qty, setQty] = useState(1);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const lines = useMemo(() => (product && size ? picked.map((photoId) => ({ productId: product.id, variantId: size.id, photoId, qty })) : []), [picked, product, size, qty]);
  const money = (cents: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: quote?.currency || "USD" }).format(cents / 100);

  // A fresh quote whenever the choice changes (also reports lab and payment readiness).
  useEffect(() => {
    if (!galleryId) return;
    let stop = false;
    const id = setTimeout(async () => {
      const res = await fetch("/api/store/at-cost", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ collectionId: galleryId, lines }) });
      const data = await res.json().catch(() => ({}));
      if (stop) return;
      if (res.ok) {
        setQuote(data);
        setError("");
      } else setError(data.error || "Could not work out the cost.");
    }, 250);
    return () => {
      stop = true;
      clearTimeout(id);
    };
  }, [galleryId, lines]);

  const pay = async () => {
    setBusy(true);
    setError("");
    const res = await fetch("/api/store/at-cost", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ collectionId: galleryId, lines, confirm: true }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.url) {
      setBusy(false);
      return setError(data.error || "Could not start the payment. Nothing was ordered.");
    }
    window.location.href = data.url;
  };

  if (galleries.length === 0) {
    return (
      <div className="card p-6 max-w-xl">
        <h2 className="font-medium">Order prints at cost</h2>
        <p className="text-sm text-neutral-600 mt-2">Create a gallery and add photos first, then come back to order prints for yourself at the lab&apos;s price.</p>
      </div>
    );
  }
  const blocked = !!quote && (!quote.lab.connected || !quote.payments.ready || quote.problems.length > 0);
  return (
    <div className="space-y-4 max-w-4xl">
      <div className="card p-4 sm:p-5">
        <h2 className="font-medium">Order prints at cost</h2>
        <p className="text-sm text-neutral-600 mt-1">
          Samples, studio displays, gifts and album proofs at the lab&apos;s own price. No markup, no commission, no client emails. You pay by card, the order goes to
          the lab the moment the payment is confirmed, and it is delivered to your studio.
        </p>
        {cancelled && <p className="text-sm text-neutral-700 mt-2">That order was cancelled before payment. You were not charged and nothing was sent to the lab.</p>}
        {quote && !quote.lab.connected && (
          <p className="text-sm mt-3 p-3 rounded bg-amber-50 text-amber-900" data-testid="at-cost-lab">
            <strong>{quote.lab.label}.</strong> {quote.lab.note} <Link href="/store/settings" className="underline">Open Store settings</Link>
          </p>
        )}
        {quote && !quote.payments.ready && (
          <p className="text-sm mt-3 p-3 rounded bg-amber-50 text-amber-900">
            <strong>Payments not connected yet.</strong> At-cost orders are paid by card. Nothing can be ordered or charged until card payments are set up for Pixora.
          </p>
        )}
        {quote?.payments.mode === "test" && quote.payments.ready && <p className="text-xs text-neutral-500 mt-2">Card payments are in test mode. No real money moves.</p>}
        {quote?.problems.map((p) => (
          <p key={p} className="text-sm mt-3 p-3 rounded bg-amber-50 text-amber-900">
            {p}
          </p>
        ))}
      </div>

      <div className="card p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Gallery</span>
          <select className="input mt-1 min-h-[44px]" value={galleryId} onChange={(e) => router.push(`/store/at-cost?gallery=${e.target.value}`)}>
            {galleries.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">Product</span>
          <select
            className="input mt-1 min-h-[44px]"
            value={productId}
            onChange={(e) => {
              setProductId(e.target.value);
              setSizeId(products.find((p) => p.id === e.target.value)?.sizes[0]?.id ?? "");
            }}
          >
            {products.length === 0 && <option value="">No lab products yet</option>}
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">Size</span>
          <select className="input mt-1 min-h-[44px]" value={size?.id ?? ""} onChange={(e) => setSizeId(e.target.value)}>
            {(product?.sizes ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} {s.costLabel ? `· ${s.costLabel} at cost (clients pay ${s.priceLabel})` : "· no lab cost set"}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">Copies of each photo</span>
          <input className="input mt-1 min-h-[44px]" type="number" min={1} max={99} inputMode="numeric" value={qty} onChange={(e) => setQty(Math.max(1, Math.min(99, Number(e.target.value) || 1)))} />
        </label>
      </div>

      <div className="card p-4 sm:p-5">
        <p className="text-sm text-neutral-700" aria-live="polite">
          {picked.length === 0 ? "Tap the photos to print." : `${picked.length} ${picked.length === 1 ? "photo" : "photos"} chosen`}
        </p>
        {photos.length === 0 ? (
          <p className="text-sm text-neutral-600 mt-3">This gallery has no photos yet.</p>
        ) : (
          <div className="mt-3 grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-8 gap-2">
            {photos.map((p) => {
              const on = picked.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={on}
                  aria-label={p.filename}
                  onClick={() => setPicked((cur) => (on ? cur.filter((x) => x !== p.id) : cur.length >= 100 ? cur : [...cur, p.id]))}
                  className={`relative aspect-square rounded overflow-hidden border-2 ${on ? "border-neutral-900" : "border-transparent"}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt="" className="h-full w-full object-cover" loading="lazy" />
                  {on && <span className="absolute top-1 left-1 h-6 w-6 rounded-full bg-neutral-900 text-white text-xs flex items-center justify-center">✓</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="card p-4 sm:p-5 text-sm space-y-1" data-testid="at-cost-total">
        <div className="flex justify-between">
          <span>
            {quote?.lines.length ?? 0} {quote?.lines.length === 1 ? "print line" : "print lines"} at lab cost
          </span>
          <span>{money(quote?.subtotalCents ?? 0)}</span>
        </div>
        <div className="flex justify-between">
          <span>Delivery to the studio</span>
          <span>{money(quote?.shippingCents ?? 0)}</span>
        </div>
        <div className="flex justify-between font-medium pt-1 border-t border-neutral-100">
          <span>You pay</span>
          <span>{money(quote?.totalCents ?? 0)}</span>
        </div>
        {quote?.studioAddress ? <p className="text-xs text-neutral-500 pt-1">Delivered to {quote.studioAddress}</p> : null}
        {error && <p className="text-sm text-red-600 pt-1">{error}</p>}
        <button type="button" className="btn-primary min-h-[44px] w-full sm:w-auto mt-3" disabled={busy || blocked || !quote || quote.lines.length === 0} onClick={pay}>
          {busy ? "Opening the card page…" : "Pay and send to the lab"}
        </button>
      </div>
    </div>
  );
}

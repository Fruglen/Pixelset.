"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CARD_LAYOUTS, collageLayouts } from "@/lib/store-layouts";

// Store build 2026-12-11: design choices (cards, several photos in one print),
// the room preview and the lab's product codes for one product.
export type ExtrasProduct = {
  id: string;
  name: string;
  category: string;
  selfFulfilled: boolean;
  photoSlots: number;
  layoutIds: string;
  mockupScene: string;
  labSku: string;
  variants: { id: string; name: string; labSku: string; labOptions: string }[];
};

const optionText = (json: string) => {
  try {
    return Object.entries(JSON.parse(json || "{}") as Record<string, string>).map(([k, v]) => `${k}=${v}`).join(", ");
  } catch {
    return "";
  }
};

export default function ProductExtras({ product }: { product: ExtrasProduct }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [slots, setSlots] = useState(product.photoSlots);
  const [layouts, setLayouts] = useState<string[]>(product.layoutIds ? product.layoutIds.split(",") : []);
  const [scene, setScene] = useState(product.mockupScene);
  const [sku, setSku] = useState(product.labSku);
  const [variants, setVariants] = useState(product.variants.map((v) => ({ id: v.id, name: v.name, labSku: v.labSku, labOptions: optionText(v.labOptions) })));
  const [error, setError] = useState("");
  const physical = !["DIGITAL", "PACKAGE"].includes(product.category);
  if (!physical) return null;
  const isCard = product.category === "CARD";
  const multiOk = !["ALBUM", "CARD"].includes(product.category);
  const offered = isCard ? CARD_LAYOUTS : slots > 1 ? collageLayouts(slots) : [];
  const summary = [
    isCard ? "Client designs it" : product.photoSlots > 1 ? `${product.photoSlots} photos in one print` : "",
    !product.selfFulfilled ? (product.labSku || product.variants.some((v) => v.labSku) ? "lab codes set" : "lab codes needed") : "",
  ].filter(Boolean).join(" · ");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const res = await fetch(`/api/store/products/${product.id}/extras`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ photoSlots: isCard ? 1 : slots, layoutIds: layouts, mockupScene: scene, labSku: sku, variants }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return setError(json.error || "Could not save");
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <button type="button" className="text-[11px] underline text-neutral-500 mt-2 min-h-[44px] sm:min-h-0 text-left" onClick={() => setOpen(true)} data-testid="product-extras">
        Design, preview and lab details{summary ? ` (${summary})` : ""}
      </button>
      {open && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center sm:p-4">
          <form onSubmit={save} className="bg-white rounded-t-lg sm:rounded-lg p-5 w-full max-w-lg space-y-4 max-h-[92vh] overflow-y-auto">
            <h3 className="font-display text-lg">{product.name}</h3>

            {multiOk && (
              <div>
                <label className="label" htmlFor="px-slots">Photos in one print</label>
                <select id="px-slots" className="input" value={slots} onChange={(e) => { setSlots(Number(e.target.value)); setLayouts([]); }} data-testid="extras-slots">
                  <option value={1}>One photo (a normal print)</option>
                  {[2, 3, 4, 5, 6, 8, 9, 12].map((n) => (
                    <option key={n} value={n}>
                      {n} photos: the client arranges them in a layout
                    </option>
                  ))}
                </select>
              </div>
            )}
            {offered.length > 0 && (
              <div>
                <p className="label">{isCard ? "Card designs clients can choose" : "Layouts clients can choose"}</p>
                <p className="text-xs text-neutral-500 mb-1">Leave all unticked to offer every one.</p>
                {offered.map((l) => (
                  <label key={l.id} className="flex items-center gap-3 min-h-[44px] text-sm cursor-pointer">
                    <input type="checkbox" className="h-5 w-5" checked={layouts.includes(l.id)} onChange={() => setLayouts(layouts.includes(l.id) ? layouts.filter((x) => x !== l.id) : [...layouts, l.id])} />
                    <span>
                      {l.name} <span className="text-neutral-400">· {l.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            <div>
              <label className="label" htmlFor="px-scene">Room preview shown to clients</label>
              <select id="px-scene" className="input" value={scene} onChange={(e) => setScene(e.target.value)}>
                <option value="">Choose for me by size</option>
                <option value="sofa">On a wall above a sofa, to scale</option>
                <option value="shelf">On a shelf, to scale</option>
                <option value="table">Lying on a table</option>
                <option value="none">No room preview</option>
              </select>
            </div>

            {!product.selfFulfilled && (
              <div className="border-t border-neutral-100 pt-3 space-y-2">
                <p className="label">Lab product codes</p>
                <p className="text-xs text-neutral-500">
                  The lab&rsquo;s own code for each size, from its product list. For WHCC, the product reference; for Prodigi, the SKU. Options are written
                  like <span className="font-mono">paper=lustre, finish=matte</span>.
                </p>
                <input className="input" placeholder="Code for every size (used when a size has none)" value={sku} onChange={(e) => setSku(e.target.value)} data-testid="extras-sku" />
                {variants.map((v, i) => (
                  <div key={v.id} className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
                    <span className="text-sm">{v.name}</span>
                    <input className="input" aria-label={`Lab code for ${v.name}`} placeholder="Lab code" value={v.labSku} onChange={(e) => setVariants(variants.map((x, j) => (j === i ? { ...x, labSku: e.target.value } : x)))} />
                    <input className="input" aria-label={`Lab options for ${v.name}`} placeholder="Options" value={v.labOptions} onChange={(e) => setVariants(variants.map((x, j) => (j === i ? { ...x, labOptions: e.target.value } : x)))} />
                  </div>
                ))}
              </div>
            )}
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button className="btn-primary min-h-[44px]">Save</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

interface Item {
  index: number;
  description: string;
  qty: number;
  unitCents: number;
  kind: "fixed" | "optional" | "package";
  group: string;
  // M50: the photographer lets the client pick the quantity within a range
  qtyAdjustable: boolean;
  minQty: number;
  maxQty: number;
}

function money(cents: number) {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function Stepper({ item, value, onChange }: { item: Item; value: number; onChange: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (n: number) => Math.min(item.maxQty, Math.max(item.minQty, Math.round(n)));
  return (
    <div className="flex items-center gap-2">
      <div className="inline-flex items-center rounded-md border border-neutral-300 bg-white">
        <button
          type="button"
          className="h-11 w-11 text-lg leading-none disabled:opacity-30"
          aria-label={`Fewer ${item.description}`}
          disabled={value <= item.minQty}
          onClick={() => onChange(clamp(value - 1))}
        >
          −
        </button>
        <input
          className="h-11 w-12 text-center text-sm border-x border-neutral-200 outline-none"
          inputMode="numeric"
          aria-label={`Quantity of ${item.description}`}
          value={draft ?? String(value)}
          onChange={(e) => setDraft(e.target.value.replace(/[^\d]/g, ""))}
          onBlur={() => {
            if (draft !== null && draft !== "") onChange(clamp(Number(draft)));
            setDraft(null);
          }}
        />
        <button
          type="button"
          className="h-11 w-11 text-lg leading-none disabled:opacity-30"
          aria-label={`More ${item.description}`}
          disabled={value >= item.maxQty}
          onClick={() => onChange(clamp(value + 1))}
        >
          +
        </button>
      </div>
      <span className="text-xs text-neutral-500">
        {money(item.unitCents)} each{item.maxQty > item.minQty ? ` · ${item.minQty} to ${item.maxQty}` : ""}
      </span>
    </div>
  );
}

// Phase 5B + M50: the client builds their own selection (one package per
// choice group, any optional extras) and sets quantities where allowed; the
// total recomputes live before acceptance.
export function QuoteClient({
  token,
  items,
  initial,
  initialQuantities,
  taxRate,
  discountType,
  discountValue,
}: {
  token: string;
  items: Item[];
  initial: number[];
  initialQuantities: Record<number, number>;
  taxRate: number;
  discountType: string;
  discountValue: number;
}) {
  const router = useRouter();
  const [sel, setSel] = useState<number[]>(initial);
  const [qty, setQty] = useState<Record<number, number>>(initialQuantities);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [confirmDecline, setConfirmDecline] = useState(false);

  const groups = useMemo(() => {
    const m = new Map<string, Item[]>();
    for (const it of items) if (it.kind === "package") m.set(it.group, [...(m.get(it.group) ?? []), it]);
    return Array.from(m.entries());
  }, [items]);
  const optional = items.filter((it) => it.kind === "optional");
  const adjustableFixed = items.filter((it) => it.kind === "fixed" && it.qtyAdjustable);
  const fixedOther = items.filter((it) => it.kind === "fixed" && !it.qtyAdjustable);

  const q = (it: Item) => (it.qtyAdjustable ? qty[it.index] ?? it.qty : it.qty);
  const line = (it: Item) => Math.round(q(it) * it.unitCents);

  const totals = useMemo(() => {
    const subtotal = items.filter((it) => sel.includes(it.index)).reduce((n, it) => n + Math.round((it.qtyAdjustable ? qty[it.index] ?? it.qty : it.qty) * it.unitCents), 0);
    let discount = discountType === "PERCENT" ? Math.round((subtotal * discountValue) / 100) : discountType === "FIXED" ? discountValue : 0;
    discount = Math.min(discount, subtotal);
    const tax = Math.round(((subtotal - discount) * taxRate) / 100);
    return { subtotal, discount, tax, total: subtotal - discount + tax };
  }, [items, sel, qty, taxRate, discountType, discountValue]);

  function pickPackage(group: string, index: number) {
    const others = items.filter((it) => it.kind === "package" && it.group === group).map((it) => it.index);
    setSel([...sel.filter((i) => !others.includes(i)), index]);
  }

  async function act(action: "accept" | "decline") {
    setError("");
    setBusy(action);
    const res = await fetch(`/api/quote/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, selection: sel, quantities: qty }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) {
      setError(data.error ?? "Something went wrong.");
      if (data.status) router.refresh();
      return;
    }
    router.refresh();
  }

  const setOne = (index: number, n: number) => setQty({ ...qty, [index]: n });

  return (
    <div className="space-y-4">
      {adjustableFixed.length ? (
        <div className="card p-5">
          <h3 className="font-display text-lg mb-3">Choose your quantities</h3>
          <div className="divide-y divide-neutral-100">
            {adjustableFixed.map((it) => (
              <div key={it.index} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{it.description}</p>
                  <div className="mt-2">
                    <Stepper item={it} value={q(it)} onChange={(n) => setOne(it.index, n)} />
                  </div>
                </div>
                <span className="font-medium tabular-nums">{money(line(it))}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {groups.map(([group, list]) => (
        <div key={group} className="card p-5">
          <h3 className="font-display text-lg mb-3">Choose your {group.toLowerCase()}</h3>
          <div className="space-y-2">
            {list.map((it) => {
              const on = sel.includes(it.index);
              return (
                <div key={it.index} className={`border rounded-md text-sm ${on ? "border-neutral-900" : "border-neutral-200"}`}>
                  <label className="flex items-center justify-between gap-3 px-3 min-h-[48px] cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input type="radio" className="h-4 w-4" name={`g-${group}`} checked={on} onChange={() => pickPackage(group, it.index)} />
                      {it.description}
                    </span>
                    <span className="tabular-nums">{money(line(it))}</span>
                  </label>
                  {on && it.qtyAdjustable ? (
                    <div className="px-3 pb-3">
                      <Stepper item={it} value={q(it)} onChange={(n) => setOne(it.index, n)} />
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      ))}
      {optional.length ? (
        <div className="card p-5">
          <h3 className="font-display text-lg mb-3">Optional extras</h3>
          <div className="space-y-2">
            {optional.map((it) => {
              const on = sel.includes(it.index);
              return (
                <div key={it.index} className={`border rounded-md text-sm ${on ? "border-neutral-900" : "border-neutral-200"}`}>
                  <label className="flex items-center justify-between gap-3 px-3 min-h-[48px] cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="h-4 w-4"
                        checked={on}
                        onChange={(e) => setSel(e.target.checked ? [...sel, it.index] : sel.filter((i) => i !== it.index))}
                      />
                      {it.description}
                    </span>
                    <span className="tabular-nums">{money(line(it))}</span>
                  </label>
                  {on && it.qtyAdjustable ? (
                    <div className="px-3 pb-3">
                      <Stepper item={it} value={q(it)} onChange={(n) => setOne(it.index, n)} />
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
      {groups.length || optional.length || adjustableFixed.length ? (
        <div className="card p-5 text-sm space-y-1.5">
          {fixedOther.length ? (
            <div className="flex justify-between text-neutral-600">
              <span>Included items</span>
              <span className="tabular-nums">{money(fixedOther.reduce((n, it) => n + line(it), 0))}</span>
            </div>
          ) : null}
          <div className="flex justify-between text-neutral-600">
            <span>Subtotal</span>
            <span className="tabular-nums">{money(totals.subtotal)}</span>
          </div>
          {totals.discount > 0 ? (
            <div className="flex justify-between text-neutral-600">
              <span>Discount</span>
              <span className="tabular-nums">-{money(totals.discount)}</span>
            </div>
          ) : null}
          {totals.tax > 0 ? (
            <div className="flex justify-between text-neutral-600">
              <span>Tax ({taxRate}%)</span>
              <span className="tabular-nums">{money(totals.tax)}</span>
            </div>
          ) : null}
          <div className="flex justify-between font-semibold border-t border-neutral-200 pt-1.5">
            <span>Your total</span>
            <span className="tabular-nums">{money(totals.total)}</span>
          </div>
        </div>
      ) : null}
      <div className="card p-5 sm:p-6 text-center space-y-4 sticky bottom-3 sm:static shadow-lg sm:shadow-none">
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <p className="text-sm text-neutral-600 hidden sm:block">Happy with your selection? Accepting turns it into an invoice.</p>
        {confirmDecline ? (
          <div className="space-y-3">
            <p className="text-sm text-neutral-700">Decline this quote? You can still contact the studio afterwards.</p>
            <div className="flex flex-col sm:flex-row justify-center gap-2">
              <button className="btn-danger min-h-[44px]" disabled={!!busy} onClick={() => act("decline")}>
                {busy === "decline" ? "Declining…" : "Yes, decline"}
              </button>
              <button className="btn-secondary min-h-[44px]" disabled={!!busy} onClick={() => setConfirmDecline(false)}>
                Keep it open
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row justify-center gap-2 sm:gap-3">
            <button className="btn-primary min-h-[44px]" disabled={!!busy} onClick={() => act("accept")}>
              {busy === "accept" ? "Accepting…" : `Accept quote, ${money(totals.total)}`}
            </button>
            <button className="btn-secondary min-h-[44px]" disabled={!!busy} onClick={() => setConfirmDecline(true)}>
              Decline
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CreatePriceSheetForm } from "../price-sheets/price-sheets-client";

type Sheet = { id: string; name: string; products: number; collections: number; isDefault: boolean };

function RowMenu({ sheet }: { sheet: Sheet }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  async function remove() {
    setOpen(false);
    const msg =
      sheet.collections > 0
        ? `Delete "${sheet.name}"? Its ${sheet.products} product(s) are removed and ${sheet.collections} collection(s) lose their store.`
        : `Delete "${sheet.name}" and its ${sheet.products} product(s)?`;
    if (!confirm(msg)) return;
    const res = await fetch(`/api/store/price-sheets/${sheet.id}`, { method: "DELETE" });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      alert(json.error || "Could not delete");
    }
    router.refresh();
  }

  return (
    <div className="relative" ref={ref} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <button
        type="button"
        aria-label="Price sheet actions"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        className="h-8 w-8 rounded-md flex items-center justify-center text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100"
      >
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 mt-1 w-40 rounded-lg border border-neutral-200 bg-white shadow-lift py-1 z-30">
          <Link href={`/store/price-sheets/${sheet.id}`} className="block px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-50">
            Edit
          </Link>
          <Link href="/store/price-sheets" className="block px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-50">
            Assign to collections
          </Link>
          <button type="button" onClick={remove} className="block w-full text-left px-4 py-2 text-sm text-red-600 hover:bg-neutral-50">
            Delete
          </button>
        </div>
      )}
    </div>
  );
}

export default function ProductsClient({ sheets }: { sheets: Sheet[] }) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-y-3">
        <h1 className="text-lg font-medium text-neutral-900">Price Sheets</h1>
        <button className="btn-primary" onClick={() => setCreating((v) => !v)}>
          + Add Price Sheet
        </button>
      </div>

      {creating && <CreatePriceSheetForm onCancel={() => setCreating(false)} />}

      {sheets.length === 0 ? (
        !creating && (
          <p className="text-sm text-neutral-400">
            No price sheets yet. Add a price sheet, add products to it, then assign it to a collection.
          </p>
        )
      ) : (
        <div className="card divide-y divide-neutral-100">
          {sheets.map((s) => (
            <div
              key={s.id}
              role="link"
              tabIndex={0}
              onClick={() => router.push(`/store/price-sheets/${s.id}`)}
              onKeyDown={(e) => {
                if (e.key === "Enter") router.push(`/store/price-sheets/${s.id}`);
              }}
              className="flex items-center gap-4 px-4 py-4 cursor-pointer hover:bg-neutral-50"
            >
              <div className="flex-1 min-w-0 flex items-center gap-3">
                {s.isDefault && (
                  <span className="text-[10px] font-medium uppercase tracking-wide px-2 py-0.5 rounded bg-brand-50 text-brand-700 shrink-0">
                    Default
                  </span>
                )}
                <p className="font-medium text-neutral-900 truncate">{s.name}</p>
              </div>
              <p className="text-sm text-neutral-500 w-28 shrink-0">
                {s.products} Product{s.products === 1 ? "" : "s"}
              </p>
              <p className="text-sm text-neutral-500 w-28 shrink-0">
                {s.collections} Collection{s.collections === 1 ? "" : "s"}
              </p>
              <RowMenu sheet={s} />
            </div>
          ))}
        </div>
      )}

      <p className="text-xs text-neutral-400">
        <Link href="/store/products/all" className="underline hover:text-neutral-600">
          View all products across price sheets
        </Link>
      </p>
    </div>
  );
}

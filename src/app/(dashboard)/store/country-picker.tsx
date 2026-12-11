"use client";

import { useMemo, useState } from "react";
import { ALL_COUNTRIES } from "@/lib/store-rules";

// Store build (S46): pick countries from the full list, with search and quick sets.
const SETS: { label: string; codes: string[] }[] = [
  { label: "United States only", codes: ["US"] },
  { label: "US and Canada", codes: ["US", "CA"] },
  { label: "UK and Ireland", codes: ["GB", "IE"] },
  { label: "Europe", codes: ["GB", "IE", "DE", "FR", "ES", "IT", "NL", "BE", "PT", "AT", "CH", "SE", "NO", "DK", "FI", "IS", "LU", "PL", "CZ", "SK", "HU", "RO", "BG", "GR", "HR", "SI", "EE", "LV", "LT", "MT", "CY"] },
  { label: "Australia and New Zealand", codes: ["AU", "NZ"] },
];

export function CountryPicker({ value, onChange, allLabel = "Everywhere" }: { value: string[]; onChange: (codes: string[]) => void; allLabel?: string }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const shown = useMemo(() => ALL_COUNTRIES.filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase())), [q]);
  const toggle = (code: string) => onChange(value.includes(code) ? value.filter((c) => c !== code) : [...value, code]);
  return (
    <div className="space-y-2" data-testid="country-picker">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={`min-h-[44px] px-3 rounded-full border text-sm ${value.length === 0 ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-300"}`} onClick={() => onChange([])}>
          {allLabel}
        </button>
        {SETS.map((s) => (
          <button key={s.label} type="button" className="min-h-[44px] px-3 rounded-full border border-neutral-300 text-sm hover:border-neutral-500" onClick={() => onChange(s.codes)}>
            {s.label}
          </button>
        ))}
      </div>
      <p className="text-sm text-neutral-600">
        {value.length === 0
          ? `${allLabel}: all ${ALL_COUNTRIES.length} countries on the list.`
          : `${value.length} ${value.length === 1 ? "country" : "countries"}: ${value
              .slice(0, 8)
              .map((c) => ALL_COUNTRIES.find((x) => x.code === c)?.name ?? c)
              .join(", ")}${value.length > 8 ? ` and ${value.length - 8} more` : ""}`}
      </p>
      <button type="button" className="text-sm underline text-neutral-600 min-h-[44px]" onClick={() => setOpen(!open)}>
        {open ? "Hide the country list" : "Choose countries one by one"}
      </button>
      {open && (
        <div className="border border-neutral-200 rounded-md p-3">
          <input className="input mb-2" placeholder="Search countries" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="max-h-64 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-x-4">
            {shown.map((c) => (
              <label key={c.code} className="flex items-center gap-3 min-h-[44px] text-sm cursor-pointer">
                <input type="checkbox" className="h-5 w-5" checked={value.includes(c.code)} onChange={() => toggle(c.code)} />
                {c.name}
              </label>
            ))}
            {shown.length === 0 && <p className="text-sm text-neutral-400 py-2">No country matches.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

// Small building blocks shared by the Edit view panels: a slider with
// double-click reset, a collapsible section, chips, a group picker.

import { useState, type ReactNode } from "react";
import { SYNC_GROUPS, type SyncGroup } from "@/lib/editor/recipe";
import { clampToSlider, formatSlider, type SliderDef } from "../edit-logic";

/** Track backgrounds for temperature, tint and hue sliders (colour words, no hex). */
const TRACKS: Record<NonNullable<SliderDef["track"]>, string> = {
  temp: "linear-gradient(90deg, hsl(212 80% 55%), hsl(0 0% 88%), hsl(45 90% 55%))",
  tint: "linear-gradient(90deg, hsl(120 55% 45%), hsl(0 0% 88%), hsl(300 60% 55%))",
  hue: "linear-gradient(90deg, hsl(0 80% 55%), hsl(60 80% 55%), hsl(120 80% 45%), hsl(180 80% 45%), hsl(240 80% 60%), hsl(300 80% 55%), hsl(360 80% 55%))",
  sat: "linear-gradient(90deg, hsl(0 0% 60%), hsl(0 90% 55%))",
};

export function Slider({
  def,
  value,
  onChange,
  onDragging,
  label,
  trackCss,
  disabled,
}: {
  def: SliderDef;
  value: number;
  onChange: (v: number) => void;
  onDragging?: (on: boolean) => void;
  label?: string;
  trackCss?: string;
  disabled?: boolean;
}) {
  const changed = value !== def.def;
  const track = trackCss ?? (def.track ? TRACKS[def.track] : undefined);
  const id = `sl-${def.path.replace(/\W/g, "-")}-${label ?? ""}`.replace(/\s+/g, "");
  return (
    <div className="py-1" onDoubleClick={() => !disabled && onChange(def.def)} title="Double click to reset">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className={`text-[13px] ${changed ? "text-ink font-medium" : "text-neutral-600"}`}>
          {label ?? def.label}
        </label>
        <button
          type="button"
          className="font-mono text-[11px] text-neutral-500 tabular-nums hover:text-ink"
          onClick={() => !disabled && onChange(def.def)}
          aria-label={`Reset ${label ?? def.label}`}
          title="Reset"
        >
          {formatSlider(def, value)}
        </button>
      </div>
      <div className="relative flex h-11 items-center md:h-7">
        {track && <div className="pointer-events-none absolute inset-x-0 top-1/2 h-1 -translate-y-1/2" style={{ background: track }} />}
        <input
          id={id}
          type="range"
          min={def.min}
          max={def.max}
          step={def.step}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(clampToSlider(def, Number(e.target.value)))}
          onPointerDown={() => onDragging?.(true)}
          onPointerUp={() => onDragging?.(false)}
          onPointerCancel={() => onDragging?.(false)}
          onKeyUp={() => onDragging?.(false)}
          onBlur={() => onDragging?.(false)}
          className={`relative w-full cursor-pointer accent-neutral-900 ${track ? "opacity-90" : ""}`}
        />
      </div>
    </div>
  );
}

export function Section({
  title,
  children,
  defaultOpen = false,
  changed,
  onReset,
  right,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  changed?: boolean;
  onReset?: () => void;
  right?: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-b border-neutral-200">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setOpen(!open)} className="flex min-h-[44px] flex-1 items-center gap-2 text-left" aria-expanded={open}>
          <span className={`inline-block w-3 font-mono text-[11px] text-neutral-500 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden>
            ›
          </span>
          <span className="sheet-label !text-ink">{title}</span>
          {changed && <span className="h-1.5 w-1.5 rounded-full bg-ink" aria-label="changed" />}
        </button>
        {right}
        {changed && onReset && (
          <button type="button" onClick={onReset} className="min-h-[44px] px-2 font-mono text-[11px] uppercase text-neutral-500 hover:text-ink">
            Reset
          </button>
        )}
      </div>
      {open && <div className="pb-3">{children}</div>}
    </section>
  );
}

export function Chip({ active, onClick, children, title, disabled }: { active?: boolean; onClick: () => void; children: ReactNode; title?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      disabled={disabled}
      aria-pressed={active}
      className={`min-h-[44px] rounded border px-3 text-[13px] transition-colors disabled:opacity-50 md:min-h-[34px] ${
        active ? "border-ink bg-ink text-white" : "border-neutral-300 bg-white text-ink hover:border-ink"
      }`}
    >
      {children}
    </button>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 text-[13px] text-ink md:min-h-[36px]">
      <span>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? "bg-ink" : "bg-neutral-300"}`}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`} />
      </button>
    </label>
  );
}

export function GroupPicker({ value, onChange }: { value: SyncGroup[]; onChange: (g: SyncGroup[]) => void }) {
  const all = SYNC_GROUPS.map((g) => g.id);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="label !mb-0">Settings to include</span>
        <span className="flex gap-3">
          <button type="button" className="min-h-[36px] font-mono text-[11px] uppercase text-neutral-500 hover:text-ink" onClick={() => onChange(all as SyncGroup[])}>
            All
          </button>
          <button type="button" className="min-h-[36px] font-mono text-[11px] uppercase text-neutral-500 hover:text-ink" onClick={() => onChange([])}>
            None
          </button>
        </span>
      </div>
      <ul className="grid grid-cols-1 gap-x-3 sm:grid-cols-2 md:grid-cols-1">
        {SYNC_GROUPS.map((g) => {
          const on = value.includes(g.id);
          return (
            <li key={g.id}>
              <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-[13px] text-ink md:min-h-[30px]">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-neutral-900"
                  checked={on}
                  onChange={() => onChange(on ? value.filter((x) => x !== g.id) : [...value, g.id])}
                />
                {g.label}
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function Progress({ done, total, label }: { done: number; total: number; label: string }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="mt-2" role="status" aria-live="polite">
      <div className="frame-meta mb-1">
        {label} {done}/{total}
      </div>
      <div className="h-1 w-full bg-neutral-100">
        <div className="h-1 bg-ink transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function Note({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "warn" }) {
  return <p className={`mt-2 text-[12px] leading-snug ${tone === "warn" ? "text-amber-800" : "text-neutral-600"}`}>{children}</p>;
}

/** Fetch JSON with a plain error message. */
export async function jsonFetch<T>(url: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string; data: Record<string, unknown> | null }> {
  try {
    const res = await fetch(url, init);
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) return { ok: false, status: res.status, error: (data && typeof data.error === "string" && data.error) || `Something went wrong (${res.status})`, data };
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, status: 0, error: "Could not reach Pixora. Check your connection.", data: null };
  }
}

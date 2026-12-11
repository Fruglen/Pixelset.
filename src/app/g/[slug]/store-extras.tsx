"use client";

import { useMemo, useState } from "react";
import { TAX_REGIONS } from "@/lib/store-rates";
import { storeExtraT } from "@/lib/gallery-i18n-extra";
import {
  DESIGN_BACKGROUNDS,
  DESIGN_INKS,
  cleanDesignData,
  designProblem,
  sizeRatio,
  type DesignData,
  type DesignLayout,
} from "@/lib/store-layouts";

// Store build 2026-12-11: the address form (S46), the card and multi-photo
// designer (S17, S18) and true-to-scale room previews (S08) for the gallery store.

export type ShipToForm = { line1: string; line2: string; city: string; region: string; postal: string; country: string; phone: string };
export const emptyShipTo = (country = "US"): ShipToForm => ({ line1: "", line2: "", city: "", region: "", postal: "", country, phone: "" });

export function AddressFields({
  lang,
  value,
  onChange,
  countries,
  pickup,
}: {
  lang: string;
  value: ShipToForm;
  onChange: (v: ShipToForm) => void;
  countries: { code: string; name: string }[];
  pickup: boolean; // collecting in person: only the country and region are asked, for tax
}) {
  const x = storeExtraT(lang);
  const regions = TAX_REGIONS.filter((r) => r.country === value.country);
  const set = (patch: Partial<ShipToForm>) => onChange({ ...value, ...patch });
  const needRegion = value.country === "US" || value.country === "CA";
  return (
    <fieldset className="space-y-3" data-testid="ship-address">
      {!pickup && (
        <>
          <legend className="label">{x("deliveryAddress")}</legend>
          <div>
            <label className="sr-only" htmlFor="ship-line1">{x("street")}</label>
            <input id="ship-line1" className="input" placeholder={x("street")} autoComplete="address-line1" value={value.line1} onChange={(e) => set({ line1: e.target.value })} required />
          </div>
          <div>
            <label className="sr-only" htmlFor="ship-line2">{x("apt")}</label>
            <input id="ship-line2" className="input" placeholder={x("apt")} autoComplete="address-line2" value={value.line2} onChange={(e) => set({ line2: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="sr-only" htmlFor="ship-city">{x("city")}</label>
              <input id="ship-city" className="input" placeholder={x("city")} autoComplete="address-level2" value={value.city} onChange={(e) => set({ city: e.target.value })} required />
            </div>
            <div>
              <label className="sr-only" htmlFor="ship-postal">{x("postal")}</label>
              <input id="ship-postal" className="input" placeholder={x("postal")} autoComplete="postal-code" value={value.postal} onChange={(e) => set({ postal: e.target.value })} required={["US", "CA", "GB", "AU", "NZ", "DE", "FR"].includes(value.country)} />
            </div>
          </div>
        </>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="ship-country">{x("country")}</label>
          <select id="ship-country" className="input" autoComplete="country" value={value.country} onChange={(e) => set({ country: e.target.value, region: "" })}>
            {!countries.some((c) => c.code === value.country) && <option value={value.country}>{x("choose")}</option>}
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ship-region">{x("stateProvince")}</label>
          {regions.length > 0 ? (
            <select id="ship-region" className="input" autoComplete="address-level1" value={value.region} onChange={(e) => set({ region: e.target.value })} required={needRegion && !pickup}>
              <option value="">{x("choose")}</option>
              {regions.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.name}
                </option>
              ))}
            </select>
          ) : (
            <input id="ship-region" className="input" autoComplete="address-level1" value={value.region} onChange={(e) => set({ region: e.target.value })} />
          )}
        </div>
      </div>
      {!pickup && (
        <div>
          <label className="sr-only" htmlFor="ship-phone">{x("phone")}</label>
          <input id="ship-phone" className="input" type="tel" placeholder={x("phone")} autoComplete="tel" value={value.phone} onChange={(e) => set({ phone: e.target.value })} />
        </div>
      )}
    </fieldset>
  );
}

// ---------------------------------------------------------------- design preview

const FONT: Record<string, string> = {
  serif: "Georgia, 'Times New Roman', serif",
  sans: "Helvetica, Arial, sans-serif",
  script: "'Snell Roundhand', 'Brush Script MT', cursive",
};

/** Draws a layout exactly as the print file is made: same fractions, same crop. */
export function DesignPreview({
  layout,
  data,
  photoUrls,
  ratio,
  activeSlot = -1,
  onSlot,
  className = "",
}: {
  layout: DesignLayout;
  data: DesignData;
  photoUrls: Record<string, string>;
  ratio: number; // width / height
  activeSlot?: number;
  onSlot?: (i: number) => void;
  className?: string;
}) {
  const H = 1000;
  const W = Math.round(H * ratio);
  const uid = useMemo(() => Math.random().toString(36).slice(2, 8), []);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={className} role="img" aria-label={layout.name} data-testid="design-preview" style={{ background: data.bg, boxShadow: "0 1px 6px rgba(0,0,0,.18)" }}>
      <defs>
        {layout.slots.map((s, i) => {
          const x = s.x * W, y = s.y * H, w = s.w * W, h = s.h * H, r = w / 2;
          return (
            <clipPath key={i} id={`c${uid}${i}`}>
              {s.round ? <path d={`M${x} ${y + h} V${y + r} A${r} ${r} 0 0 1 ${x + w} ${y + r} V${y + h} Z`} /> : <rect x={x} y={y} width={w} height={h} />}
            </clipPath>
          );
        })}
      </defs>
      {layout.slots.map((s, i) => {
        const x = s.x * W, y = s.y * H, w = s.w * W, h = s.h * H;
        const url = photoUrls[data.slots[i]];
        return (
          <g key={i} onClick={onSlot ? () => onSlot(i) : undefined} style={onSlot ? { cursor: "pointer" } : undefined} data-slot={i}>
            <g clipPath={`url(#c${uid}${i})`}>
              <rect x={x} y={y} width={w} height={h} fill="#d9d9d9" />
              {url ? <image href={url} x={x} y={y} width={w} height={h} preserveAspectRatio="xMidYMid slice" /> : <text x={x + w / 2} y={y + h / 2} fontSize={Math.min(w, h) * 0.28} textAnchor="middle" dominantBaseline="central" fill="#8a8a8a">+</text>}
            </g>
            {i === activeSlot && <rect x={x + 3} y={y + 3} width={w - 6} height={h - 6} fill="none" stroke="#2563eb" strokeWidth={6} strokeDasharray="14 10" />}
          </g>
        );
      })}
      {layout.texts.map((t) => {
        const value = data.texts[t.id] || "";
        const shown = value || t.placeholder;
        const px = t.size * H;
        return (
          <text key={t.id} x={t.x * W} y={t.y * H} fontSize={px} textAnchor="middle" fill={data.ink} opacity={value ? 1 : 0.35} fontFamily={FONT[t.style ?? "serif"]} letterSpacing={t.upper ? px * 0.18 : undefined}>
            {t.upper ? shown.toUpperCase() : shown}
          </text>
        );
      })}
    </svg>
  );
}

// ---------------------------------------------------------------- designer

export type DesignResult = { layoutId: string; data: DesignData; firstPhotoUrl: string };
type DesignPhoto = { id: string; url: string; filename: string };

export function DesignDialog({
  lang,
  productName,
  sizeName,
  layouts,
  photos,
  startPhotoId,
  addLabel,
  onClose,
  onDone,
}: {
  lang: string;
  productName: string;
  sizeName: string;
  layouts: DesignLayout[];
  photos: DesignPhoto[];
  startPhotoId: string;
  addLabel: string;
  onClose: () => void;
  onDone: (r: DesignResult) => void;
}) {
  const x = storeExtraT(lang);
  const [layout, setLayout] = useState<DesignLayout>(layouts[0]);
  const [data, setData] = useState<DesignData>(() => ({ ...cleanDesignData({ slots: [startPhotoId] }, layouts[0]) }));
  const [slot, setSlot] = useState(layouts[0].slots.length > 1 ? 1 : 0);
  const urls = useMemo(() => Object.fromEntries(photos.map((p) => [p.id, p.url])), [photos]);
  const ratio = sizeRatio(sizeName, layout.portrait) ?? (layout.kind === "CARD" ? (layout.portrait ? 5 / 7 : 7 / 5) : layout.portrait ? 4 / 5 : 5 / 4);
  const todo = designProblem(data, layout);

  function pickLayout(l: DesignLayout) {
    // Keep the photos and wording already chosen when the layout changes.
    const next = cleanDesignData({ slots: data.slots, texts: data.texts, bg: l.bg, ink: l.ink }, l);
    setLayout(l);
    setData(next);
    const firstEmpty = next.slots.findIndex((s) => !s);
    setSlot(firstEmpty === -1 ? 0 : firstEmpty);
  }
  function place(photoId: string) {
    const slots = [...data.slots];
    slots[slot] = photoId;
    setData({ ...data, slots });
    const nextEmpty = slots.findIndex((s, i) => !s && i !== slot);
    if (nextEmpty !== -1) setSlot(nextEmpty);
  }
  function autoFill() {
    const used = new Set(data.slots.filter(Boolean));
    const spare = photos.filter((p) => !used.has(p.id));
    const slots = data.slots.map((s) => s || spare.shift()?.id || "");
    setData({ ...data, slots });
  }

  return (
    <div className="fixed inset-0 z-[90] bg-white text-ink flex flex-col" data-testid="design-dialog">
      <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-200">
        <h3 className="font-display text-lg truncate">{x("designTitle", { product: productName })}</h3>
        <button type="button" onClick={onClose} aria-label="Close" className="h-11 w-11 -mr-2 text-neutral-500">✕</button>
      </div>
      <div className="flex-1 min-h-0 flex flex-col md:flex-row">
        <div className="bg-[#efe9dd] flex items-center justify-center p-4 md:flex-1 shrink-0">
          <DesignPreview layout={layout} data={data} photoUrls={urls} ratio={ratio} activeSlot={slot} onSlot={setSlot} className={ratio >= 1 ? "w-full max-w-xl h-auto" : "h-[38vh] md:h-[70vh] w-auto"} />
        </div>
        <div className="md:w-[380px] overflow-y-auto p-4 space-y-4 flex-1 md:flex-none">
          {layouts.length > 1 && (
            <div>
              <p className="label">{x("layout")}</p>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {layouts.map((l) => (
                  <button key={l.id} type="button" onClick={() => pickLayout(l)} data-testid={`layout-${l.id}`} className={`min-h-[44px] px-3 rounded-full border text-sm whitespace-nowrap ${l.id === layout.id ? "bg-neutral-900 text-white border-neutral-900" : "border-neutral-300"}`}>
                    {l.name}
                  </button>
                ))}
              </div>
              <p className="text-xs text-neutral-500 mt-1">{layout.hint}</p>
            </div>
          )}
          <div>
            <div className="flex items-center justify-between">
              <p className="label !mb-0">{x("photos")}</p>
              <div className="flex gap-3">
                {layout.slots.length > 1 && (
                  <button type="button" className="text-sm underline min-h-[44px]" onClick={autoFill} data-testid="design-autofill">
                    {x("autoFill")}
                  </button>
                )}
                <button type="button" className="text-sm underline text-neutral-500 min-h-[44px]" onClick={() => setData({ ...data, slots: data.slots.map(() => "") })}>
                  {x("clear")}
                </button>
              </div>
            </div>
            <p className="text-xs text-neutral-500 mb-2">{x("tapSlot")}</p>
            <div className="grid grid-cols-5 gap-1.5 max-h-48 overflow-y-auto">
              {photos.map((p) => (
                <button key={p.id} type="button" onClick={() => place(p.id)} className={`relative aspect-square rounded overflow-hidden ${data.slots.includes(p.id) ? "ring-2 ring-neutral-900" : ""}`} aria-label={p.filename}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt="" loading="lazy" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          </div>
          {layout.texts.length > 0 && (
            <div className="space-y-2">
              <p className="label">{x("wording")}</p>
              {layout.texts.map((t) => (
                <div key={t.id}>
                  <label className="sr-only" htmlFor={`dt-${t.id}`}>{t.label}</label>
                  <input id={`dt-${t.id}`} className="input" maxLength={t.max} placeholder={`${t.label}: ${t.placeholder}`} value={data.texts[t.id] ?? ""} onChange={(e) => setData({ ...data, texts: { ...data.texts, [t.id]: e.target.value } })} />
                </div>
              ))}
            </div>
          )}
          <div>
            <p className="label">{x("colours")}</p>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-neutral-500 w-20">{x("background")}</span>
              {DESIGN_BACKGROUNDS.map((c) => (
                <button key={c} type="button" aria-label={c} onClick={() => setData({ ...data, bg: c })} className={`h-9 w-9 rounded-full border ${data.bg === c ? "ring-2 ring-offset-2 ring-neutral-900" : "border-neutral-300"}`} style={{ background: c }} />
              ))}
            </div>
            {layout.texts.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap mt-2">
                <span className="text-xs text-neutral-500 w-20">{x("textColour")}</span>
                {DESIGN_INKS.map((c) => (
                  <button key={c} type="button" aria-label={c} onClick={() => setData({ ...data, ink: c })} className={`h-9 w-9 rounded-full border ${data.ink === c ? "ring-2 ring-offset-2 ring-neutral-900" : "border-neutral-300"}`} style={{ background: c }} />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="border-t border-neutral-200 p-4 flex items-center gap-3">
        <p className="text-xs text-neutral-500 flex-1" data-testid="design-todo">{todo || x("previewNote")}</p>
        <button type="button" className="btn-primary min-h-[44px]" disabled={!!todo} data-testid="design-add" onClick={() => onDone({ layoutId: layout.id, data, firstPhotoUrl: urls[data.slots[0]] ?? "" })}>
          {addLabel}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- room previews (S08)

/** The print's longest side in inches, read from a size name such as "16×20". */
function inches(sizeName: string): { w: number; h: number } | null {
  const m = /(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/i.exec(sizeName || "");
  if (!m) return null;
  return { w: Number(m[1]), h: Number(m[2]) };
}

export function mockupScene(category: string, sizeName: string, override = ""): "sofa" | "shelf" | "table" | "none" {
  if (override === "sofa" || override === "shelf" || override === "table" || override === "none") return override;
  if (category === "DIGITAL" || category === "PACKAGE") return "none";
  if (category === "CARD" || category === "ALBUM") return "table";
  const size = inches(sizeName);
  const long = size ? Math.max(size.w, size.h) : 10;
  return long >= 14 || ["CANVAS", "METAL", "ACRYLIC", "WOOD", "FRAMED"].includes(category) ? "sofa" : "shelf";
}

/**
 * The client's own photo shown as the finished product in a room, drawn to
 * real scale: the sofa is 84 inches wide, the shelf 36, so an 8×10 looks
 * small and a 30×40 looks big, as they will at home.
 */
export function RoomMockup({
  photoUrl,
  portrait,
  category,
  sizeName,
  frame = "",
  scene,
  lang = "en",
  className = "",
  hideNote = false,
}: {
  photoUrl: string;
  portrait: boolean;
  category: string;
  sizeName: string;
  frame?: string;
  scene: "sofa" | "shelf" | "table";
  lang?: string;
  className?: string;
  hideNote?: boolean;
}) {
  const x = storeExtraT(lang);
  const size = inches(sizeName) ?? { w: 8, h: 10 };
  const long = Math.max(size.w, size.h);
  const short = Math.min(size.w, size.h);
  const wIn = portrait ? short : long;
  const hIn = portrait ? long : short;
  // Scene is 800 x 520 units.
  const ppi = scene === "sofa" ? 420 / 84 : scene === "shelf" ? 420 / 36 : 14;
  const w = wIn * ppi;
  const h = hIn * ppi;
  const cx = 400;
  const framed = category === "FRAMED" || !!frame;
  const border = framed ? Math.max(6, ppi * 1.2) : 0;
  const frameColour = /white/i.test(frame) ? "#f7f7f5" : /oak|natural|wood|walnut/i.test(frame) ? "#9a7248" : /gold/i.test(frame) ? "#b8974e" : "#1d1d1d";
  const depth = category === "CANVAS" ? 5 : category === "METAL" || category === "ACRYLIC" ? 2 : 0;
  const bottom = scene === "sofa" ? 250 : scene === "shelf" ? 372 : 0;
  const top = scene === "table" ? 260 - h / 2 : Math.max(18, bottom - h - (scene === "sofa" ? 30 : 0));
  const left = cx - w / 2;
  const note = scene === "sofa" ? x("toScale") : scene === "shelf" ? x("onShelf") : x("onTable");
  return (
    <figure className={className} data-testid="room-mockup" data-scene={scene}>
      <svg viewBox="0 0 800 520" className="w-full h-auto rounded-md" role="img" aria-label={note}>
        {scene === "table" ? (
          <>
            <rect width="800" height="520" fill="#c9b79c" />
            <rect width="800" height="520" fill="url(#grain)" opacity=".25" />
            <defs>
              <pattern id="grain" width="120" height="14" patternUnits="userSpaceOnUse">
                <rect width="120" height="1" y="6" fill="#8d7858" />
              </pattern>
            </defs>
            <g transform={`rotate(-4 ${cx} 260)`}>
              <rect x={left + 6} y={top + 8} width={w} height={h} fill="#000" opacity=".18" />
              {category === "ALBUM" && <rect x={left - 8} y={top - 6} width={w + 16} height={h + 12} rx="4" fill="#5b4636" />}
              <rect x={left} y={top} width={w} height={h} fill="#fff" />
              <image href={photoUrl} x={left + (category === "CARD" ? 0 : 0)} y={top} width={w} height={h} preserveAspectRatio="xMidYMid slice" />
            </g>
          </>
        ) : (
          <>
            <rect width="800" height="520" fill="#e9e4dc" />
            <rect y="440" width="800" height="80" fill="#b99f7c" />
            <rect y="432" width="800" height="10" fill="#f4f1ec" />
            {scene === "sofa" ? (
              <g>
                <rect x="190" y="300" width="420" height="110" rx="22" fill="#7d8a86" />
                <rect x="170" y="330" width="60" height="100" rx="18" fill="#6e7b77" />
                <rect x="570" y="330" width="60" height="100" rx="18" fill="#6e7b77" />
                <rect x="205" y="350" width="390" height="70" rx="14" fill="#8c9995" />
                <rect x="215" y="425" width="12" height="18" fill="#4a3b2a" />
                <rect x="573" y="425" width="12" height="18" fill="#4a3b2a" />
                <rect x="250" y="322" width="80" height="56" rx="12" fill="#d8c9a8" />
                <rect x="660" y="250" width="10" height="190" fill="#6b5a45" />
                <ellipse cx="665" cy="240" rx="46" ry="60" fill="#55705a" />
              </g>
            ) : (
              <g>
                <rect x="190" y="372" width="420" height="14" fill="#8a6b45" />
                <rect x="210" y="386" width="10" height="46" fill="#6d5335" />
                <rect x="580" y="386" width="10" height="46" fill="#6d5335" />
                <rect x="530" y="322" width="34" height="50" rx="6" fill="#c7b9a3" />
                <ellipse cx="547" cy="308" rx="26" ry="22" fill="#55705a" />
              </g>
            )}
            <rect x={left - border + 5} y={top - border + 7} width={w + border * 2} height={h + border * 2} fill="#000" opacity=".16" />
            {depth > 0 && <rect x={left + depth} y={top + depth} width={w} height={h} fill="#3b3b3b" />}
            {framed && <rect x={left - border} y={top - border} width={w + border * 2} height={h + border * 2} fill={frameColour} />}
            <rect x={left} y={top} width={w} height={h} fill="#fff" />
            <image href={photoUrl} x={left} y={top} width={w} height={h} preserveAspectRatio="xMidYMid slice" />
            {(category === "METAL" || category === "ACRYLIC") && <rect x={left} y={top} width={w} height={h} fill="url(#gloss)" />}
            <defs>
              <linearGradient id="gloss" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#fff" stopOpacity=".28" />
                <stop offset=".4" stopColor="#fff" stopOpacity="0" />
              </linearGradient>
            </defs>
          </>
        )}
      </svg>
      {!hideNote && <figcaption className="text-[11px] text-neutral-500 mt-1">{note}</figcaption>}
    </figure>
  );
}

// ---------------------------------------------------------------- shop with personalised previews (S08)

interface ShopProduct {
  id: string;
  name: string;
  category: string;
  mockupScene?: string;
  sizeName: string;
  price: string;
}
interface ShopPhoto {
  id: string;
  url: string;
  filename: string;
  portrait: boolean;
}

/**
 * Every product in the store, each shown as the finished item with one of
 * this gallery's own photos. The client can try any photo on any product
 * with one tap, then carry on to sizes and the cart.
 */
export function ShopDialog({
  lang,
  products,
  photos,
  showcase,
  startCategory = "",
  onPick,
  onClose,
}: {
  lang: string;
  products: ShopProduct[];
  photos: ShopPhoto[];
  showcase: string[];
  startCategory?: string;
  onPick: (photoId: string, productId: string) => void;
  onClose: () => void;
}) {
  const x = storeExtraT(lang);
  // The photographer's chosen photos first, then the rest of the gallery.
  const ordered = useMemo(() => {
    const chosen = showcase.map((id) => photos.find((p) => p.id === id)).filter((p): p is ShopPhoto => !!p);
    return [...chosen, ...photos.filter((p) => !showcase.includes(p.id))];
  }, [photos, showcase]);
  const [photoId, setPhotoId] = useState(ordered[0]?.id ?? "");
  const [touched, setTouched] = useState(false);
  const list = useMemo(() => {
    const first = products.filter((p) => p.category === startCategory);
    return [...first, ...products.filter((p) => p.category !== startCategory)];
  }, [products, startCategory]);
  const strip = ordered.slice(0, 40);
  if (ordered.length === 0) return null;
  return (
    <div className="fixed inset-0 z-[70] bg-black/50 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose} data-testid="shop-dialog">
      <div className="bg-white text-ink w-full max-w-4xl max-h-[92vh] rounded-t-xl sm:rounded-lg flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 pt-3">
          <h3 className="font-display text-lg">{x("shopTitle")}</h3>
          <button onClick={onClose} aria-label={x("close")} className="h-11 w-11 -mr-2 flex items-center justify-center text-2xl leading-none text-neutral-500">
            ×
          </button>
        </div>
        <p className="px-4 text-sm text-neutral-600">{x("shopIntro")}</p>
        <div className="px-4 py-3 flex gap-2 overflow-x-auto border-b border-neutral-100" aria-label={x("photos")}>
          {strip.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                setPhotoId(p.id);
                setTouched(true);
              }}
              aria-pressed={p.id === photoId && touched}
              aria-label={p.filename}
              className={`shrink-0 h-14 w-14 rounded overflow-hidden border-2 ${touched && p.id === photoId ? "border-neutral-900" : "border-transparent"}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt="" className="h-full w-full object-cover" loading="lazy" />
            </button>
          ))}
        </div>
        <div className="overflow-y-auto p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {list.map((prod, i) => {
            // Until the client picks a photo, each product shows a different one.
            const shown = touched ? ordered.find((p) => p.id === photoId) ?? ordered[0] : ordered[i % ordered.length];
            const scene = mockupScene(prod.category, prod.sizeName, prod.mockupScene);
            return (
              <button
                key={prod.id}
                onClick={() => onPick(shown.id, prod.id)}
                className="text-left rounded-lg border border-neutral-200 overflow-hidden hover:border-neutral-400 focus-visible:outline focus-visible:outline-2"
                data-testid="shop-product"
              >
                {scene === "none" ? (
                  <div className="aspect-[800/520] bg-neutral-100 flex items-center justify-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={shown.url} alt="" className="max-h-full max-w-full object-contain shadow" loading="lazy" />
                  </div>
                ) : (
                  <RoomMockup photoUrl={shown.url} portrait={shown.portrait} category={prod.category} sizeName={prod.sizeName} scene={scene} lang={lang} hideNote />
                )}
                <span className="block px-3 pt-2 text-sm font-medium">{prod.name}</span>
                <span className="block px-3 pb-3 text-sm text-neutral-600">{prod.price}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

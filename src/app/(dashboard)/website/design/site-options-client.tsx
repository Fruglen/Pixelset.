"use client";

/* eslint-disable @next/next/no-img-element */
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FOOTER_LAYOUTS, MENU_HEIGHTS, MENU_SPACINGS, type SiteOptions } from "@/lib/site-options";

// Website batch 2: site options panels.
// Design tab: header behaviour, menu height and spacing, footer layout,
// favicon and the Pixora badge (W20, W22, W27, W66).
// Settings tab: sharing image, search engines, image protection and custom
// code (W50, W52, W53, W58).

async function saveOptions(patch: Partial<SiteOptions>): Promise<string | null> {
  const res = await fetch("/api/website", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ siteOptions: patch }),
  });
  if (res.ok) return null;
  const data = await res.json().catch(() => ({}));
  return data.error ?? "Save failed";
}

export function ImageUrlField({
  label,
  help,
  value,
  onChange,
  accept = "image/png,image/jpeg,image/webp,image/svg+xml,image/gif",
  previewClass = "w-16 h-16",
}: {
  label: string;
  help?: string;
  value: string;
  onChange: (url: string) => void;
  accept?: string;
  previewClass?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError("");
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/website/media", { method: "POST", body: fd });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(data.error ?? "Upload failed");
    onChange(String(data.media?.url ?? ""));
  }
  return (
    <div>
      <label className="label">{label}</label>
      <div className="flex gap-3 items-start">
        {value ? (
          <img src={value} alt="" className={`${previewClass} object-cover rounded border border-neutral-200 flex-none bg-neutral-50`} />
        ) : (
          <span className={`${previewClass} rounded border border-dashed border-neutral-300 flex-none`} />
        )}
        <div className="flex-1 min-w-0 space-y-2">
          <input className="input" placeholder="https:// or upload" value={value} onChange={(e) => onChange(e.target.value)} />
          <div className="flex gap-2 flex-wrap">
            <button type="button" className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => input.current?.click()}>
              {busy ? "Uploading…" : "Upload"}
            </button>
            {value ? (
              <button type="button" className="btn-secondary min-h-[44px]" onClick={() => onChange("")}>
                Remove
              </button>
            ) : null}
          </div>
          <input ref={input} type="file" accept={accept} className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
          {help ? <p className="text-xs text-neutral-400">{help}</p> : null}
          {error ? <p className="text-xs text-red-600">{error}</p> : null}
        </div>
      </div>
    </div>
  );
}

function Choice({ on, children, onClick }: { on: boolean; children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-h-[44px] px-4 rounded-full text-sm border ${on ? "bg-neutral-900 text-white border-neutral-900" : "border-neutral-300 text-neutral-700 hover:border-neutral-900"}`}
    >
      {children}
    </button>
  );
}

function Toggle({ checked, onChange, title, desc, disabled }: { checked: boolean; onChange: (v: boolean) => void; title: string; desc: string; disabled?: boolean }) {
  return (
    <label className={`flex items-start gap-3 min-h-[44px] py-2 ${disabled ? "opacity-60" : "cursor-pointer"}`}>
      <input type="checkbox" className="mt-1 h-5 w-5 flex-none" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-neutral-500">{desc}</span>
      </span>
    </label>
  );
}

export function HeaderFooterSettings({ initial, canHideBadge }: { initial: SiteOptions; canHideBadge: boolean }) {
  const router = useRouter();
  const [opts, setOpts] = useState(initial);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  async function apply(patch: Partial<SiteOptions>, label = "Saved to your draft") {
    setError("");
    setSaved("");
    const prev = opts;
    setOpts({ ...opts, ...patch });
    const err = await saveOptions(patch);
    if (err) {
      setOpts(prev);
      return setError(err);
    }
    setSaved(label);
    router.refresh();
  }
  return (
    <section id="header-footer" className="mt-10 scroll-mt-24 space-y-6" data-testid="header-footer-settings">
      <div>
        <h2 className="font-medium">Header and footer</h2>
        <p className="text-sm text-neutral-500 mt-1">How the menu behaves and how the bottom of every page looks. Changes go to your draft; publish to put them live.</p>
        {error ? <p className="text-sm text-red-600 mt-2">{error}</p> : null}
        {saved ? <p className="text-sm text-emerald-700 mt-2">{saved}</p> : null}
      </div>

      <div className="card p-4 sm:p-5 space-y-4">
        <Toggle
          checked={opts.headerSticky}
          onChange={(v) => apply({ headerSticky: v })}
          title="Sticky header"
          desc="Keep the logo and menu at the top of the screen while visitors scroll."
        />
        <div>
          <p className="label">Menu height</p>
          <div className="flex flex-wrap gap-2">
            {MENU_HEIGHTS.map((h) => (
              <Choice key={h.id} on={opts.menuHeight === h.id} onClick={() => apply({ menuHeight: h.id })}>{h.name}</Choice>
            ))}
          </div>
        </div>
        <div>
          <p className="label">Space between menu items</p>
          <div className="flex flex-wrap gap-2">
            {MENU_SPACINGS.map((s) => (
              <Choice key={s.id} on={opts.menuSpacing === s.id} onClick={() => apply({ menuSpacing: s.id })}>{s.name}</Choice>
            ))}
          </div>
        </div>
        <p className="text-xs text-neutral-400">The header style (including the left Sidebar) is chosen above under Header. Pages can hide the header or footer one by one in the page editor.</p>
      </div>

      <div className="card p-4 sm:p-5">
        <p className="label">Footer layout</p>
        <div className="grid sm:grid-cols-2 gap-3">
          {FOOTER_LAYOUTS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => apply({ footerLayout: f.id })}
              className={`text-left rounded-lg border p-3 min-h-[44px] ${opts.footerLayout === f.id ? "border-neutral-900 ring-1 ring-neutral-900" : "border-neutral-200 hover:border-neutral-400"}`}
            >
              <FooterThumb id={f.id} />
              <span className="block text-sm font-medium mt-2">{f.name}</span>
              <span className="block text-xs text-neutral-500">{f.desc}</span>
            </button>
          ))}
        </div>
        <div className="mt-4 border-t border-neutral-100 pt-3">
          <Toggle
            checked={opts.hideBadge}
            disabled={!canHideBadge}
            onChange={(v) => apply({ hideBadge: v })}
            title='Remove the "Built with Pixora" badge'
            desc={canHideBadge ? "Your footer shows only your own name and links." : "Available on the Website Plus and Pro plans (Settings > Plan)."}
          />
        </div>
      </div>

      <div className="card p-4 sm:p-5 scroll-mt-24" id="favicon">
        <ImageUrlField
          label="Website favicon"
          help="The small icon in the browser tab. A square PNG or SVG, at least 64 x 64 pixels, works best."
          value={opts.faviconUrl}
          previewClass="w-12 h-12"
          onChange={(url) => apply({ faviconUrl: url }, url ? "Favicon saved to your draft" : "Favicon removed")}
        />
      </div>
    </section>
  );
}

function FooterThumb({ id }: { id: string }) {
  const bar = "bg-neutral-300 rounded-sm h-1.5";
  return (
    <span className="block h-14 rounded bg-neutral-50 border border-neutral-100 p-2" aria-hidden>
      {id === "centered" ? (
        <span className="flex flex-col items-center gap-1.5 pt-1"><span className={`${bar} w-16`} /><span className={`${bar} w-10`} /><span className={`${bar} w-8 bg-neutral-200`} /></span>
      ) : id === "columns" ? (
        <span className="grid grid-cols-3 gap-2 pt-1"><span className={`${bar} w-full bg-neutral-400`} /><span className="space-y-1"><span className={`${bar} block w-8`} /><span className={`${bar} block w-6`} /></span><span className="space-y-1"><span className={`${bar} block w-6 ml-auto`} /><span className={`${bar} block w-8 ml-auto`} /></span></span>
      ) : id === "minimal" ? (
        <span className="flex justify-between items-end h-full"><span className={`${bar} w-14`} /><span className={`${bar} w-10`} /></span>
      ) : (
        <span className="flex justify-between items-start"><span className="bg-neutral-400 rounded-sm h-4 w-16" /><span className="space-y-1"><span className={`${bar} block w-12`} /><span className={`${bar} block w-8 ml-auto`} /></span></span>
      )}
    </span>
  );
}

export function SiteExtrasSettings({ initial, canEditCode, codeNote }: { initial: SiteOptions; canEditCode: boolean; codeNote: string }) {
  const router = useRouter();
  const [opts, setOpts] = useState(initial);
  const [headerCode, setHeaderCode] = useState(initial.headerCode);
  const [footerCode, setFooterCode] = useState(initial.footerCode);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function apply(patch: Partial<SiteOptions>, label: string) {
    setMsg(null);
    const err = await saveOptions(patch);
    if (err) return setMsg({ ok: false, text: err });
    setOpts({ ...opts, ...patch });
    setMsg({ ok: true, text: label });
    router.refresh();
  }
  return (
    <>
      {msg ? <p className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-600"}`} role="status">{msg.text}</p> : null}
      <section className="card p-4 sm:p-6" id="sharing">
        <h2 className="font-medium mb-1">Social sharing image</h2>
        <p className="text-sm text-neutral-500 mb-4">Shown when your site is shared on Facebook, LinkedIn, X, iMessage and other apps. Pages can set their own image in the page editor; blog posts use their cover photo.</p>
        <ImageUrlField
          label="Site wide sharing image (1200 x 630 works best)"
          value={opts.shareImageUrl}
          previewClass="w-28 h-16"
          onChange={(url) => apply({ shareImageUrl: url }, url ? "Sharing image saved to your draft. Publish to put it live." : "Sharing image removed")}
        />
      </section>

      <section className="card p-4 sm:p-6" id="search-engines">
        <h2 className="font-medium mb-1">Search engines and images</h2>
        <Toggle
          checked={opts.hideFromSearch}
          onChange={(v) => apply({ hideFromSearch: v }, v ? "Search engines will be asked not to list your site once you publish." : "Search engines may list your site again once you publish.")}
          title="Hide my site from search engines"
          desc="Adds a noindex tag to every page and a robots.txt that blocks crawlers. Visitors with the link can still open it. Single pages can be hidden in the page editor."
        />
        <Toggle
          checked={opts.rightClickProtect}
          onChange={(v) => apply({ rightClickProtect: v }, v ? "Image protection is on (publish to put it live)." : "Image protection is off (publish to put it live).")}
          title="Right-click protection for images"
          desc="Turns off right-click, long-press save and dragging on your site's photos. It discourages casual copying; screenshots are still possible."
        />
      </section>

      <section className="card p-4 sm:p-6" id="custom-code">
        <h2 className="font-medium mb-1">Custom header and footer code</h2>
        <p className="text-sm text-neutral-500 mb-3">
          For verification tags, chat widgets or other tools. Header code goes in the page head, footer code just before the end of the page. It runs on your public site only, never in your dashboard, and is added exactly as you paste it, so only paste code from services you trust.
        </p>
        {!canEditCode ? <p className="text-sm text-amber-700 mb-3">{codeNote}</p> : null}
        <label className="label" htmlFor="header-code">Header code</label>
        <textarea id="header-code" className="input font-mono text-xs" rows={5} disabled={!canEditCode} placeholder={'<meta name="example-site-verification" content="..." />'} value={headerCode} onChange={(e) => setHeaderCode(e.target.value)} />
        <label className="label mt-3" htmlFor="footer-code">Footer code</label>
        <textarea id="footer-code" className="input font-mono text-xs" rows={5} disabled={!canEditCode} placeholder="<script>…</script>" value={footerCode} onChange={(e) => setFooterCode(e.target.value)} />
        <div className="mt-3">
          <button
            type="button"
            className="btn-primary min-h-[44px]"
            disabled={!canEditCode || (headerCode === opts.headerCode && footerCode === opts.footerCode)}
            onClick={() => apply({ headerCode, footerCode }, "Custom code saved to your draft. Publish to put it live.")}
          >
            Save code
          </button>
        </div>
      </section>
    </>
  );
}

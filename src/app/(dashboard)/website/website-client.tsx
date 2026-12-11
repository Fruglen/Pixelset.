"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

// ---------------------------------------------------------------- create flow

interface TemplateCard {
  id: string;
  name: string;
  tagline: string;
  desc: string;
  family: string;
  palette: { bg: string; text: string; accent: string; muted: string };
}

interface TemplateFamily {
  id: string;
  name: string;
  desc: string;
}

// GLE-196: Live preview iframe wrapper with CSS scaling
function TemplatePreview({ templateId }: { templateId: string }) {
  return (
    <div className="relative w-full h-48 overflow-hidden bg-neutral-100 rounded-lg">
      <iframe
        src={`/preview-template/${templateId}`}
        className="absolute top-0 left-0 w-[1280px] h-[800px] origin-top-left pointer-events-none border-0"
        style={{ transform: "scale(0.16)" }}
        loading="lazy"
        title={`Preview of ${templateId} template`}
      />
    </div>
  );
}

// GLE-206: Template gallery entry with category filters
export function CreateWebsite({
  templates,
  families,
  defaultName
}: {
  templates: TemplateCard[];
  families: TemplateFamily[];
  defaultName: string
}) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(1);
  const [category, setCategory] = useState<string>("all");
  const [templateId, setTemplateId] = useState(templates[1]?.id ?? templates[0]?.id ?? "lumen");
  const [name, setName] = useState(defaultName);
  const [slug, setSlug] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const filteredTemplates = category === "all"
    ? templates
    : templates.filter(t => t.family === category);

  async function create() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/website", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ templateId, logoText: name, slug: slug || name }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not create the website");
      return;
    }
    router.refresh();
  }

  return (
    <div>
      {/* Header */}
      <div className="text-center mb-10">
        <h1 className="text-3xl font-sans font-medium text-neutral-900">Choose a template</h1>
        <p className="text-neutral-500 mt-2 max-w-lg mx-auto">
          Start with a professionally designed template. Customize it with your photos, colors, and content.
        </p>
        <p className="text-sm text-neutral-500 mt-2">
          Only need a page of links for your social bio? <Link href="/website/links" className="underline">Make a link page</Link> instead.
        </p>
      </div>

      {step === 1 ? (
        <>
          {/* Category filter */}
          <div className="flex flex-wrap justify-center gap-2 mb-8">
            <button
              onClick={() => setCategory("all")}
              className={`px-4 py-2 min-h-[44px] text-sm rounded-full transition-colors ${
                category === "all"
                  ? "bg-neutral-900 text-white"
                  : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
              }`}
            >
              All templates
            </button>
            {families.map((f) => (
              <button
                key={f.id}
                onClick={() => setCategory(f.id)}
                className={`px-4 py-2 min-h-[44px] text-sm rounded-full transition-colors ${
                  category === f.id
                    ? "bg-neutral-900 text-white"
                    : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
                }`}
              >
                {f.name}
              </button>
            ))}
          </div>

          {/* Template grid */}
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredTemplates.map((t) => (
              <button
                key={t.id}
                onClick={() => setTemplateId(t.id)}
                className={`text-left transition-all hover:scale-[1.02] ${
                  templateId === t.id ? "ring-2 ring-brand-500 ring-offset-2 rounded-xl" : ""
                }`}
              >
                <TemplatePreview templateId={t.id} />
                <div className="pt-3">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-medium text-neutral-900">{t.name}</span>
                    <div className="flex gap-1">
                      {[t.palette.bg, t.palette.muted, t.palette.accent, t.palette.text].map((c, i) => (
                        <span key={i} className="w-3 h-3 rounded-full border border-neutral-200" style={{ background: c }} />
                      ))}
                    </div>
                  </div>
                  <p className="text-xs text-neutral-500">{t.tagline}</p>
                </div>
              </button>
            ))}
          </div>

          {/* Continue button */}
          <div className="mt-10 text-center">
            <button className="btn-primary px-8 py-3 text-base" onClick={() => setStep(2)}>
              Use {templates.find((t) => t.id === templateId)?.name ?? "this template"}
            </button>
          </div>
        </>
      ) : (
        <div className="max-w-md mx-auto">
          <div className="bg-white border border-neutral-200 rounded-xl p-6">
            <h2 className="text-lg font-medium text-neutral-900 mb-4">Set up your website</h2>
            <div className="space-y-4">
              <div>
                <label className="label">Site name (shown as your logo)</label>
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div>
                <label className="label">Web address</label>
                <div className="flex items-center gap-2">
                  <input
                    className="input"
                    placeholder={name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                  />
                  <span className="text-sm text-neutral-500 whitespace-nowrap">.mypixora.com</span>
                </div>
                <p className="text-xs text-neutral-400 mt-1">You can add a custom domain later in Settings.</p>
              </div>
              {error ? <p className="text-sm text-red-600">{error}</p> : null}
              <div className="flex gap-3 pt-2">
                <button className="btn-secondary flex-1" onClick={() => setStep(1)}>Back</button>
                <button className="btn-primary flex-1" disabled={busy || !name.trim()} onClick={create}>
                  {busy ? "Creating…" : "Create website"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- pages list

interface PageRow {
  id: string;
  type: string;
  title: string;
  slug: string;
  visible: boolean;
  blockCount: number;
  parentId: string;
  options: { hideHeader: boolean; hideFooter: boolean; noindex: boolean; shareImageUrl: string };
}

// Website batch 2 (W18, W21, W50, W52): pages can sit under a parent page
// (a dropdown in the menu), and each page has its own settings for hiding
// the header or footer, hiding from search and a sharing image.
function canParent(p: PageRow): boolean {
  return p.type !== "HOME" && p.type !== "BLOG" && !p.parentId && p.slug !== "";
}

function nestedOrder(pages: PageRow[]): { page: PageRow; depth: number }[] {
  const ids = new Set(pages.map((p) => p.id));
  const out: { page: PageRow; depth: number }[] = [];
  for (const p of pages) {
    if (p.parentId && ids.has(p.parentId)) continue;
    out.push({ page: p, depth: 0 });
    for (const c of pages) if (c.parentId === p.id) out.push({ page: c, depth: 1 });
  }
  return out;
}

function PageSettings({ page, parents, onSave }: { page: PageRow; parents: PageRow[]; onSave: (body: Record<string, unknown>) => Promise<string | null> }) {
  const [o, setO] = useState(page.options);
  const [parentId, setParentId] = useState(page.parentId);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const hasKids = parents.length === 0;
  async function save() {
    setBusy(true);
    setMsg("");
    const err = await onSave({ parentId, options: o });
    setBusy(false);
    setMsg(err ?? "Saved to your draft. Publish to put it live.");
  }
  const toggle = (key: "hideHeader" | "hideFooter" | "noindex", label: string, hint: string) => (
    <label className="flex items-start gap-3 min-h-[44px] py-2 cursor-pointer">
      <input type="checkbox" className="mt-1 w-5 h-5" checked={o[key]} onChange={(e) => setO({ ...o, [key]: e.target.checked })} />
      <span>
        <span className="text-sm block">{label}</span>
        <span className="text-xs text-neutral-500">{hint}</span>
      </span>
    </label>
  );
  return (
    <div className="bg-neutral-50 border-t border-neutral-100 px-4 py-4 space-y-3" data-page-settings={page.id}>
      {page.type !== "HOME" && page.type !== "BLOG" ? (
        <div>
          <label className="label">Sub-page of</label>
          <select className="input min-h-[44px]" value={parentId} onChange={(e) => setParentId(e.target.value)} disabled={hasKids}>
            <option value="">Nothing (a top level page)</option>
            {parents.filter((x) => x.id !== page.id).map((x) => (
              <option key={x.id} value={x.id}>{x.title}</option>
            ))}
          </select>
          <p className="text-xs text-neutral-500 mt-1">{hasKids && !page.parentId ? "This page has its own sub-pages, so it stays a top level page." : "Sub-pages open from a dropdown under their parent in the menu, at /parent/page."}</p>
        </div>
      ) : null}
      <div className="grid sm:grid-cols-2 gap-x-6">
        {toggle("hideHeader", "Hide the header on this page", "Good for landing pages and link pages.")}
        {toggle("hideFooter", "Hide the footer on this page", "The page ends after its last block.")}
        {toggle("noindex", "Hide this page from search engines", "Adds noindex and leaves it out of the sitemap.")}
      </div>
      <div>
        <label className="label">Sharing image for this page</label>
        <input className="input min-h-[44px]" placeholder="https://… or leave empty to use the site image" value={o.shareImageUrl} onChange={(e) => setO({ ...o, shareImageUrl: e.target.value })} />
        <p className="text-xs text-neutral-500 mt-1">Shown when this page is shared on social apps and in messages.</p>
      </div>
      <div className="flex items-center gap-3 flex-wrap">
        <button className="btn-primary min-h-[44px]" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save page settings"}</button>
        {msg ? <p className="text-sm text-neutral-600">{msg}</p> : null}
      </div>
    </div>
  );
}

export function PagesList({ pages, siteSlug, landings }: { pages: PageRow[]; siteSlug: string; landings: { id: string; name: string; desc: string }[] }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [landingOpen, setLandingOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [importCode, setImportCode] = useState("");
  const [importError, setImportError] = useState("");

  async function importSharedPage() {
    setImportError("");
    setBusy(true);
    const res = await fetch("/api/website/share/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: importCode }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setImportError(data.error ?? "That code is not valid");
    if (data.block) return setImportError("That code is a single block. Import it inside the page editor instead.");
    setImportCode("");
    setImportOpen(false);
    setNote(`Imported "${data.page?.title ?? "page"}" as a new draft page.`);
    router.refresh();
  }

  async function addLanding(id: string) {
    setBusy(true);
    const res = await fetch("/api/website/pages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ landing: id }),
    });
    setBusy(false);
    if (res.ok) {
      const data = await res.json();
      router.push(`/website/pages/${data.id}`);
      router.refresh();
    }
  }
  const [newTitle, setNewTitle] = useState("");
  async function patchPage(id: string, body: Record<string, unknown>) {
    await fetch(`/api/website/pages/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    router.refresh();
  }

  async function move(index: number, dir: -1 | 1) {
    const order = pages.map((p) => p.id);
    const j = index + dir;
    if (j < 0 || j >= order.length) return;
    [order[index], order[j]] = [order[j], order[index]];
    await fetch("/api/website/pages", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order }),
    });
    router.refresh();
  }

  async function addPage() {
    if (!newTitle.trim()) return;
    setBusy(true);
    const res = await fetch("/api/website/pages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: newTitle }),
    });
    setBusy(false);
    if (res.ok) {
      const data = await res.json();
      router.push(`/website/pages/${data.id}`);
      router.refresh();
    }
  }

  async function remove(page: PageRow) {
    if (!confirm(`Move the "${page.title}" page to the trash? You can restore it from Trash for 30 days.`)) return;
    const res = await fetch(`/api/website/pages/${page.id}`, { method: "DELETE" });
    if (res.ok) setNote(`"${page.title}" moved to the trash. Restore it from Website > Trash.`);
    router.refresh();
  }

  const [openSettings, setOpenSettings] = useState<string | null>(null);
  async function savePageSettings(id: string, body: Record<string, unknown>): Promise<string | null> {
    const res = await fetch(`/api/website/pages/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return data.error ?? "Could not save the page settings";
    router.refresh();
    return null;
  }
  const rows = nestedOrder(pages);
  const parentChoices = pages.filter(canParent);
  const childCount = (id: string) => pages.filter((p) => p.parentId === id).length;

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
        <p className="text-sm text-neutral-500">
          Your site&apos;s pages. Hidden pages stay reachable by link but leave the navigation.
        </p>
        {adding ? (
          <div className="flex flex-wrap gap-2">
            <input
              className="input w-full sm:w-56 min-h-[44px]"
              placeholder="Page title"
              value={newTitle}
              autoFocus
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addPage()}
            />
            <button className="btn-primary" disabled={busy} onClick={addPage}>Add</button>
            <button className="btn-secondary" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary min-h-[44px]" onClick={() => setImportOpen((o) => !o)}>Import shared page</button>
            <button className="btn-secondary min-h-[44px]" onClick={() => setLandingOpen((o) => !o)}>+ Landing page</button>
            <button className="btn-primary min-h-[44px]" onClick={() => setAdding(true)}>+ Custom page</button>
          </div>
        )}
      </div>
      {note ? <p className="text-sm text-emerald-700 mb-3">{note}</p> : null}
      {importOpen ? (
        <div className="card p-4 mb-4">
          <p className="text-sm font-medium mb-2">Import a page from a share code</p>
          <textarea className="input" rows={3} placeholder="Paste a share code (PXS1.…)" value={importCode} onChange={(e) => setImportCode(e.target.value)} />
          {importError ? <p className="text-sm text-red-600 mt-2">{importError}</p> : null}
          <div className="flex gap-2 mt-3">
            <button className="btn-primary" disabled={busy || !importCode.trim()} onClick={importSharedPage}>Import page</button>
            <button className="btn-secondary" onClick={() => setImportOpen(false)}>Cancel</button>
          </div>
          <p className="text-xs text-neutral-400 mt-2">The page arrives as a new draft page with fresh block ids. Publish when you are ready.</p>
        </div>
      ) : null}
      {landingOpen ? (
        <div className="card p-4 mb-4">
          <p className="text-sm font-medium mb-3">Prebuilt landing pages</p>
          <div className="grid sm:grid-cols-2 md:grid-cols-4 gap-3">
            {landings.map((l) => (
              <button key={l.id} disabled={busy} onClick={() => addLanding(l.id)} data-landing={l.id} className="min-h-[44px] border border-neutral-200 rounded-md p-3 text-left hover:border-neutral-900 transition-colors">
                <p className="text-sm font-medium">{l.name}</p>
                <p className="text-xs text-neutral-500 mt-1">{l.desc}</p>
              </button>
            ))}
          </div>
          <p className="text-xs text-neutral-400 mt-3">Each adds a ready made page to your draft that you can edit block by block. Landing pages start with the site header and footer hidden; change that in the page&apos;s settings. Publish changes to put it live.</p>
        </div>
      ) : null}

      <div className="card divide-y divide-neutral-100">
        {rows.map(({ page, depth }) => {
          const i = pages.findIndex((x) => x.id === page.id);
          const parent = depth ? pages.find((x) => x.id === page.parentId) : null;
          const path = parent ? `${parent.slug}/${page.slug}` : page.slug;
          const flags = [page.options.hideHeader ? "no header" : "", page.options.hideFooter ? "no footer" : "", page.options.noindex ? "hidden from search" : ""].filter(Boolean);
          return (
            <div key={page.id} data-page-row={page.id} data-depth={depth}>
              <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-3 sm:px-4 py-3 ${depth ? "pl-8 sm:pl-12 bg-neutral-50/50" : ""}`}>
                <div className="flex flex-col text-neutral-400">
                  <button aria-label="Move up" onClick={() => move(i, -1)} disabled={i === 0} className="hover:text-neutral-900 disabled:opacity-30 leading-none w-9 h-6">▲</button>
                  <button aria-label="Move down" onClick={() => move(i, 1)} disabled={i === pages.length - 1} className="hover:text-neutral-900 disabled:opacity-30 leading-none w-9 h-6">▼</button>
                </div>
                <div className="flex-1 min-w-[10rem]">
                  <div className="flex items-center gap-2 flex-wrap">
                    {depth ? <span className="text-neutral-300" aria-hidden>↳</span> : null}
                    <span className="font-medium text-sm">{page.title}</span>
                    <span className="text-[10px] uppercase tracking-wider text-neutral-400 border border-neutral-200 rounded px-1.5 py-0.5">
                      {page.type === "CUSTOM" ? "Custom" : page.type.replace("_", " ").toLowerCase()}
                    </span>
                    {childCount(page.id) ? <span className="text-[10px] text-neutral-500">{childCount(page.id)} sub-page{childCount(page.id) === 1 ? "" : "s"}</span> : null}
                  </div>
                  <p className="text-xs text-neutral-400 mt-0.5">
                    /{path || ""} · {page.blockCount} block{page.blockCount === 1 ? "" : "s"}{flags.length ? ` · ${flags.join(", ")}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 w-full sm:w-auto">
                  <label className="flex items-center gap-1.5 text-xs text-neutral-500 cursor-pointer min-h-[44px]">
                    <input
                      type="checkbox"
                      className="w-4 h-4"
                      checked={page.visible}
                      onChange={(e) => patchPage(page.id, { visible: e.target.checked })}
                    />
                    In nav
                  </label>
                  <a
                    href={`/api/website/preview?mode=draft&to=${encodeURIComponent(`/site/${siteSlug}${path ? `/${path}` : ""}`)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-neutral-500 hover:text-neutral-900 underline min-h-[44px] inline-flex items-center"
                  >
                    Preview
                  </a>
                  <button
                    className="text-xs text-neutral-500 hover:text-neutral-900 underline min-h-[44px]"
                    title="Copy a share code for this page"
                    onClick={async () => {
                      const res = await fetch(`/api/website/pages/${page.id}/share`);
                      const data = await res.json().catch(() => ({}));
                      if (data.code) {
                        await navigator.clipboard.writeText(data.code).catch(() => {});
                        setNote(`Share code for "${page.title}" copied. Anyone with Pixora can import it from their Pages list.`);
                      }
                    }}
                  >
                    Share
                  </button>
                  <button
                    className="text-xs text-neutral-500 hover:text-neutral-900 underline min-h-[44px]"
                    aria-expanded={openSettings === page.id}
                    onClick={() => setOpenSettings(openSettings === page.id ? null : page.id)}
                  >
                    Settings
                  </button>
                  <Link href={`/website/pages/${page.id}`} className="btn-secondary !py-1.5 !px-3 text-xs min-h-[44px] inline-flex items-center">
                    Edit blocks
                  </Link>
                  {page.type !== "HOME" ? (
                    <button onClick={() => remove(page)} className="text-neutral-400 hover:text-red-600 text-sm w-11 h-11" title="Move page to trash" aria-label={`Move ${page.title} to trash`}>
                      ✕
                    </button>
                  ) : (
                    <span className="w-11" />
                  )}
                </div>
              </div>
              {openSettings === page.id ? (
                <PageSettings
                  page={page}
                  parents={childCount(page.id) ? [] : parentChoices}
                  onSave={(body) => savePageSettings(page.id, body)}
                />
              ) : null}
            </div>
          );
        })}
      </div>
      <p className="text-xs text-neutral-400 mt-3">
        The Blog page lists your posts automatically (manage them in the Blog tab). The Client Area page
        links visitors to your published client galleries.
      </p>
    </div>
  );
}

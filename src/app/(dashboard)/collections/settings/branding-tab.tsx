"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PxToggle } from "@/components/px-toggle";

// GLE-211: Settings > Branding (Business Name, Business Logo, Favicon, Pixora Branding).
export function BrandingTab({
  initial,
  brandingOn,
}: {
  initial: { businessName: string; logoUrl: string; faviconUrl: string };
  brandingOn: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState(initial.businessName);
  const [logo, setLogo] = useState(initial.logoUrl);
  const [favicon, setFavicon] = useState(initial.faviconUrl);
  const [msg, setMsg] = useState<Record<string, { ok: boolean; text: string }>>({});
  const say = (k: string, ok: boolean, text: string) => setMsg((m) => ({ ...m, [k]: { ok, text } }));

  async function saveName() {
    const res = await fetch("/api/account", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ businessName: name }) });
    const data = await res.json().catch(() => ({}));
    say("name", res.ok, res.ok ? "Saved" : data.error || "Could not save");
    if (res.ok) router.refresh();
  }
  async function upload(kind: "logo" | "favicon", file: File) {
    const fd = new FormData();
    fd.append("file", file);
    if (kind === "favicon") fd.append("kind", "favicon");
    const res = await fetch("/api/account/brand", { method: "POST", body: fd });
    const data = await res.json().catch(() => ({}));
    if (res.ok) (kind === "logo" ? setLogo : setFavicon)(data.url);
    say(kind, res.ok, res.ok ? "Uploaded" : data.error || "Upload failed");
    router.refresh();
  }
  const Msg = ({ k }: { k: string }) =>
    msg[k] ? <span className={`text-sm ${msg[k].ok ? "text-emerald-600" : "text-red-600"}`}>{msg[k].text}</span> : null;

  return (
    <div className="max-w-2xl divide-y divide-neutral-100">
      <div className="py-5 first:pt-0">
        <label className="block text-sm font-medium text-neutral-900 mb-2">Business Name</label>
        <div className="flex items-center gap-3">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn-primary" onClick={saveName}>
            Save
          </button>
        </div>
        <div className="mt-1">
          <Msg k="name" />
        </div>
      </div>

      <div className="py-5">
        <p className="text-sm font-medium text-neutral-900 mb-2">Business Logo</p>
        <div className="flex items-center gap-4">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="Business logo" className="max-h-14 max-w-[180px] object-contain border border-neutral-200 rounded p-1" />
          ) : null}
          <label className="btn-secondary cursor-pointer">
            {logo ? "Change Logo" : "Upload Logo"}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && upload("logo", e.target.files[0])}
            />
          </label>
          <Msg k="logo" />
        </div>
        <p className="text-xs text-neutral-500 mt-2">Upload JPG, PNG, or GIF. Recommended size: 300x300px.</p>
      </div>

      <div className="py-5">
        <p className="text-sm font-medium text-neutral-900 mb-2">Favicon</p>
        <div className="flex items-center gap-4">
          {favicon ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={favicon} alt="Favicon" className="h-8 w-8 object-contain border border-neutral-200 rounded" />
          ) : null}
          <label className="btn-secondary cursor-pointer">
            Upload Favicon
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && upload("favicon", e.target.files[0])}
            />
          </label>
          <Msg k="favicon" />
        </div>
        <p className="text-xs text-neutral-500 mt-2">Shown in the browser tab on your client galleries.</p>
      </div>

      <div className="py-5 flex items-start justify-between gap-6">
        <div>
          <p className="text-sm font-medium text-neutral-900">Pixora Branding</p>
          <p className="text-xs text-neutral-500 mt-1">
            {brandingOn
              ? "Upgrade your Client Gallery plan to remove Pixora branding."
              : "Pixora branding is removed from your galleries on your current plan."}
          </p>
        </div>
        <PxToggle checked={brandingOn} disabled label="Pixora Branding" />
      </div>
    </div>
  );
}

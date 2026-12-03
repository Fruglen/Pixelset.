"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { PxToggle } from "@/components/px-toggle";

type Profile = { businessName: string; businessEmail: string; website: string; phone: string };
type Tab = "profile" | "branding";

export default function MobileSettingsClient({
  initialTab,
  profile,
  logoUrl,
  brandingOn,
}: {
  initialTab: Tab;
  profile: Profile;
  logoUrl: string;
  brandingOn: boolean;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);

  function switchTab(t: Tab) {
    setTab(t);
    const url = new URL(window.location.href);
    if (t === "profile") url.searchParams.delete("tab");
    else url.searchParams.set("tab", t);
    window.history.replaceState(null, "", url.toString());
  }

  return (
    <div>
      <h1 className="text-2xl font-display mb-4">Settings</h1>
      <div className="border-b border-neutral-200 flex gap-6 mb-6">
        {(
          [
            { id: "profile", label: "Profile" },
            { id: "branding", label: "Branding" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => switchTab(t.id)}
            className={`pb-3 text-sm border-b-2 transition-colors ${
              tab === t.id ? "border-brand-500 text-neutral-900 font-medium" : "border-transparent text-neutral-500 hover:text-neutral-700"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "profile" ? <ProfileTab initial={profile} /> : <BrandingTab logoUrl={logoUrl} brandingOn={brandingOn} />}
    </div>
  );
}

function ProfileTab({ initial }: { initial: Profile }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: keyof Profile) => (e: React.ChangeEvent<HTMLInputElement>) => setV((p) => ({ ...p, [k]: e.target.value }));
  const dirty = (Object.keys(v) as (keyof Profile)[]).some((k) => v[k] !== initial[k]);

  async function save() {
    setMsg(null);
    if (v.website.trim() && !/^https?:\/\//i.test(v.website.trim())) return setMsg({ ok: false, text: "Website URL should start with https://" });
    setBusy(true);
    // Business name + website live on the account; email + phone on the business profile.
    const [a, s] = await Promise.all([
      fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessName: v.businessName, marketingWebsite: v.website }),
      }),
      fetch("/api/studio/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessEmail: v.businessEmail, businessPhone: v.phone }),
      }),
    ]);
    setBusy(false);
    const err = !a.ok ? (await a.json().catch(() => ({}))).error : !s.ok ? (await s.json().catch(() => ({}))).error : "";
    setMsg(a.ok && s.ok ? { ok: true, text: "Saved" } : { ok: false, text: err || "Could not save" });
    if (a.ok || s.ok) router.refresh();
  }

  const field = (id: keyof Profile, label: string, type = "text", placeholder = "") => (
    <div className="py-4">
      <label className="block text-sm font-medium text-neutral-900 mb-2" htmlFor={`mga-${id}`}>
        {label}
      </label>
      <input id={`mga-${id}`} className="input" type={type} value={v[id]} onChange={set(id)} placeholder={placeholder} />
    </div>
  );

  return (
    <div className="max-w-2xl">
      <p className="text-xs text-neutral-500 mb-2">Shown to clients in your Mobile Gallery Apps. These details are shared with your other Pixora products.</p>
      <div className="divide-y divide-neutral-100">
        {field("businessName", "Business Name")}
        {field("businessEmail", "Business Email", "email")}
        {field("website", "Website URL", "url", "https://")}
        {field("phone", "Phone Number", "tel")}
      </div>
      <div className="flex items-center justify-end gap-3 border-t border-neutral-200 pt-5">
        {msg && <span className={`text-sm ${msg.ok ? "text-emerald-600" : "text-red-600"}`}>{msg.text}</span>}
        <button className="btn-primary" onClick={save} disabled={busy || !dirty}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}

function BrandingTab({ logoUrl, brandingOn }: { logoUrl: string; brandingOn: boolean }) {
  const router = useRouter();
  const [logo, setLogo] = useState(logoUrl);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function upload(file: File) {
    setMsg(null);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/account/brand", { method: "POST", body: fd });
    const data = await res.json().catch(() => ({}));
    if (res.ok) setLogo(data.url);
    setMsg({ ok: res.ok, text: res.ok ? "Uploaded" : data.error || "Upload failed" });
    router.refresh();
  }

  async function removeLogo() {
    setMsg(null);
    const res = await fetch("/api/account/brand", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ removeLogo: true }) });
    if (res.ok) setLogo("");
    setMsg({ ok: res.ok, text: res.ok ? "Logo removed" : "Could not remove the logo" });
    router.refresh();
  }

  return (
    <div className="max-w-2xl divide-y divide-neutral-100">
      <div className="py-5 first:pt-0">
        <p className="text-sm font-medium text-neutral-900 mb-2">Logo</p>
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
              onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
            />
          </label>
          {logo ? (
            <button type="button" className="text-sm text-neutral-500 underline" onClick={removeLogo}>
              Remove
            </button>
          ) : null}
          {msg && <span className={`text-sm ${msg.ok ? "text-emerald-600" : "text-red-600"}`}>{msg.text}</span>}
        </div>
        <p className="text-xs text-neutral-500 mt-2">This is your account brand logo, shared with your other Pixora products.</p>
      </div>

      <div className="py-5 flex items-start justify-between gap-6">
        <div>
          <p className="text-sm font-medium text-neutral-900">Pixora Branding</p>
          <p className="text-xs text-neutral-500 mt-1">
            {brandingOn ? (
              <>
                On. <Link href="/settings/plan" className="underline">Upgrade your Client Gallery plan</Link> to remove Pixora branding.
              </>
            ) : (
              "Pixora branding is removed from your apps on your current plan."
            )}
          </p>
        </div>
        <PxToggle checked={brandingOn} disabled label="Pixora Branding" />
      </div>
    </div>
  );
}

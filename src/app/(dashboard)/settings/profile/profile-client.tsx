"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { BusinessProfile, ProfileField } from "@/lib/account-prefs";

const SIZE_NOTE = "Upload JPG, PNG, or GIF. Recommended size: 300x300px.";
const SWATCHES = ["#000000", "#FFFFFF", "#1ABC9C", "#2C3E50", "#8A7357", "#C0392B", "#FF3E7A", "#F39C12", "#2980B9", "#7F8C8D"];

type Initial = {
  businessName: string;
  website: string;
  profile: BusinessProfile;
  logoUrl: string;
  brandColor: string;
  brandAccent: string;
};

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 border-b border-neutral-200 pb-2 mb-4">{children}</h2>;
}

export function WorkspaceProfileClient({ initial, businessTypes }: { initial: Initial; businessTypes: string[] }) {
  const router = useRouter();
  const [businessName, setBusinessName] = useState(initial.businessName);
  const [website, setWebsite] = useState(initial.website);
  const [p, setP] = useState<BusinessProfile>(initial.profile);
  const [logoUrl, setLogoUrl] = useState(initial.logoUrl);
  const [brandColor, setBrandColor] = useState(initial.brandColor);
  const [brandAccent, setBrandAccent] = useState(initial.brandAccent);
  const [saving, setSaving] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const set = (k: ProfileField) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setP({ ...p, [k]: e.target.value });

  async function saveProfile(next: BusinessProfile) {
    const res = await fetch("/api/account/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ businessName, website, profile: next }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Could not save");
  }

  async function save() {
    setSaving(true);
    setMsg(null);
    try {
      await saveProfile(p);
      const res = await fetch("/api/account/brand", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brandColor, brandAccent }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not save brand colours");
      setMsg({ ok: true, text: "Workspace profile saved" });
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  async function upload(file: File, kind: "brand" | "workspaceLogo") {
    setMsg(null);
    const fd = new FormData();
    fd.append("file", file);
    if (kind === "workspaceLogo") fd.append("kind", "workspaceLogo");
    const res = await fetch("/api/account/brand", { method: "POST", body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg({ ok: false, text: data.error || "Upload failed" });
    if (kind === "brand") {
      setLogoUrl(data.url);
    } else {
      const next = { ...p, workspaceLogoUrl: data.url };
      setP(next);
      try {
        await saveProfile(next);
      } catch (e) {
        return setMsg({ ok: false, text: (e as Error).message });
      }
    }
    setMsg({ ok: true, text: "Logo uploaded" });
    router.refresh();
  }

  async function removeBusinessLogo() {
    await fetch("/api/account/brand", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ removeLogo: true }) });
    setLogoUrl("");
    router.refresh();
  }

  async function removeWorkspaceLogo() {
    const next = { ...p, workspaceLogoUrl: "" };
    setP(next);
    await saveProfile(next).catch(() => undefined);
    router.refresh();
  }

  const text = (label: string, k: ProfileField, type = "text", placeholder = "") => (
    <div>
      <label className="label">{label}</label>
      <input className="input" type={type} value={p[k]} onChange={set(k)} placeholder={placeholder} />
    </div>
  );

  const colorField = (label: string, value: string, onChange: (v: string) => void, fallback: string) => (
    <div>
      <label className="label">{label}</label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={label}
          value={/^#[0-9a-f]{6}$/i.test(value) ? value : fallback}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="h-9 w-10 rounded border border-neutral-300 p-0.5 bg-white"
        />
        <input className="input" value={value} onChange={(e) => onChange(e.target.value)} placeholder={fallback} />
      </div>
      <div className="flex flex-wrap gap-1.5 mt-2">
        {SWATCHES.map((c) => (
          <button
            key={c}
            type="button"
            title={c}
            aria-label={`${label} ${c}`}
            onClick={() => onChange(c)}
            className={`h-6 w-6 rounded-full border ${value.toUpperCase() === c ? "ring-2 ring-brand-500 ring-offset-1" : "border-neutral-300"}`}
            style={{ background: c }}
          />
        ))}
      </div>
    </div>
  );

  return (
    <div className="max-w-2xl space-y-8">
      <h2 className="font-display text-xl">Workspace Profile</h2>

      <section>
        <SectionTitle>Business Details</SectionTitle>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="label">Business Name</label>
            <input className="input" value={businessName} onChange={(e) => setBusinessName(e.target.value)} />
          </div>
          <div className="sm:col-span-2">{text("Business Email", "businessEmail", "email")}</div>
          <div className="sm:col-span-2">{text("Country", "country")}</div>
          <div className="sm:col-span-2">{text("Address Line 1", "address1")}</div>
          <div className="sm:col-span-2">{text("Address Line 2", "address2")}</div>
          {text("City", "city")}
          {text("State", "state")}
          {text("Zip Code", "zip")}
          {text("Phone Number", "phone", "tel")}
          <div className="sm:col-span-2">{text("Business Hours", "businessHours", "text", "e.g. Mon to Fri, 9am to 5pm")}</div>
          <div className="sm:col-span-2">
            <label className="label">About your business</label>
            <textarea className="input min-h-[100px]" value={p.about} onChange={set("about")} />
          </div>
        </div>
      </section>

      <section>
        <SectionTitle>Website &amp; Social Profiles</SectionTitle>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="label">Website</label>
            <input className="input" type="url" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://" />
          </div>
          {text("Instagram", "instagram", "url", "https://instagram.com/")}
          {text("Facebook", "facebook", "url", "https://facebook.com/")}
          {text("Twitter", "twitter", "url", "https://x.com/")}
          {text("LinkedIn", "linkedin", "url", "https://linkedin.com/")}
          {text("YouTube", "youtube", "url", "https://youtube.com/")}
          {text("Pinterest", "pinterest", "url", "https://pinterest.com/")}
        </div>
      </section>

      <section>
        <SectionTitle>Business Identity</SectionTitle>
        <label className="label">Business Logo</label>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f) upload(f, "brand");
          }}
          className={`rounded-lg border-2 border-dashed p-6 text-center ${dragOver ? "border-brand-500 bg-brand-50" : "border-neutral-300"}`}
        >
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt="Business logo" className="mx-auto max-h-24 max-w-[220px] object-contain mb-3" />
          ) : null}
          <p className="text-sm text-neutral-600">Drag &amp; Drop your image here</p>
          <div className="mt-3 flex items-center justify-center gap-3">
            <label className="btn-secondary cursor-pointer">
              {logoUrl ? "Change Logo" : "Upload Logo"}
              <input type="file" accept="image/png,image/jpeg,image/gif" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0], "brand")} />
            </label>
            {logoUrl ? (
              <button type="button" className="text-xs underline text-neutral-500" onClick={removeBusinessLogo}>
                Remove
              </button>
            ) : null}
          </div>
        </div>
        <p className="text-xs text-neutral-500 mt-2">{SIZE_NOTE}</p>
        <div className="mt-4 max-w-xs">
          <label className="label">Business Type</label>
          <select className="input" value={p.businessType} onChange={set("businessType")}>
            {businessTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      </section>

      <section>
        <SectionTitle>Business Branding</SectionTitle>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          {colorField("Brand Color", brandColor, setBrandColor, "#000000")}
          {colorField("Accent Color", brandAccent, setBrandAccent, "#FF3E7A")}
        </div>
      </section>

      <section>
        <SectionTitle>Your Logo</SectionTitle>
        <div className="flex items-center gap-4">
          {p.workspaceLogoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.workspaceLogoUrl} alt="Your logo" className="max-h-16 max-w-[180px] object-contain border border-neutral-200 rounded p-1" />
          ) : (
            <div className="h-16 w-32 rounded border border-dashed border-neutral-300 grid place-items-center text-xs text-neutral-400">No logo</div>
          )}
          <label className="btn-secondary cursor-pointer">
            Upload Logo
            <input type="file" accept="image/png,image/jpeg,image/gif" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0], "workspaceLogo")} />
          </label>
          {p.workspaceLogoUrl ? (
            <button type="button" className="text-xs underline text-neutral-500" onClick={removeWorkspaceLogo}>
              Remove
            </button>
          ) : null}
        </div>
        <p className="text-xs text-neutral-500 mt-2">{SIZE_NOTE}</p>
      </section>

      <div className="flex items-center gap-3 pb-6">
        <button className="btn-primary" onClick={save} disabled={saving}>
          {saving ? "Saving..." : "Save Changes"}
        </button>
        {msg ? <span className={`text-sm ${msg.ok ? "text-brand-600" : "text-red-600"}`}>{msg.text}</span> : null}
      </div>
    </div>
  );
}

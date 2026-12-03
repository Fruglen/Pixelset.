"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

// GLE-211 / Run 3 wave C: Settings > Integrations. Google Analytics and
// Facebook Pixel are live (tags on every public gallery + gallery homepage);
// Zapier connects through the existing API token; Mailchimp needs external
// OAuth and is not built, so it says so.
type IdField = "galleryGaId" | "galleryFbPixelId";

function IdIntegrationCard({
  name,
  body,
  field,
  value,
  placeholder,
}: {
  name: string;
  body: string;
  field: IdField;
  value: string;
  placeholder: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(next: string) {
    const res = await fetch("/api/account", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [field]: next.trim() }) });
    const data = await res.json().catch(() => ({}));
    setMsg({ ok: res.ok, text: res.ok ? (next.trim() ? `${name} connected` : "Disconnected") : data.error || "Could not save" });
    if (res.ok) {
      setOpen(false);
      if (!next.trim()) setDraft("");
      router.refresh();
    }
  }

  return (
    <div className="border border-neutral-200 rounded-lg p-5 bg-white flex flex-col">
      <p className="font-medium text-neutral-900">{name}</p>
      <p className="text-sm text-neutral-500 mt-1 flex-1">{body}</p>
      <div className="mt-4">
        {open ? (
          <div className="flex items-center gap-2 flex-wrap">
            <input className="input !w-48" placeholder={placeholder} value={draft} onChange={(e) => setDraft(e.target.value)} />
            <button className="btn-primary" onClick={() => save(draft)}>
              Save
            </button>
            <button className="btn-secondary" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        ) : value ? (
          <div className="flex items-center gap-3">
            <span className="text-xs px-2 py-1 rounded-full bg-emerald-50 text-emerald-700">Connected · {value}</span>
            <button className="text-sm underline" onClick={() => setOpen(true)}>
              Edit
            </button>
            <button className="text-sm text-red-600 underline" onClick={() => save("")}>
              Disconnect
            </button>
          </div>
        ) : (
          <button className="btn-primary" onClick={() => setOpen(true)}>
            Connect
          </button>
        )}
        {msg && <p className={`text-sm mt-2 ${msg.ok ? "text-emerald-600" : "text-red-600"}`}>{msg.text}</p>}
      </div>
    </div>
  );
}

export function IntegrationsTab({ gaId, fbPixelId }: { gaId: string; fbPixelId: string }) {
  const Card = ({ name, body, children }: { name: string; body: string; children: React.ReactNode }) => (
    <div className="border border-neutral-200 rounded-lg p-5 bg-white flex flex-col">
      <p className="font-medium text-neutral-900">{name}</p>
      <p className="text-sm text-neutral-500 mt-1 flex-1">{body}</p>
      <div className="mt-4">{children}</div>
    </div>
  );

  return (
    <div className="max-w-4xl">
      <div className="grid sm:grid-cols-2 gap-4">
        <IdIntegrationCard
          name="Google Analytics"
          body="Track visits to your galleries and gallery homepage with your GA4 measurement ID."
          field="galleryGaId"
          value={gaId}
          placeholder="G-XXXXXXXXXX"
        />
        <IdIntegrationCard
          name="Facebook Pixel"
          body="Measure gallery visits for your Facebook and Instagram ads with your Pixel ID."
          field="galleryFbPixelId"
          value={fbPixelId}
          placeholder="123456789012345"
        />
        <Card name="Zapier" body="Automate uploads into your collections with your Pixora API token.">
          <Link href="/collections/tools" className="btn-primary inline-block">
            Connect
          </Link>
        </Card>
        <Card name="Mailchimp" body="Sync gallery registrations to your Mailchimp audience.">
          <button className="btn-secondary opacity-60 cursor-not-allowed" disabled>
            Connect
          </button>
          <span className="ml-2 text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-neutral-100 text-neutral-500">Coming Soon</span>
        </Card>
      </div>
    </div>
  );
}

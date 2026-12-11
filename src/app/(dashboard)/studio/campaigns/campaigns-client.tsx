"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type Send = { id: string; email: string; status: string; detail: string; createdAt: string; openedAt?: string | null; unsubscribedAt?: string | null };
type Campaign = {
  id: string;
  name: string;
  kind: string;
  subject: string;
  body: string;
  audience: string;
  status: string;
  scheduledFor: string | null;
  sentAt: string | null;
  sends: Send[];
  coverImageUrl: string;
  buttonLabel: string;
  buttonUrl: string;
};

const KINDS = [
  { id: "PRINT_SALE", label: "Print sale", subject: "Print sale this week at {business}", body: "Hi {name},\n\nFor the next seven days every print and wall art order from your gallery is 20% off. Open your gallery, pick your favourites and choose Buy.\n\nWarmly,\n{business}" },
  { id: "MINI_SESSION", label: "Mini session announcement", subject: "Mini sessions are open", body: "Hi {name},\n\nI am running a day of 20 minute mini sessions and would love to see you. Spots are limited, reply to this email or book from my website to hold yours.\n\n{business}" },
  { id: "REVIEW_REQUEST", label: "Review request", subject: "Would you share a few words?", body: "Hi {name},\n\nIt was a joy to photograph you. If you have a minute, a short review helps other families find me. Thank you so much.\n\n{business}" },
  { id: "MILESTONE", label: "Anniversary or milestone", subject: "One year since your photos", body: "Hi {name},\n\nIt has been a year since we made your photos together, and I still smile when I see them. Your gallery is still online if you would like to look back, order a print or book a new session to mark the year.\n\nWith thanks,\n{business}" },
  { id: "STUDIO_NEWS", label: "Studio news", subject: "News from {business}", body: "Hi {name},\n\nA quick update from the studio: here is what is new, what I have been working on, and the dates I have open over the coming months.\n\nReply to this email if you would like to plan something together.\n\n{business}" },
  { id: "CUSTOM", label: "Custom", subject: "", body: "" },
];

const STATUS_STYLE: Record<string, string> = {
  DELIVERED: "bg-emerald-50 text-emerald-700",
  LOGGED: "bg-amber-50 text-amber-700",
  FAILED: "bg-red-50 text-red-700",
};

export default function CampaignsClient({
  campaigns,
  allowance,
  sources,
  connected,
  hasAddress,
}: {
  campaigns: Campaign[];
  allowance: { limit: number; used: number; remaining: number };
  sources: {
    optIns: number;
    contacts: number;
    subscribers: number;
    bySource: { id: string; label: string; count: number }[];
    collections: { id: string; name: string; registrations: number }[];
  };
  hasAddress: boolean;
  connected: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<Campaign | null>(null);
  const [openLog, setOpenLog] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ count: number; sample: string[] } | null>(null);
  const [urlSource, setUrlSource] = useState("");
  const [testTo, setTestTo] = useState("");
  const [testMsg, setTestMsg] = useState("");

  const tokens = (a: string) => a.split("+").filter(Boolean);
  function toggleToken(t: string) {
    if (!editing) return;
    const cur = tokens(editing.audience);
    const next = cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t];
    setEditing({ ...editing, audience: next.join("+") });
  }
  function addUrlSource() {
    if (!editing) return;
    const v = urlSource.trim().toLowerCase();
    const m = v.match(/\/g\/([a-z0-9-]+)/);
    const slug = m ? m[1] : /^[a-z0-9-]+$/.test(v) ? v : "";
    if (!slug) return setErr("Paste a gallery link, for example https://your-site/g/smith-wedding");
    setErr("");
    if (!tokens(editing.audience).includes(`URL:${slug}`)) setEditing({ ...editing, audience: [...tokens(editing.audience), `URL:${slug}`].join("+") });
    setUrlSource("");
  }
  async function sendTest() {
    setTestMsg("");
    setBusy(true);
    const id = await save();
    if (!id) return setBusy(false);
    const res = await fetch(`/api/campaigns/${id}/test`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to: testTo }) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    setTestMsg(res.ok ? d.message : d.error || "The test could not be sent");
  }

  function blank(): Campaign {
    const k = KINDS[0];
    return { id: "", name: "", kind: k.id, subject: k.subject, body: k.body, audience: "OPT_INS", status: "DRAFT", scheduledFor: null, sentAt: null, sends: [], coverImageUrl: "", buttonLabel: "", buttonUrl: "" };
  }

  // GLE-210: Client Gallery > Marketing links here with ?new=1 (Create Campaign)
  // or ?edit=<id> (open an existing campaign).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const editId = q.get("edit");
    if (editId) {
      const c = campaigns.find((x) => x.id === editId);
      if (c) setEditing(c);
    } else if (q.get("new") === "1") setEditing(blank());
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!editing) return;
    let alive = true;
    if (!editing.audience) {
      setPreview({ count: 0, sample: [] });
      return;
    }
    fetch(`/api/campaigns/audience?source=${encodeURIComponent(editing.audience)}`)
      .then((r) => r.json())
      .then((d) => alive && setPreview(typeof d.count === "number" ? { count: d.count, sample: d.sample ?? [] } : null))
      .catch(() => alive && setPreview(null));
    return () => {
      alive = false;
    };
  }, [editing?.audience]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save(): Promise<string | null> {
    if (!editing) return null;
    setErr("");
    const payload = { name: editing.name, kind: editing.kind, subject: editing.subject, body: editing.body, audience: editing.audience, scheduledFor: editing.scheduledFor, coverImageUrl: editing.coverImageUrl, buttonLabel: editing.buttonLabel, buttonUrl: editing.buttonUrl };
    const res = await fetch(editing.id ? `/api/campaigns/${editing.id}` : "/api/campaigns", {
      method: editing.id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErr(d.error || "Could not save the campaign");
      return null;
    }
    setEditing({ ...editing, id: d.campaign.id });
    return d.campaign.id as string;
  }

  async function saveDraft() {
    setBusy(true);
    const id = await save();
    setBusy(false);
    if (id) {
      setMsg(editing?.scheduledFor ? "Campaign scheduled." : "Draft saved.");
      setEditing(null);
      router.refresh();
    }
  }

  async function send() {
    if (!editing) return;
    if (!confirm(`Send "${editing.subject || editing.name}" to ${preview?.count ?? 0} recipients now?`)) return;
    setBusy(true);
    const id = await save();
    if (!id) {
      setBusy(false);
      return;
    }
    const res = await fetch(`/api/campaigns/${id}/send`, { method: "POST" });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setErr(d.error || "The campaign could not be sent");
      router.refresh();
      return;
    }
    setMsg(
      d.mode === "resend"
        ? `Sent to ${d.total}: ${d.delivered} delivered through Resend${d.failed ? `, ${d.failed} failed` : ""}.`
        : `Recorded for ${d.total} recipients. No email service is connected, so these were logged only and nobody received an email.`
    );
    setEditing(null);
    router.refresh();
  }

  async function remove(c: Campaign) {
    if (!confirm(`Delete ${c.name}${c.status === "SENT" ? " and its send log" : ""}?`)) return;
    const res = await fetch(`/api/campaigns/${c.id}`, { method: "DELETE" });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setErr(d.error || "Could not delete");
      return;
    }
    router.refresh();
  }

  function tokenName(t: string) {
    if (t === "OPT_INS") return "Gallery marketing opt ins";
    if (t === "SUBSCRIBERS") return "Everyone on your marketing list";
    if (t === "CONTACTS") return "Studio contacts";
    if (t === "ALL_COLLECTIONS") return "Registrations on all collections";
    if (t.startsWith("SOURCE:")) return sources.bySource.find((x) => x.id === t.slice(7))?.label ?? t.slice(7);
    if (t.startsWith("URL:")) return `Gallery /g/${t.slice(4)}`;
    const c = sources.collections.find((x) => x.id === t.replace(/^COLLECTION:/, ""));
    return c ? `Registrations on ${c.name}` : "Registrations on a deleted collection";
  }
  function sourceName(a: string) {
    return tokens(a).map(tokenName).join(" + ") || "No recipients chosen";
  }

  const pct = allowance.limit > 0 ? Math.min(100, Math.round((allowance.used / allowance.limit) * 100)) : 100;

  return (
    <div className="space-y-6">
      <div className="card p-5 flex flex-wrap items-center gap-5" data-testid="campaign-allowance">
        <div className="flex-1 min-w-[14rem]">
          <p className="label">Campaign sends this month</p>
          <p className="text-sm">
            <span className="font-semibold">{allowance.used.toLocaleString("en-US")}</span> of{" "}
            {allowance.limit.toLocaleString("en-US")} used, {allowance.remaining.toLocaleString("en-US")} left
          </p>
          <div className="h-2 rounded-full bg-neutral-100 mt-2 overflow-hidden">
            <div className="h-full bg-brand-500" style={{ width: `${pct}%` }} />
          </div>
          {allowance.remaining === 0 ? (
            <p className="text-xs text-red-600 mt-2" data-testid="campaign-cap">You have used all {allowance.limit.toLocaleString("en-US")} campaign emails for this month. Sending is paused until the 1st, or add 5,000 more a month in <a className="underline" href="/settings/plan">Settings &gt; Plan</a>.</p>
          ) : (
            <p className="text-xs text-neutral-500 mt-2">The count starts again on the 1st of each month.</p>
          )}
        </div>
        <div className="text-xs text-neutral-500 max-w-xs">
          Email: {connected ? "Connected (Resend), campaigns are delivered." : "Not connected. Sends are recorded in the log as logged only, no email leaves the app."}
        </div>
        <button className="btn-primary" onClick={() => { setMsg(""); setErr(""); setEditing(blank()); }} data-testid="new-campaign">
          New campaign
        </button>
      </div>

      {msg ? <p className="text-sm text-emerald-700">{msg}</p> : null}
      {err && !editing ? <p className="text-sm text-red-600">{err}</p> : null}

      {editing ? (
        <div className="card p-5 space-y-4" data-testid="campaign-builder">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Campaign name</label>
              <input className="input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="Spring print sale" />
            </div>
            <div>
              <label className="label">Type</label>
              <select
                className="input"
                value={editing.kind}
                onChange={(e) => {
                  const k = KINDS.find((x) => x.id === e.target.value)!;
                  const untouched = !editing.subject && !editing.body;
                  const isTemplate = KINDS.some((x) => x.subject === editing.subject && x.body === editing.body);
                  setEditing({ ...editing, kind: k.id, ...(untouched || isTemplate ? { subject: k.subject, body: k.body } : {}) });
                }}
              >
                {KINDS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="label">Recipients (pick one or more)</label>
            <div className="rounded-lg border border-neutral-200 divide-y divide-neutral-100 max-h-72 overflow-y-auto" data-testid="campaign-source">
              {[
                { t: "SUBSCRIBERS", label: `Everyone on your marketing list (${sources.subscribers})` },
                { t: "OPT_INS", label: `Gallery marketing opt ins (${sources.optIns})` },
                { t: "CONTACTS", label: `Studio contacts (${sources.contacts})` },
                { t: "ALL_COLLECTIONS", label: "Registrations on all collections" },
                ...sources.bySource.map((x) => ({ t: `SOURCE:${x.id}`, label: `Joined by: ${x.label} (${x.count})` })),
                ...sources.collections.map((c) => ({ t: `COLLECTION:${c.id}`, label: `Registrations on ${c.name} (${c.registrations})` })),
                ...tokens(editing.audience)
                  .filter((t) => t.startsWith("URL:"))
                  .map((t) => ({ t, label: tokenName(t) })),
              ].map((o) => (
                <label key={o.t} className="flex items-center gap-3 px-3 py-2.5 text-sm cursor-pointer">
                  <input type="checkbox" className="h-5 w-5 accent-brand-600" checked={tokens(editing.audience).includes(o.t)} onChange={() => toggleToken(o.t)} />
                  <span>{o.label}</span>
                </label>
              ))}
            </div>
            <div className="flex gap-2 mt-2">
              <input className="input" placeholder="Or paste a gallery link to add its registered visitors" value={urlSource} onChange={(e) => setUrlSource(e.target.value)} />
              <button type="button" className="btn-secondary shrink-0" onClick={addUrlSource}>
                Add
              </button>
            </div>
            <p className="text-xs text-neutral-500 mt-1">
              {preview
                ? `${preview.count} unique valid address${preview.count === 1 ? "" : "es"}${preview.sample.length ? `, for example ${preview.sample.slice(0, 3).join(", ")}` : ""}. People who unsubscribed are always left out.`
                : "Counting recipients..."}
              {preview && preview.count > allowance.remaining ? (
                <span className="text-red-600"> This is more than the {allowance.remaining} sends left this month, so sending will be refused.</span>
              ) : null}
            </p>
          </div>
          <div>
            <label className="label">Subject</label>
            <input className="input" value={editing.subject} onChange={(e) => setEditing({ ...editing, subject: e.target.value })} />
          </div>
          <div>
            <label className="label">Message</label>
            <textarea className="input min-h-[12rem]" value={editing.body} onChange={(e) => setEditing({ ...editing, body: e.target.value })} />
            <p className="text-xs text-neutral-500 mt-1">
              {"{name}"} becomes the recipient&apos;s first name when known, {"{business}"} your business name. A line telling the
              client who sent it and how to opt out is added at the bottom.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="label">Cover image link (optional)</label>
              <input className="input" placeholder="https://..." value={editing.coverImageUrl} onChange={(e) => setEditing({ ...editing, coverImageUrl: e.target.value })} data-testid="campaign-cover" />
              <p className="text-xs text-neutral-500 mt-1">Shown at the top of the email. Use the web address of a photo, for example from your website.</p>
            </div>
            <div>
              <label className="label">Button text (optional)</label>
              <input className="input" placeholder="View your gallery" value={editing.buttonLabel} onChange={(e) => setEditing({ ...editing, buttonLabel: e.target.value })} />
            </div>
            <div>
              <label className="label">Button link</label>
              <input className="input" placeholder="https://..." value={editing.buttonUrl} onChange={(e) => setEditing({ ...editing, buttonUrl: e.target.value })} />
            </div>
          </div>
          <div className="rounded-lg bg-neutral-50 p-4">
            <label className="label">Send yourself a test</label>
            <div className="flex flex-wrap gap-2">
              <input className="input !w-auto flex-1 min-w-[12rem]" placeholder="Your email (empty = your account email)" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
              <button type="button" className="btn-secondary" onClick={sendTest} disabled={busy || !editing.name.trim() || !editing.subject.trim() || !editing.body.trim()} data-testid="campaign-test">
                Send test
              </button>
            </div>
            {testMsg ? <p className="text-xs text-neutral-600 mt-2" data-testid="campaign-test-msg">{testMsg}</p> : null}
          </div>
          {!hasAddress ? (
            <p className="text-sm text-amber-700 bg-amber-50 rounded p-3" data-testid="campaign-address-needed">
              Add your business address before sending. Marketing email must show a postal address.{" "}
              <a className="underline" href="/collections/marketing/settings">
                Open Marketing settings
              </a>
            </p>
          ) : null}
          <div>
            <label className="label">Send timing</label>
            <div className="flex flex-wrap items-center gap-3">
              <select
                className="input !w-auto"
                value={editing.scheduledFor ? "schedule" : "now"}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    scheduledFor: e.target.value === "schedule" ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() : null,
                  })
                }
              >
                <option value="now">Send now</option>
                <option value="schedule">Schedule</option>
              </select>
              {editing.scheduledFor ? (
                <input
                  className="input !w-auto"
                  type="datetime-local"
                  value={editing.scheduledFor.slice(0, 16)}
                  onChange={(e) => setEditing({ ...editing, scheduledFor: e.target.value ? new Date(e.target.value).toISOString() : editing.scheduledFor })}
                />
              ) : null}
            </div>
            {editing.scheduledFor ? (
              <p className="text-xs text-neutral-500 mt-1">The campaign is sent by itself at this time (your local time). Until then it sits under the Scheduled tab in Marketing.</p>
            ) : null}
          </div>
          {err ? <p className="text-sm text-red-600" data-testid="campaign-error">{err}</p> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <button className="btn-secondary" onClick={() => { setEditing(null); setErr(""); }} disabled={busy}>
              Cancel
            </button>
            <button className="btn-secondary" onClick={saveDraft} disabled={busy || !editing.name.trim()}>
              {editing.scheduledFor ? "Save scheduled" : "Save draft"}
            </button>
            <button className="btn-primary" onClick={send} disabled={busy || !hasAddress || !!editing.scheduledFor || !editing.name.trim() || !editing.subject.trim() || !editing.body.trim() || !preview?.count}>
              {busy ? "Working..." : "Send campaign"}
            </button>
          </div>
        </div>
      ) : null}

      <div className="card divide-y divide-neutral-100">
        {campaigns.length === 0 ? (
          <p className="p-6 text-sm text-neutral-500">No campaigns yet. Start one with New campaign.</p>
        ) : (
          campaigns.map((c) => {
            const counts = { DELIVERED: 0, LOGGED: 0, FAILED: 0 } as Record<string, number>;
            c.sends.forEach((s) => (counts[s.status] = (counts[s.status] ?? 0) + 1));
            return (
              <div key={c.id} className="p-4" data-testid="campaign-row">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex-1 min-w-[12rem]">
                    <p className="font-medium">{c.name}</p>
                    <p className="text-xs text-neutral-500">
                      {KINDS.find((k) => k.id === c.kind)?.label ?? c.kind} · {sourceName(c.audience)}
                      {c.sentAt ? ` · sent ${new Date(c.sentAt).toLocaleString()}` : ""}
                      {c.status === "SCHEDULED" && c.scheduledFor ? ` · scheduled for ${new Date(c.scheduledFor).toLocaleString()}` : ""}
                    </p>
                  </div>
                  <span className={`text-xs px-2 py-0.5 rounded-full ${c.status === "SENT" ? "bg-brand-50 text-brand-800" : "bg-neutral-100 text-neutral-600"}`}>
                    {c.status === "SENT" ? "Sent" : c.status === "SCHEDULED" ? "Scheduled" : "Draft"}
                  </span>
                  {c.status === "SENT" ? (
                    <button className="text-sm underline text-neutral-600" onClick={() => setOpenLog(openLog === c.id ? null : c.id)}>
                      Send log ({c.sends.length})
                    </button>
                  ) : (
                    <button className="text-sm underline text-neutral-600" onClick={() => { setMsg(""); setErr(""); setEditing(c); }}>
                      Edit
                    </button>
                  )}
                  <button
                    className="text-sm underline text-neutral-600"
                    onClick={() => { setMsg(""); setErr(""); setEditing({ ...c, id: "", name: `${c.name} (copy)`, status: "DRAFT", scheduledFor: null, sentAt: null, sends: [] }); }}
                  >
                    Duplicate
                  </button>
                  <button className="text-sm underline text-red-600" onClick={() => remove(c)}>
                    Delete
                  </button>
                </div>
                {c.status === "SENT" ? (
                  <p className="text-xs text-neutral-500 mt-1" data-testid="campaign-stats">
                    {(() => {
                      const sent = c.sends.length - counts.FAILED;
                      const opened = c.sends.filter((x) => x.openedAt).length;
                      const unsub = c.sends.filter((x) => x.unsubscribedAt).length;
                      const rate = sent > 0 ? Math.round((opened / sent) * 1000) / 10 : 0;
                      return `Open rate ${rate}% (${opened} of ${sent} opened) · ${counts.DELIVERED} delivered, ${counts.LOGGED} logged only, ${counts.FAILED} rejected, ${unsub} unsubscribed`;
                    })()}
                  </p>
                ) : null}
                {openLog === c.id ? (
                  <div className="overflow-x-auto"><table className="w-full text-sm mt-3" data-testid="campaign-send-log">
                    <thead>
                      <tr className="text-left text-xs text-neutral-500">
                        <th className="py-1 font-medium">Recipient</th>
                        <th className="py-1 font-medium">Status</th>
                        <th className="py-1 font-medium">Detail</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.sends.map((s) => (
                        <tr key={s.id} className="border-t border-neutral-100">
                          <td className="py-1.5 pr-3">{s.email}</td>
                          <td className="py-1.5 pr-3">
                            <span className={`text-xs px-2 py-0.5 rounded-full ${s.unsubscribedAt ? "bg-neutral-200 text-neutral-700" : s.openedAt ? "bg-sky-50 text-sky-700" : STATUS_STYLE[s.status] ?? ""}`}>{s.unsubscribedAt ? "Unsubscribed" : s.openedAt ? "Opened" : s.status === "LOGGED" ? "Logged only" : s.status === "DELIVERED" ? "Sent" : "Rejected"}</span>
                          </td>
                          <td className="py-1.5 text-xs text-neutral-500">{s.detail}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

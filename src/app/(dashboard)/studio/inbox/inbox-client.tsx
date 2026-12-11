"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ATTACHMENT_ACCEPT,
  attachmentAllowed,
  checkAttachmentTotal,
  formatBytes,
  MAX_MESSAGE_ATTACHMENT_BYTES,
  parseMessageBody,
} from "@/lib/inbox-attachments";
import { categoryLabel, insertAt } from "@/lib/email-templates";

interface Msg {
  id: string;
  source: "studio" | "website" | "gallery";
  kind: string;
  direction: "IN" | "OUT" | "EVENT";
  name: string;
  email: string;
  subject: string;
  body: string;
  meta: string;
  read: boolean;
  createdAt: string;
  href: string;
}

const KIND_LABEL: Record<string, string> = {
  BOOKING: "Booking",
  WAITLIST: "Waitlist",
  CONTRACT: "Contract",
  PAYMENT: "Payment",
  QUOTE: "Quote",
  EMAIL: "Sent email",
  INBOUND: "Received",
  QUESTIONNAIRE: "Questionnaire",
  LEAD: "Lead form",
  GALLERY: "Gallery email",
  CAMPAIGN: "Campaign",
  WEBSITE: "Website",
  NEWSLETTER: "Newsletter",
};

const KIND_COLOR: Record<string, string> = {
  BOOKING: "bg-emerald-100 text-emerald-700",
  WAITLIST: "bg-purple-100 text-purple-700",
  CONTRACT: "bg-blue-100 text-blue-700",
  PAYMENT: "bg-amber-100 text-amber-700",
  QUOTE: "bg-sky-100 text-sky-700",
  EMAIL: "bg-neutral-100 text-neutral-500",
  INBOUND: "bg-indigo-100 text-indigo-700",
  QUESTIONNAIRE: "bg-teal-100 text-teal-700",
  LEAD: "bg-rose-100 text-rose-700",
  GALLERY: "bg-stone-200 text-stone-700",
  CAMPAIGN: "bg-neutral-100 text-neutral-600",
  WEBSITE: "bg-rose-100 text-rose-700",
  NEWSLETTER: "bg-neutral-100 text-neutral-600",
};

const FILTERS = ["ALL", "INBOUND", "EMAIL", "BOOKING", "CONTRACT", "PAYMENT", "QUOTE", "QUESTIONNAIRE", "LEAD", "GALLERY", "CAMPAIGN", "WEBSITE"];

// M70: message bodies carry attachment lines ("Attachment: name (size) - url")
// for files sent from or received into the inbox. Render them as download chips.
function MessageBody({ body }: { body: string }) {
  const { text, attachments } = parseMessageBody(body || "(no message body)");
  return (
    <div>
      <p className="whitespace-pre-wrap">{text}</p>
      {attachments.length ? (
        <div className="flex flex-wrap gap-2 mt-3">
          {attachments.map((a, i) => (
            <a
              key={i}
              href={a.url}
              download={a.url.startsWith("/") ? a.name : undefined}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 text-xs bg-white border border-neutral-200 rounded-full px-3 min-h-[44px] sm:min-h-[32px] max-w-full"
            >
              <span aria-hidden>↓</span>
              <span className="truncate underline">{a.name}</span>
              {a.size ? <span className="text-neutral-400 whitespace-nowrap">{a.size}</span> : null}
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export interface TemplateOption {
  id: string;
  name: string;
  subject: string;
  category: string;
}

export function InboxClient({
  messages,
  initialSearch,
  sending,
  receiving,
  inboundAddress,
  inboundToken,
  templates = [],
  initialCompose = null,
}: {
  messages: Msg[];
  initialSearch: string;
  sending: boolean;
  receiving: boolean;
  inboundAddress: string;
  inboundToken: string;
  templates?: TemplateOption[];
  initialCompose?: { to: string; name: string } | null;
}) {
  const router = useRouter();
  const [filter, setFilter] = useState("ALL");
  const [search, setSearch] = useState(initialSearch);
  const [open, setOpen] = useState("");
  const [compose, setCompose] = useState<{ to: string; name: string; subject: string; body: string } | null>(
    initialCompose ? { to: initialCompose.to, name: initialCompose.name, subject: "", body: "" } : null
  );
  const [pickTemplate, setPickTemplate] = useState(false);
  const [templateQuery, setTemplateQuery] = useState("");
  const [templateNote, setTemplateNote] = useState("");
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [attachments, setAttachments] = useState<{ name: string; url: string; size: number }[]>([]);
  const [attBusy, setAttBusy] = useState(false);
  const [attError, setAttError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const q = search.trim().toLowerCase();
  const filtered = messages.filter((m) => {
    const kindOk = filter === "ALL" ? true : filter === "WEBSITE" ? m.kind === "WEBSITE" || m.kind === "NEWSLETTER" : m.kind === filter;
    const searchOk = !q || m.email.toLowerCase().includes(q) || m.name.toLowerCase().includes(q) || m.subject.toLowerCase().includes(q);
    return kindOk && searchOk;
  });

  function endpoint(m: Msg) {
    return m.source === "studio" ? `/api/studio/messages/${m.id}` : `/api/website/messages/${m.id}`;
  }

  async function openMessage(m: Msg) {
    setOpen(open === m.id ? "" : m.id);
    if (!m.read && m.source !== "gallery") {
      await fetch(endpoint(m), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ read: true }) });
      router.refresh();
    }
  }

  async function remove(m: Msg) {
    if (!confirm("Delete this message?")) return;
    await fetch(endpoint(m), { method: "DELETE" });
    router.refresh();
  }

  const attTotal = attachments.reduce((n, a) => n + a.size, 0);

  // M70: up to 25 MB per message in total, checked before anything uploads.
  async function uploadAttachments(files: File[]) {
    setAttError("");
    const bad = files.find((f) => !attachmentAllowed(f.name));
    if (bad) return setAttError(`"${bad.name}" can't be attached. PDFs, images, raw files, documents, spreadsheets, audio, video and zip files are fine.`);
    const check = checkAttachmentTotal([...attachments.map((a) => a.size), ...files.map((f) => f.size)]);
    if (!check.ok) return setAttError(check.error);
    setAttBusy(true);
    for (const file of files) {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/studio/messages/attachments", { method: "POST", body: fd });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAttError(out.error ?? `Could not attach ${file.name}`);
        break;
      }
      setAttachments((a) => [...a, { name: out.name, url: out.url, size: out.size }]);
    }
    setAttBusy(false);
  }

  // M72: insert a saved template, filled for this recipient, at the cursor.
  async function insertTemplate(t: TemplateOption) {
    if (!compose) return;
    setPickTemplate(false);
    setTemplateNote("");
    const res = await fetch(`/api/studio/email-templates/${t.id}/fill`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: compose.to, name: compose.name }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) return setError(out.error ?? "Could not load that template");
    const el = bodyRef.current;
    const isReply = compose.body.startsWith("\n\n---\n");
    const start = el && document.activeElement === el ? el.selectionStart : isReply ? 0 : compose.body.length;
    const end = el && document.activeElement === el ? el.selectionEnd : start;
    const glue = !isReply && compose.body.trim() && start === compose.body.length ? "\n\n" : "";
    const r = insertAt(compose.body, glue + out.body, start, end);
    setCompose({ ...compose, subject: compose.subject.trim() ? compose.subject : out.subject, body: r.value });
    if (out.missing?.length) {
      setTemplateNote(`Fill in by hand: ${out.missing.map((m: string) => `{{${m}}}`).join(", ")}${out.contactFound ? "" : " (no contact with this email yet)"}`);
    }
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(r.cursor, r.cursor);
    });
  }

  async function send() {
    if (!compose) return;
    setError("");
    setBusy(true);
    const res = await fetch("/api/studio/messages/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...compose, attachments }),
    });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(out.error ?? "Could not send");
    setCompose(null);
    setAttachments([]);
    setTemplateNote("");
    setNotice(out.delivered ? `Sent to ${compose.to}.` : `Saved to the inbox. ${out.note}.`);
    router.refresh();
  }

  function reply(m: Msg) {
    setCompose({
      to: m.email,
      name: m.name,
      subject: m.subject.toLowerCase().startsWith("re:") ? m.subject : `Re: ${m.subject}`,
      body: `\n\n---\nOn ${new Date(m.createdAt).toLocaleString("en-US")}, ${m.name || m.email} wrote:\n${m.body}`,
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-2 gap-3 text-xs">
        <div className={`rounded-md border px-3 py-2 ${sending ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-neutral-200 bg-neutral-50 text-neutral-600"}`}>
          <span className="font-medium">Sending: {sending ? "Connected (Resend)" : "Not connected"}</span>
          {sending ? null : <span className="block mt-0.5">Messages you write are saved here but not emailed until an email service is connected in Settings.</span>}
        </div>
        <div className={`rounded-md border px-3 py-2 ${receiving ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-neutral-200 bg-neutral-50 text-neutral-600"}`}>
          <span className="font-medium">Receiving: {receiving ? "Connected" : "Not connected"}</span>
          <span className="block mt-0.5">
            {receiving
              ? inboundAddress
                ? `Client emails to ${inboundAddress} (or your business email) arrive here.`
                : `Inbound webhook active. Route token: ${inboundToken}.`
              : "Set INBOUND_EMAIL_SECRET and point your provider's inbound webhook at /api/studio/inbound to receive replies here."}
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex gap-2 flex-wrap">
          {FILTERS.map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`text-xs px-3 py-1.5 rounded-full border ${
                filter === f ? "bg-neutral-900 text-white border-neutral-900" : "border-neutral-300 text-neutral-600 hover:bg-neutral-100"
              }`}
            >
              {f === "ALL" ? "All" : KIND_LABEL[f] ?? f}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <input className="input !w-56 !py-1.5 text-sm" placeholder="Search name, email, subject" value={search} onChange={(e) => setSearch(e.target.value)} />
          <button className="btn-primary" onClick={() => setCompose({ to: "", name: "", subject: "", body: "" })}>
            New message
          </button>
        </div>
      </div>
      {notice ? <p className="text-sm text-emerald-700">{notice}</p> : null}

      {compose ? (
        <div className="card p-4 space-y-3">
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="label">To</label>
              <input className="input" value={compose.to} onChange={(e) => setCompose({ ...compose, to: e.target.value })} />
            </div>
            <div>
              <label className="label">Subject</label>
              <input className="input" value={compose.subject} onChange={(e) => setCompose({ ...compose, subject: e.target.value })} />
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button type="button" className="btn-secondary min-h-[44px] text-xs" onClick={() => setPickTemplate(!pickTemplate)}>
              Insert template
            </button>
            {templates.length === 0 ? (
              <Link href="/studio/templates?tab=emails" className="text-xs underline text-neutral-500 min-h-[44px] inline-flex items-center">
                Save your first email template
              </Link>
            ) : null}
          </div>
          {pickTemplate ? (
            <div className="border border-neutral-200 rounded-md p-2 space-y-2">
              {templates.length > 6 ? (
                <input className="input min-h-[44px]" placeholder="Search templates" value={templateQuery} onChange={(e) => setTemplateQuery(e.target.value)} />
              ) : null}
              <div className="max-h-[240px] overflow-y-auto divide-y divide-neutral-100">
                {templates.length === 0 ? <p className="text-sm text-neutral-500 p-2">No saved templates yet.</p> : null}
                {templates
                  .filter((t) => !templateQuery.trim() || `${t.name} ${t.subject}`.toLowerCase().includes(templateQuery.trim().toLowerCase()))
                  .map((t) => (
                    <button key={t.id} type="button" className="w-full text-left px-2 py-2 min-h-[44px] hover:bg-neutral-50" onClick={() => insertTemplate(t)}>
                      <span className="block text-sm font-medium truncate">{t.name}</span>
                      <span className="block text-xs text-neutral-500 truncate">
                        {categoryLabel(t.category)}
                        {t.subject ? ` · ${t.subject}` : ""}
                      </span>
                    </button>
                  ))}
              </div>
            </div>
          ) : null}
          <textarea ref={bodyRef} className="input min-h-[160px]" value={compose.body} onChange={(e) => setCompose({ ...compose, body: e.target.value })} />
          {templateNote ? <p className="text-xs text-amber-700">{templateNote}</p> : null}
          <div className="space-y-2">
            <div className="flex items-center gap-3 flex-wrap">
              <label className="btn-secondary min-h-[44px] text-xs cursor-pointer inline-flex items-center">
                {attBusy ? "Attaching…" : "Attach files"}
                <input
                  type="file"
                  multiple
                  accept={ATTACHMENT_ACCEPT}
                  className="hidden"
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    if (files.length) uploadAttachments(files);
                    e.target.value = "";
                  }}
                />
              </label>
              <span className={`text-xs ${attTotal > MAX_MESSAGE_ATTACHMENT_BYTES * 0.9 ? "text-amber-700" : "text-neutral-400"}`}>
                {attachments.length ? `${formatBytes(attTotal)} of 25 MB` : "Up to 25 MB per message. Files arrive attached to the email."}
              </span>
            </div>
            {attError ? <p className="text-xs text-red-600">{attError}</p> : null}
            {attachments.length ? (
              <div className="flex flex-wrap gap-2">
                {attachments.map((a) => (
                  <span key={a.url} className="inline-flex items-center gap-2 text-xs bg-neutral-100 rounded-full pl-3 pr-1 max-w-full">
                    <a href={a.url} target="_blank" rel="noreferrer" className="truncate underline py-1">
                      {a.name}
                    </a>
                    <span className="text-neutral-500 whitespace-nowrap">{formatBytes(a.size)}</span>
                    <button
                      className="text-neutral-500 min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px]"
                      aria-label={`Remove ${a.name}`}
                      onClick={() => setAttachments(attachments.filter((x) => x.url !== a.url))}
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
          </div>
          <div className="flex justify-end gap-2">
            <button className="btn-secondary min-h-[44px]" onClick={() => { setCompose(null); setAttachments([]); setTemplateNote(""); }}>
              Cancel
            </button>
            <button className="btn-primary min-h-[44px]" disabled={busy || attBusy} onClick={send}>
              {busy ? "Sending…" : sending ? "Send" : "Save (email not connected)"}
            </button>
          </div>
        </div>
      ) : null}

      {filtered.length === 0 ? (
        <p className="text-sm text-neutral-500 py-10 text-center">
          Nothing here yet, bookings, payments, signed contracts, gallery emails and website messages all land in this inbox.
        </p>
      ) : (
        <div className="card divide-y divide-neutral-100">
          {filtered.map((m) => (
            <div key={`${m.source}-${m.id}`}>
              <button className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-neutral-50" onClick={() => openMessage(m)}>
                <span className={`w-2 h-2 rounded-full flex-shrink-0 ${m.read ? "bg-transparent" : "bg-blue-600"}`} />
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium flex-shrink-0 ${KIND_COLOR[m.kind] ?? "bg-neutral-100"}`}>
                  {KIND_LABEL[m.kind] ?? m.kind}
                </span>
                <span className="flex-1 min-w-0">
                  <span className={`block text-sm truncate ${m.read ? "" : "font-semibold"}`}>
                    {m.direction === "OUT" ? "↗ " : m.direction === "IN" ? "↙ " : ""}
                    {m.subject}
                  </span>
                  <span className="block text-xs text-neutral-500 truncate">
                    {m.name || m.email || "-"}
                    {m.name && m.email ? ` · ${m.email}` : ""}
                  </span>
                </span>
                <span className="text-xs text-neutral-400 whitespace-nowrap">
                  {new Date(m.createdAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                </span>
              </button>
              {open === m.id ? (
                <div className="px-4 pb-4 pl-11">
                  <div className="bg-neutral-50 rounded-md p-4 text-sm">
                    <MessageBody body={m.body} />
                    {m.meta ? <p className="text-xs text-neutral-500 mt-2">{m.meta}</p> : null}
                    <div className="flex gap-3 mt-3 text-xs">
                      {m.email ? (
                        <button className="underline text-neutral-700" onClick={() => reply(m)}>
                          Reply
                        </button>
                      ) : null}
                      {m.email ? (
                        <button className="underline text-neutral-600" onClick={() => setSearch(m.email)}>
                          Full history with {m.name || m.email}
                        </button>
                      ) : null}
                      {m.href ? (
                        <Link className="underline text-neutral-600" href={m.href}>
                          Open gallery
                        </Link>
                      ) : null}
                      {m.source !== "gallery" ? (
                        <button className="underline text-red-600" onClick={() => remove(m)}>
                          Delete
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import type { FormFieldDef } from "@/lib/contact-fields";

// Interactive pieces of the public site (forms post to the site's inbox).

export function Slideshow({
  slides,
  heading,
  heightClass,
}: {
  slides: { image: string; imageAlt: string; caption: string }[];
  heading: string;
  heightClass: string;
}) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (slides.length < 2) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % slides.length), 4500);
    return () => clearInterval(t);
  }, [slides.length]);

  if (slides.length === 0) return null;
  return (
    <div className={`relative overflow-hidden ${heightClass}`}>
      {slides.map((s, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={i}
          src={s.image}
          alt={s.imageAlt}
          className="absolute inset-0 w-full h-full object-cover transition-opacity duration-1000"
          style={{ opacity: i === index ? 1 : 0 }}
        />
      ))}
      {heading ? (
        <div className="absolute inset-0 flex items-center justify-center bg-black/25">
          <h1 className="site-display text-white text-4xl md:text-6xl text-center px-6">{heading}</h1>
        </div>
      ) : null}
      {slides.length > 1 ? (
        <div className="absolute bottom-5 left-1/2 -translate-x-1/2 flex gap-2">
          {slides.map((_, i) => (
            <button
              key={i}
              aria-label={`Slide ${i + 1}`}
              onClick={() => setIndex(i)}
              className={`w-2 h-2 rounded-full ${i === index ? "bg-white" : "bg-white/40"}`}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function useSubmit(siteSlug: string) {
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [error, setError] = useState("");
  async function submit(payload: Record<string, unknown>): Promise<boolean> {
    setState("sending");
    setError("");
    const res = await fetch(`/api/site/${siteSlug}/contact`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      setState("done");
      return true;
    }
    const data = await res.json().catch(() => ({}));
    setError(data.error ?? "Something went wrong");
    setState("error");
    return false;
  }
  return { state, error, submit };
}

export function ContactForm({
  siteSlug,
  askPhone,
  askSubject,
  buttonLabel,
  success,
  blockId = "",
  fields = [],
  redirectHref = "",
  optIn = false,
  optInLabel = "",
}: {
  siteSlug: string;
  askPhone: boolean;
  askSubject: boolean;
  buttonLabel: string;
  success: string;
  blockId?: string;
  fields?: FormFieldDef[];
  redirectHref?: string;
  optIn?: boolean;
  optInLabel?: string;
}) {
  const { state, error, submit } = useSubmit(siteSlug);
  const [form, setForm] = useState({ name: "", email: "", phone: "", subject: "", body: "" });
  const [answers, setAnswers] = useState<Record<string, string | boolean>>({});
  const [joined, setJoined] = useState(false);

  if (state === "done") {
    return <p className="text-center py-10 site-accent text-lg">{success}</p>;
  }
  const setA = (k: string, v: string | boolean) => setAnswers((a) => ({ ...a, [k]: v }));
  return (
    <form
      className="max-w-xl mx-auto space-y-4"
      data-contact-form={blockId || undefined}
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await submit({ kind: "CONTACT", ...form, blockId, answers, optIn: optIn && joined });
        if (ok && redirectHref) window.location.assign(redirectHref);
      }}
    >
      <div className="grid md:grid-cols-2 gap-4">
        <input className="site-input" placeholder="Your name *" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input className="site-input" type="email" placeholder="Email *" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
      </div>
      {askPhone ? (
        <input className="site-input" placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
      ) : null}
      {askSubject ? (
        <input className="site-input" placeholder="Subject" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
      ) : null}
      {fields.map((f) => {
        const label = `${f.label}${f.required ? " *" : ""}`;
        if (f.type === "checkbox") {
          return (
            <label key={f.key} className="flex items-start gap-3 min-h-[44px] cursor-pointer text-sm">
              <input type="checkbox" className="mt-1 w-5 h-5" required={f.required} checked={answers[f.key] === true} onChange={(e) => setA(f.key, e.target.checked)} />
              <span>{label}</span>
            </label>
          );
        }
        return (
          <label key={f.key} className="block text-sm">
            <span className="site-subtle text-xs block mb-1">{label}</span>
            {f.type === "textarea" ? (
              <textarea className="site-input" rows={3} required={f.required} value={String(answers[f.key] ?? "")} onChange={(e) => setA(f.key, e.target.value)} />
            ) : f.type === "select" ? (
              <select className="site-input" required={f.required} value={String(answers[f.key] ?? "")} onChange={(e) => setA(f.key, e.target.value)}>
                <option value="">Choose…</option>
                {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            ) : (
              <input className="site-input" type={f.type === "date" ? "date" : "text"} required={f.required} value={String(answers[f.key] ?? "")} onChange={(e) => setA(f.key, e.target.value)} />
            )}
          </label>
        );
      })}
      <textarea className="site-input" rows={6} placeholder="Tell me about your day *" required value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
      {optIn ? (
        <label className="flex items-start gap-3 min-h-[44px] cursor-pointer text-sm" data-optin>
          <input type="checkbox" className="mt-1 w-5 h-5" checked={joined} onChange={(e) => setJoined(e.target.checked)} />
          <span>{optInLabel || "Send me occasional news and offers"}</span>
        </label>
      ) : null}
      {state === "error" ? <p className="text-sm text-red-500">{error}</p> : null}
      <div className="text-center">
        <button type="submit" disabled={state === "sending"} className="site-btn">
          {state === "sending" ? "Sending…" : buttonLabel}
        </button>
      </div>
    </form>
  );
}

// Website batch 2 (W37): a compact sign up form for the Flex canvas. The
// visitor ticks the box to join the mailing list (never pre ticked).
export function FlexSignupForm({ siteSlug, buttonLabel, optInLabel, askName }: { siteSlug: string; buttonLabel: string; optInLabel: string; askName: boolean }) {
  const { state, error, submit } = useSubmit(siteSlug);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [joined, setJoined] = useState(false);
  if (state === "done") return <p className="site-accent text-sm py-2">Thank you, you are on the list.</p>;
  return (
    <form
      className="w-full h-full flex flex-col gap-2 justify-center"
      data-flex-form
      onSubmit={(e) => {
        e.preventDefault();
        submit({ kind: "NEWSLETTER", email, name, subject: "Sign up from the website", optIn: joined });
      }}
    >
      {askName ? <input className="site-input" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} /> : null}
      <input className="site-input" type="email" required placeholder="Email address" value={email} onChange={(e) => setEmail(e.target.value)} />
      <label className="flex items-start gap-2 text-xs cursor-pointer min-h-[44px]">
        <input type="checkbox" className="mt-0.5 w-5 h-5" required checked={joined} onChange={(e) => setJoined(e.target.checked)} />
        <span>{optInLabel || "Yes, send me news and offers"}</span>
      </label>
      <button type="submit" disabled={state === "sending"} className="site-btn">{state === "sending" ? "…" : buttonLabel || "Sign up"}</button>
      {state === "error" ? <span className="text-xs text-red-500">{error}</span> : null}
    </form>
  );
}

export function BookingForm({
  siteSlug,
  sessionTypes,
  buttonLabel,
  success,
}: {
  siteSlug: string;
  sessionTypes: string[];
  buttonLabel: string;
  success: string;
}) {
  const { state, error, submit } = useSubmit(siteSlug);
  const [form, setForm] = useState({ name: "", email: "", sessionType: sessionTypes[0] ?? "", date: "", body: "" });

  if (state === "done") {
    return <p className="text-center py-10 site-accent text-lg">{success}</p>;
  }
  return (
    <form
      className="max-w-xl mx-auto space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit({
          kind: "BOOKING",
          name: form.name,
          email: form.email,
          body: form.body,
          subject: `Booking request: ${form.sessionType}`,
          meta: `${form.sessionType}${form.date ? ` · preferred date ${form.date}` : ""}`,
        });
      }}
    >
      <div className="grid md:grid-cols-2 gap-4">
        <input className="site-input" placeholder="Your name *" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input className="site-input" type="email" placeholder="Email *" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
      </div>
      <div className="grid md:grid-cols-2 gap-4">
        <select className="site-input" value={form.sessionType} onChange={(e) => setForm({ ...form, sessionType: e.target.value })}>
          {sessionTypes.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
        <input className="site-input" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} aria-label="Preferred date" />
      </div>
      <textarea className="site-input" rows={4} placeholder="Anything we should know?" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
      {state === "error" ? <p className="text-sm text-red-500">{error}</p> : null}
      <div className="text-center">
        <button type="submit" disabled={state === "sending"} className="site-btn">
          {state === "sending" ? "Sending…" : buttonLabel}
        </button>
      </div>
    </form>
  );
}

export function NewsletterForm({ siteSlug, buttonLabel }: { siteSlug: string; buttonLabel: string }) {
  const { state, error, submit } = useSubmit(siteSlug);
  const [email, setEmail] = useState("");

  if (state === "done") {
    return <p className="site-accent text-sm py-2">You're on the list, thank you.</p>;
  }
  return (
    <form
      className="flex gap-2 max-w-md mx-auto"
      onSubmit={(e) => {
        e.preventDefault();
        submit({ kind: "NEWSLETTER", email, subject: "Newsletter signup", optIn: true });
      }}
    >
      <input className="site-input" type="email" required placeholder="Email address" value={email} onChange={(e) => setEmail(e.target.value)} />
      <button type="submit" disabled={state === "sending"} className="site-btn whitespace-nowrap">
        {state === "sending" ? "…" : buttonLabel}
      </button>
      {state === "error" ? <span className="text-sm text-red-500 self-center">{error}</span> : null}
    </form>
  );
}

// Phase 5B: auto listed client galleries with an optional search box.
export function GalleryFinder({
  galleries,
  cols,
  search,
}: {
  galleries: { id: string; name: string; href: string; cover: string; date: string; gates: string[] }[];
  cols: string;
  search: boolean;
}) {
  const [q, setQ] = useState("");
  const shown = q.trim() ? galleries.filter((g) => g.name.toLowerCase().includes(q.trim().toLowerCase())) : galleries;
  const colClass = cols === "2" ? "md:grid-cols-2" : cols === "4" ? "md:grid-cols-4" : "md:grid-cols-3";
  return (
    <div>
      {search ? (
        <div className="max-w-sm mx-auto mb-8">
          <input className="site-input" placeholder="Search for your gallery by name" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      ) : null}
      {shown.length === 0 ? <p className="site-subtle text-center">No gallery matches that name.</p> : null}
      <div className={`grid gap-6 ${colClass}`}>
        {shown.map((c) => (
          <a key={c.id} href={c.href} className="group">
            {c.cover ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={c.cover} alt={`${c.name} gallery cover`} className="w-full aspect-[4/3] object-cover mb-3" />
            ) : (
              <div className="w-full aspect-[4/3] site-muted-bg mb-3 flex items-center justify-center site-display text-xl">{c.name.slice(0, 1)}</div>
            )}
            <h3 className="site-display text-lg group-hover:underline">{c.name}</h3>
            <p className="site-subtle text-xs mt-1">
              {[c.date, ...c.gates].filter(Boolean).join(" · ")}
            </p>
          </a>
        ))}
      </div>
    </div>
  );
}

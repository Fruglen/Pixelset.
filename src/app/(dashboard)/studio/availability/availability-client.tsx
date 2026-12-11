"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AvailabilityEditor } from "../sessions/[id]/availability-editor";

type Profile = {
  acceptAvailabilityRequests: boolean;
  googleMeetLinks: boolean;
  googleConnected: boolean;
  marketingOptInText: string;
  bookingSlug: string;
};
type Schedule = { id: string; name: string; availability: string; isDefault: boolean; sessionTypeIds: string[] };
type Block = { id: string; label: string; startsAt: string; endsAt: string };
type Req = {
  id: string;
  name: string;
  email: string;
  phone: string;
  message: string;
  status: string;
  sessionTypeId: string;
  sessionTypeName: string;
  preferred: { date: string; time: string }[];
  createdAt: string;
};
type Zoom = { configured: boolean; connected: boolean; email: string; reconnect?: boolean; callbackUrl?: string };

const fmtRange = (a: string, b: string) => {
  const s = new Date(a);
  const e = new Date(b);
  const d = (x: Date) => x.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  const t = (x: Date) => x.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return s.toDateString() === e.toDateString() ? `${d(s)}, ${t(s)} to ${t(e)}` : `${d(s)} ${t(s)} to ${d(e)} ${t(e)}`;
};
const fmtPref = (p: { date: string; time: string }) =>
  new Date(`${p.date}T${p.time}:00`).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const out = await res.json().catch(() => ({}));
  return { ok: res.ok, out };
}

export function AvailabilityClient(props: {
  zoomNotice: string;
  profile: Profile;
  feedUrl: string;
  schedules: Schedule[];
  sessionTypes: { id: string; name: string }[];
  blocks: Block[];
  requests: Req[];
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [note, setNote] = useState(
    props.zoomNotice === "connected"
      ? "Zoom is connected. Video call bookings now get their own meeting."
      : props.zoomNotice === "not-configured"
        ? "Zoom keys have not been added to Pixora yet."
        : props.zoomNotice === "denied"
          ? "Zoom was not connected."
          : props.zoomNotice === "error"
            ? "Zoom could not be connected. Please try again."
            : "",
  );
  const [profile, setProfile] = useState(props.profile);
  const [optIn, setOptIn] = useState(props.profile.marketingOptInText);
  const [feedUrl, setFeedUrl] = useState(props.feedUrl);
  const [zoom, setZoom] = useState<Zoom | null>(null);

  useEffect(() => {
    fetch("/api/studio/zoom")
      .then((r) => (r.ok ? r.json() : null))
      .then((z) => z && setZoom(z))
      .catch(() => {});
  }, []);

  function done(r: { ok: boolean; out: { error?: string } }, msg = "") {
    if (!r.ok) {
      setError(r.out.error ?? "Something went wrong");
      return false;
    }
    setError("");
    if (msg) setNote(msg);
    router.refresh();
    return true;
  }

  async function saveProfile(data: Partial<Profile>) {
    const r = await call("/api/studio/profile", "PATCH", data);
    if (done(r, "Saved")) setProfile({ ...profile, ...data });
  }

  const open = props.requests.filter((r) => r.status === "OPEN");
  const answered = props.requests.filter((r) => r.status !== "OPEN").slice(0, 10);

  return (
    <div className="space-y-6 pb-16">
      <div>
        <h1 className="font-display text-2xl">Availability</h1>
        <p className="text-sm text-neutral-500">Days off, shared hours, time requests from clients, and your calendar feed.</p>
      </div>
      {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
      {note ? <p className="text-sm text-emerald-700" role="status">{note}</p> : null}

      <RequestsSection open={open} answered={answered} sessionTypes={props.sessionTypes} onDone={done} />
      <BlocksSection blocks={props.blocks} onDone={done} />
      <SchedulesSection schedules={props.schedules} sessionTypes={props.sessionTypes} onDone={done} />

      <section className="card p-5 space-y-4">
        <h2 className="font-display text-lg">Booking site options</h2>
        <label className="flex items-start gap-3 min-h-[44px] cursor-pointer">
          <input
            type="checkbox"
            className="mt-1"
            checked={profile.acceptAvailabilityRequests}
            onChange={(e) => saveProfile({ acceptAvailabilityRequests: e.target.checked })}
          />
          <span>
            <span className="font-medium">Let clients ask for another time</span>
            <span className="block text-sm text-neutral-500">
              When none of your open times suit them, clients can suggest up to three. You accept one here and it becomes a booking.
            </span>
          </span>
        </label>
        <div className="space-y-2">
          <label className="label" htmlFor="optin">Email sign-up wording on the booking form</label>
          <textarea
            id="optin"
            className="input min-h-[60px]"
            placeholder="Send me news, offers and mini session dates by email. I can unsubscribe any time."
            value={optIn}
            onChange={(e) => setOptIn(e.target.value)}
          />
          <p className="text-xs text-neutral-500">
            Clients tick this themselves. Contacts who ticked it are marked as subscribed in Contacts, with the date.
          </p>
          <button className="btn-secondary min-h-[44px]" onClick={() => saveProfile({ marketingOptInText: optIn })}>
            Save wording
          </button>
        </div>
      </section>

      <section className="card p-5 space-y-4">
        <h2 className="font-display text-lg">Video call links</h2>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium">Zoom</p>
            <p className="text-sm text-neutral-500">
              {zoom === null
                ? "Checking..."
                : !zoom.configured
                  ? "Zoom keys are not added to Pixora yet, so Zoom can't be connected."
                  : zoom.connected
                    ? `Connected as ${zoom.email || "your Zoom account"}. Each video call booking gets its own meeting.`
                    : zoom.reconnect
                      ? "Zoom stopped working. Connect it again."
                      : "Connect Zoom so each video call booking gets its own private meeting link."}
            </p>
          </div>
          {zoom?.configured ? (
            zoom.connected ? (
              <button
                className="btn-secondary min-h-[44px]"
                onClick={async () => {
                  const r = await call("/api/studio/zoom", "DELETE");
                  if (done(r, "Zoom disconnected")) setZoom({ ...zoom, connected: false, email: "" });
                }}
              >
                Disconnect
              </button>
            ) : (
              <a className="btn-primary min-h-[44px] inline-flex items-center" href="/api/studio/zoom/connect">
                Connect Zoom
              </a>
            )
          ) : null}
        </div>
        <label className="flex items-start gap-3 min-h-[44px] cursor-pointer">
          <input
            type="checkbox"
            className="mt-1"
            checked={profile.googleMeetLinks}
            disabled={!profile.googleConnected}
            onChange={(e) => saveProfile({ googleMeetLinks: e.target.checked })}
          />
          <span>
            <span className="font-medium">Add a Google Meet link to video call bookings</span>
            <span className="block text-sm text-neutral-500">
              {profile.googleConnected
                ? "Uses your connected Google Calendar. If Zoom is connected too, Zoom is used."
                : "Connect Google Calendar in Settings first."}
            </span>
          </span>
        </label>
      </section>

      <section className="card p-5 space-y-3">
        <h2 className="font-display text-lg">Calendar feed</h2>
        <p className="text-sm text-neutral-500">
          Add this link to Apple Calendar, Outlook or Google Calendar (subscribe by URL) to see your sessions and days off there. It
          updates on its own.
        </p>
        <div className="flex flex-col sm:flex-row gap-2">
          <input className="input min-h-[44px] flex-1 text-xs" readOnly value={feedUrl} onFocus={(e) => e.target.select()} />
          <button
            className="btn-secondary min-h-[44px]"
            onClick={() => navigator.clipboard?.writeText(feedUrl).then(() => setNote("Link copied"))}
          >
            Copy
          </button>
          <a className="btn-secondary min-h-[44px] inline-flex items-center justify-center" href={feedUrl.replace(/^https?:/, "webcal:")}>
            Open in calendar app
          </a>
        </div>
        <button
          className="text-sm underline text-neutral-600 min-h-[44px]"
          onClick={async () => {
            if (!confirm("Make a new link? Calendars using the old one stop updating.")) return;
            const r = await call("/api/studio/calendar-feed", "POST", { action: "reset" });
            if (done(r, "New link made")) setFeedUrl(r.out.url);
          }}
        >
          Make a new private link
        </button>
      </section>
    </div>
  );
}

function RequestsSection({
  open,
  answered,
  sessionTypes,
  onDone,
}: {
  open: Req[];
  answered: Req[];
  sessionTypes: { id: string; name: string }[];
  onDone: (r: { ok: boolean; out: { error?: string } }, msg?: string) => boolean;
}) {
  const [busy, setBusy] = useState("");
  const [declining, setDeclining] = useState("");
  const [declineMsg, setDeclineMsg] = useState("");
  const [typeFor, setTypeFor] = useState<Record<string, string>>({});

  async function accept(r: Req, p: { date: string; time: string }) {
    const sessionTypeId = typeFor[r.id] ?? r.sessionTypeId;
    setBusy(r.id);
    const b = await call("/api/studio/bookings", "POST", {
      clientName: r.name,
      clientEmail: r.email,
      clientPhone: r.phone,
      sessionTypeId: sessionTypeId || undefined,
      date: p.date,
      time: p.time,
      force: true,
    });
    if (!b.ok) {
      setBusy("");
      onDone(b);
      return;
    }
    const a = await call(`/api/studio/availability-requests/${r.id}`, "POST", { action: "accept", bookingId: b.out.id });
    setBusy("");
    onDone(a, `Booked ${r.name} for ${fmtPref(p)}`);
  }

  return (
    <section className="card p-5 space-y-3">
      <h2 className="font-display text-lg">Time requests {open.length ? <span className="text-sm text-neutral-500">({open.length} waiting)</span> : null}</h2>
      {open.length === 0 ? (
        <p className="text-sm text-neutral-500">No requests waiting. Clients can ask for another time when that option is on below.</p>
      ) : null}
      {open.map((r) => (
        <div key={r.id} className="border border-neutral-200 rounded-lg p-3 space-y-2">
          <div className="flex flex-wrap justify-between gap-2">
            <div>
              <p className="font-medium">{r.name}</p>
              <p className="text-xs text-neutral-500">
                {r.email}
                {r.phone ? ` · ${r.phone}` : ""}
              </p>
            </div>
            <p className="text-xs text-neutral-500">{new Date(r.createdAt).toLocaleDateString()}</p>
          </div>
          {r.message ? <p className="text-sm whitespace-pre-wrap">{r.message}</p> : null}
          <label className="text-sm block">
            <span className="label">Session</span>
            <select
              className="input min-h-[44px]"
              value={typeFor[r.id] ?? r.sessionTypeId}
              onChange={(e) => setTypeFor({ ...typeFor, [r.id]: e.target.value })}
            >
              <option value="">No session type</option>
              {sessionTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-col gap-2">
            {r.preferred.map((p) => (
              <button
                key={`${p.date}${p.time}`}
                className="btn-secondary min-h-[44px] text-left"
                disabled={busy === r.id || new Date(`${p.date}T${p.time}:00`).getTime() < Date.now()}
                onClick={() => accept(r, p)}
              >
                Book {fmtPref(p)}
              </button>
            ))}
          </div>
          {declining === r.id ? (
            <div className="space-y-2">
              <textarea
                className="input min-h-[60px]"
                placeholder="Optional note to the client"
                value={declineMsg}
                onChange={(e) => setDeclineMsg(e.target.value)}
              />
              <div className="flex gap-2">
                <button
                  className="btn-danger min-h-[44px]"
                  onClick={async () => {
                    const res = await call(`/api/studio/availability-requests/${r.id}`, "POST", { action: "decline", message: declineMsg });
                    if (onDone(res, "Request declined, the client was emailed")) {
                      setDeclining("");
                      setDeclineMsg("");
                    }
                  }}
                >
                  Decline and email
                </button>
                <button className="btn-secondary min-h-[44px]" onClick={() => setDeclining("")}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button className="text-sm underline text-neutral-600 min-h-[44px]" onClick={() => setDeclining(r.id)}>
              None of these work
            </button>
          )}
        </div>
      ))}
      {answered.length ? (
        <details className="text-sm">
          <summary className="cursor-pointer min-h-[44px] flex items-center">Recently answered</summary>
          <ul className="space-y-1 mt-2">
            {answered.map((r) => (
              <li key={r.id} className="text-neutral-600">
                {r.name}: {r.status === "ACCEPTED" ? "booked" : "declined"}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

function BlocksSection({
  blocks,
  onDone,
}: {
  blocks: Block[];
  onDone: (r: { ok: boolean; out: { error?: string } }, msg?: string) => boolean;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({ label: "", from: today, fromTime: "", to: today, toTime: "" });

  async function add() {
    // A whole day (no times) blocks from midnight to the end of the last day.
    const startsAt = new Date(`${form.from}T${form.fromTime || "00:00"}:00`);
    const endsAt = form.toTime ? new Date(`${form.to}T${form.toTime}:00`) : new Date(new Date(`${form.to}T00:00:00`).getTime() + 86_400_000);
    const r = await call("/api/studio/block-offs", "POST", {
      label: form.label,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
    });
    if (onDone(r, "Time off added. Clients can't book it on any session.")) setForm({ ...form, label: "" });
  }

  return (
    <section className="card p-5 space-y-3">
      <h2 className="font-display text-lg">Days off</h2>
      <p className="text-sm text-neutral-500">Block time across every session type at once, for a holiday, a wedding day or an appointment.</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-sm col-span-2">
          <span className="label">What for (only you see this)</span>
          <input className="input min-h-[44px]" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Family holiday" />
        </label>
        <label className="text-sm">
          <span className="label">From</span>
          <input type="date" className="input min-h-[44px]" value={form.from} min={today} onChange={(e) => setForm({ ...form, from: e.target.value, to: e.target.value > form.to ? e.target.value : form.to })} />
        </label>
        <label className="text-sm">
          <span className="label">Time (optional)</span>
          <input type="time" className="input min-h-[44px]" value={form.fromTime} onChange={(e) => setForm({ ...form, fromTime: e.target.value })} />
        </label>
        <label className="text-sm">
          <span className="label">Until</span>
          <input type="date" className="input min-h-[44px]" value={form.to} min={form.from} onChange={(e) => setForm({ ...form, to: e.target.value })} />
        </label>
        <label className="text-sm">
          <span className="label">Time (optional)</span>
          <input type="time" className="input min-h-[44px]" value={form.toTime} onChange={(e) => setForm({ ...form, toTime: e.target.value })} />
        </label>
      </div>
      <button className="btn-primary min-h-[44px]" onClick={add}>
        Block this time
      </button>
      {blocks.length ? (
        <ul className="divide-y divide-neutral-100">
          {blocks.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-3 py-2">
              <div>
                <p className="text-sm font-medium">{b.label || "Time off"}</p>
                <p className="text-xs text-neutral-500">{fmtRange(b.startsAt, b.endsAt)}</p>
              </div>
              <button
                className="btn-secondary min-h-[44px]"
                onClick={async () => onDone(await call(`/api/studio/block-offs/${b.id}`, "DELETE"), "Removed")}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function SchedulesSection({
  schedules,
  sessionTypes,
  onDone,
}: {
  schedules: Schedule[];
  sessionTypes: { id: string; name: string }[];
  onDone: (r: { ok: boolean; out: { error?: string } }, msg?: string) => boolean;
}) {
  const [name, setName] = useState("");
  const [copyFrom, setCopyFrom] = useState("");
  const [openId, setOpenId] = useState("");

  return (
    <section className="card p-5 space-y-3">
      <h2 className="font-display text-lg">Shared schedules</h2>
      <p className="text-sm text-neutral-500">
        Set your working hours once and use them for several session types. Changing a shared schedule changes every session that uses it.
      </p>
      {schedules.map((s) => (
        <div key={s.id} className="border border-neutral-200 rounded-lg">
          <button
            className="w-full flex justify-between items-center p-3 min-h-[44px] text-left"
            onClick={() => setOpenId(openId === s.id ? "" : s.id)}
            aria-expanded={openId === s.id}
          >
            <span>
              <span className="font-medium">{s.name}</span>
              <span className="block text-xs text-neutral-500">
                {s.sessionTypeIds.length
                  ? `Used by ${s.sessionTypeIds.map((id) => sessionTypes.find((t) => t.id === id)?.name).filter(Boolean).join(", ")}`
                  : "Not used by any session yet"}
              </span>
            </span>
            <span className="text-neutral-400">{openId === s.id ? "−" : "+"}</span>
          </button>
          {openId === s.id ? (
            <div className="p-3 pt-0 space-y-3">
              <fieldset className="space-y-1">
                <legend className="label">Sessions using this schedule</legend>
                {sessionTypes.map((t) => (
                  <label key={t.id} className="flex items-center gap-2 min-h-[44px] text-sm">
                    <input
                      type="checkbox"
                      checked={s.sessionTypeIds.includes(t.id)}
                      onChange={async (e) => {
                        const ids = e.target.checked ? [...s.sessionTypeIds, t.id] : s.sessionTypeIds.filter((x) => x !== t.id);
                        onDone(await call(`/api/studio/schedules/${s.id}`, "PATCH", { sessionTypeIds: ids }), "Saved");
                      }}
                    />
                    {t.name}
                  </label>
                ))}
              </fieldset>
              <AvailabilityEditor
                value={s.availability}
                onSave={async (json) => onDone(await call(`/api/studio/schedules/${s.id}`, "PATCH", { availability: json }), "Hours saved")}
              />
              <div className="flex flex-wrap gap-2">
                <button
                  className="btn-secondary min-h-[44px]"
                  onClick={async () => {
                    const n = prompt("New name", s.name);
                    if (n) onDone(await call(`/api/studio/schedules/${s.id}`, "PATCH", { name: n }), "Renamed");
                  }}
                >
                  Rename
                </button>
                <button
                  className="btn-danger min-h-[44px]"
                  onClick={async () => {
                    if (!confirm("Delete this schedule? Sessions using it keep a copy of these hours.")) return;
                    onDone(await call(`/api/studio/schedules/${s.id}`, "DELETE"), "Schedule deleted");
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ))}
      <div className="grid sm:grid-cols-3 gap-2 items-end">
        <label className="text-sm">
          <span className="label">New schedule name</span>
          <input className="input min-h-[44px]" value={name} onChange={(e) => setName(e.target.value)} placeholder="Weekday studio hours" />
        </label>
        <label className="text-sm">
          <span className="label">Start from</span>
          <select className="input min-h-[44px]" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
            <option value="">Standard hours</option>
            {sessionTypes.map((t) => (
              <option key={t.id} value={t.id}>
                Hours of {t.name}
              </option>
            ))}
          </select>
        </label>
        <button
          className="btn-primary min-h-[44px]"
          onClick={async () => {
            const r = await call("/api/studio/schedules", "POST", { name, copyFromSessionTypeId: copyFrom || undefined });
            if (onDone(r, "Schedule added")) {
              setName("");
              setOpenId(r.out.schedule?.id ?? "");
            }
          }}
        >
          Add schedule
        </button>
      </div>
    </section>
  );
}

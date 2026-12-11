// Pure studio-app logic: no React Native imports, so it is unit tested under Node.
import type { Booking, DocKind, Inquiry, Invoice, InvoicePayment, Notification, OfflineMethod, PushRegisterBody } from "../api/studio";
import type { Route } from "./nav";
import { dateStamp, money, parseMoney, time } from "../lib/format";

// ---------------------------------------------------------------- dates

const DAY = ["S", "M", "T", "W", "T", "F", "S"];

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/** Local calendar day as YYYY-MM-DD (what the booking route expects). */
export function ymd(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local time as HH:MM, 24-hour (what the booking route expects). */
export function hm(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes());
}

export type StripDay = { key: string; date: Date; letter: string; num: number; today: boolean };

/** The seven days of the week holding `anchor`, Sunday first (US calendars). */
export function weekDays(anchor: Date, now: Date = new Date()): StripDay[] {
  const start = addDays(startOfDay(anchor), -anchor.getDay());
  const todayKey = ymd(now);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(start, i);
    return { key: ymd(date), date, letter: DAY[date.getDay()], num: date.getDate(), today: ymd(date) === todayKey };
  });
}

/** ISO range covering the whole week of `anchor`, for the bookings read. */
export function weekRange(anchor: Date): { from: string; to: string } {
  const days = weekDays(anchor);
  return { from: days[0].date.toISOString(), to: addDays(days[6].date, 1).toISOString() };
}

export function onDay<T extends { startsAt: string }>(rows: T[], dayKey: string): T[] {
  return rows.filter((r) => ymd(new Date(r.startsAt)) === dayKey).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

const LIVE = new Set(["CONFIRMED", "AWAITING_CLIENT", "PENDING"]);

/** Today's and tomorrow's sessions that are still on, soonest first, with a day label. */
export function upNext(bookings: Booking[], now: Date = new Date()): { label: "TODAY" | "TOMORROW"; booking: Booking }[] {
  const today = ymd(now);
  const tomorrow = ymd(addDays(now, 1));
  return bookings
    .filter((b) => LIVE.has(b.status) && new Date(b.endsAt).getTime() > now.getTime())
    .map((b) => ({ b, k: ymd(new Date(b.startsAt)) }))
    .filter((x) => x.k === today || x.k === tomorrow)
    .sort((x, y) => x.b.startsAt.localeCompare(y.b.startsAt))
    .map((x) => ({ label: x.k === today ? ("TODAY" as const) : ("TOMORROW" as const), booking: x.b }));
}

// ---------------------------------------------------------------- labels

export function bookingStatusLabel(status: string): string {
  switch (status) {
    case "PENDING": return "Request";
    case "AWAITING_CLIENT": return "Waiting on client";
    case "CONFIRMED": return "Confirmed";
    case "CANCELLED": return "Cancelled";
    case "WAITLIST": return "Waitlist";
    case "COMPLETED": return "Done";
    default: return status ? status.charAt(0) + status.slice(1).toLowerCase() : "";
  }
}

export function paymentLabel(b: Pick<Booking, "paymentStatus" | "totalCents" | "paidCents">): string {
  if (b.totalCents <= 0) return "No charge";
  if (b.paymentStatus === "PAID" || b.paidCents >= b.totalCents) return "Paid in full";
  if (b.paidCents > 0 || b.paymentStatus === "RETAINER_PAID") return `${money(b.paidCents)} paid · ${money(Math.max(0, b.totalCents - b.paidCents))} due`;
  return `${money(b.totalCents)} unpaid`;
}

/** Overdue is worked out on the phone so it shows even if the read says SENT. */
export function invoiceState(inv: Pick<Invoice, "status" | "dueDate" | "dueCents">, now: Date = new Date()): "draft" | "sent" | "overdue" | "paid" | "cancelled" {
  const s = inv.status.toUpperCase();
  if (s === "PAID") return "paid";
  if (s === "CANCELLED") return "cancelled";
  if (s === "DRAFT") return "draft";
  if (s === "OVERDUE") return "overdue";
  if (inv.dueDate && new Date(inv.dueDate).getTime() < startOfDay(now).getTime() && inv.dueCents > 0) return "overdue";
  return "sent";
}

export type InvoiceFilter = "unpaid" | "paid" | "all";
export function invoiceMatches(inv: Invoice, filter: InvoiceFilter, now: Date = new Date()): boolean {
  const st = invoiceState(inv, now);
  if (filter === "all") return true;
  if (filter === "paid") return st === "paid";
  return st === "draft" || st === "sent" || st === "overdue";
}

export function isBookingRequest(i: Inquiry): boolean {
  return !!i.bookingId || /book/i.test(i.kind);
}

// ---------------------------------------------------------------- push taps

/** Turn a notification's web link (from src/lib/notify.ts callers) into a place in the app. */
export function hrefToRoute(href: string | null | undefined): Route | null {
  if (!href) return null;
  const path = href.replace(/^https?:\/\/[^/]+/i, "").split(/[?#]/)[0].replace(/\/+$/, "");
  const m = (re: RegExp) => path.match(re);
  let x: RegExpMatchArray | null;
  if ((x = m(/^\/studio\/invoices\/([^/]+)$/))) return { name: "InvoiceDetail", params: { id: decodeURIComponent(x[1]) } };
  if (/^\/studio\/(invoices|reports|payments)(\/|$)/.test(path)) return { name: "Tabs", params: { screen: "Money" } };
  if (/^\/studio\/(calendar|sessions|availability|bookings)(\/|$)/.test(path)) return { name: "Tabs", params: { screen: "Bookings" } };
  if (/^\/studio\/inbox(\/|$)/.test(path)) return { name: "Tabs", params: { screen: "Inbox" } };
  if ((x = m(/^\/studio\/contracts\/([^/]+)$/))) return { name: "DocumentDetail", params: { kind: "contract", id: decodeURIComponent(x[1]) } };
  if ((x = m(/^\/studio\/questionnaires\/([^/]+)$/))) return { name: "DocumentDetail", params: { kind: "questionnaire", id: decodeURIComponent(x[1]) } };
  if ((x = m(/^\/studio\/quotes\/([^/]+)$/))) return { name: "DocumentDetail", params: { kind: "quote", id: decodeURIComponent(x[1]) } };
  if (/^\/studio\/contracts(\/|$)/.test(path)) return { name: "Documents", params: { kind: "contract" } };
  if (/^\/studio\/questionnaires(\/|$)/.test(path)) return { name: "Documents", params: { kind: "questionnaire" } };
  if (/^\/studio\/quotes(\/|$)/.test(path)) return { name: "Documents", params: { kind: "quote" } };
  if ((x = m(/^\/studio\/projects\/([^/]+)$/))) return { name: "ProjectDetail", params: { id: decodeURIComponent(x[1]) } };
  if (/^\/studio\/projects(\/|$)/.test(path)) return { name: "Projects" };
  if ((x = m(/^\/studio\/contacts\/([^/]+)$/))) return { name: "ContactDetail", params: { id: decodeURIComponent(x[1]) } };
  if (/^\/studio\/contacts(\/|$)/.test(path)) return { name: "Contacts" };
  return null;
}

// ---------------------------------------------------------------- needs you

export type NeedsItem = { key: string; title: string; sub: string; route: Route | null; notificationId?: string };

/**
 * The Home "Needs you" list: booking requests waiting for a yes or no, then
 * overdue invoices, then unread alerts from the bell feed. Each source may be
 * missing (a read not deployed yet), which just leaves its rows out.
 */
export function buildNeedsYou(src: { notifications?: Notification[] | null; inquiries?: Inquiry[] | null; invoices?: Invoice[] | null; now?: Date }, max = 8): NeedsItem[] {
  const now = src.now ?? new Date();
  const out: NeedsItem[] = [];
  for (const q of src.inquiries ?? []) {
    if (isBookingRequest(q)) {
      out.push({ key: `inq-${q.id}`, title: `Booking request from ${q.name || q.email || "a client"}`, sub: q.message ? q.message.slice(0, 80) : "Accept or decline", route: { name: "InquiryDetail", params: { inquiry: q } } });
    } else {
      out.push({ key: `inq-${q.id}`, title: `New inquiry from ${q.name || q.email || "someone"}`, sub: q.message ? q.message.slice(0, 80) : "Reply to them", route: { name: "InquiryDetail", params: { inquiry: q } } });
    }
  }
  for (const inv of src.invoices ?? []) {
    if (invoiceState(inv, now) !== "overdue") continue;
    out.push({
      key: `inv-${inv.id}`,
      title: `Invoice ${inv.number} is overdue`,
      sub: `${inv.clientName || "Client"} · ${money(inv.dueCents)} due${inv.dueDate ? ` since ${dateStamp(inv.dueDate)}` : ""}`,
      route: { name: "InvoiceDetail", params: { id: inv.id, invoice: inv } },
    });
  }
  for (const n of src.notifications ?? []) {
    if (n.read) continue;
    out.push({ key: `n-${n.id}`, title: n.title, sub: n.body, route: hrefToRoute(n.href), notificationId: n.id });
  }
  return out.slice(0, max);
}

// ---------------------------------------------------------------- forms

/**
 * What recording a payment by hand will settle, the way the server does it
 * (POST /api/v1/studio/invoices/{id}/payments): the chosen open instalment,
 * else the next open one, else the whole balance when there is no schedule.
 */
export function paymentToRecord(d: { payments: InvoicePayment[]; dueCents: number }, installmentId?: string | null): { label: string; cents: number; installmentId?: string } | null {
  const open = d.payments.filter((p) => !p.paidAt);
  if (d.payments.length) {
    const pick = (installmentId ? open.find((p) => p.id === installmentId) : null) ?? open[0];
    return pick ? { label: pick.label || "Payment", cents: pick.amountCents, installmentId: pick.id } : null;
  }
  return d.dueCents > 0 ? { label: "Full balance", cents: d.dueCents } : null;
}

export const METHOD_LABEL: Record<OfflineMethod, string> = { cash: "Cash", check: "Check", bank_transfer: "Bank transfer", other: "Other" };

/** "Paid by check" for a payment row; card payments come from the processor. */
export function paidByLabel(method: string): string {
  const m = (method || "").toLowerCase();
  if (m in METHOD_LABEL) return `Paid by ${METHOD_LABEL[m as OfflineMethod].toLowerCase()}`;
  if (/card|stripe|square|paypal|online|terminal/.test(m)) return "Paid by card";
  return "Paid";
}

/** The private note saved on the client after a payment recorded by hand. */
export function cashNote(invoiceNumber: string, cents: number, note: string, now: Date = new Date(), method: OfflineMethod = "cash"): string {
  const how = method === "other" ? "Payment" : `${METHOD_LABEL[method]} payment`;
  return `${how} of ${money(cents)} received for invoice ${invoiceNumber} on ${dateStamp(now)}.${note.trim() ? ` ${note.trim()}` : ""}`;
}

/** Project notes are one text on the server; show it as entries. */
export function notesList(notes: string[] | string | null | undefined): string[] {
  if (Array.isArray(notes)) return notes.map((n) => String(n).trim()).filter(Boolean);
  return (notes ?? "").split(/\n\s*\n/).map((n) => n.trim()).filter(Boolean);
}

/** Add a dated note to the end of a project's notes text. */
export function appendNote(notes: string[] | string | null | undefined, text: string, now: Date = new Date()): string {
  const entry = `${dateStamp(now)}: ${text.trim()}`;
  return [...notesList(notes), entry].join("\n\n");
}

/** "Sat, DEC 12 · 10:00 AM" style line for a session. */
export function sessionLine(b: Pick<Booking, "startsAt" | "endsAt">): string {
  return `${dateStamp(b.startsAt)} · ${time(b.startsAt)} to ${time(b.endsAt)}`;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Read "2:30 pm", "2pm", "14:30" or "9" as 24-hour "HH:MM"; null when it isn't a time. */
export function parseTimeInput(input: string): string | null {
  const t = input.trim().toLowerCase().replace(/\./g, "").replace(/\s+/g, " ");
  const m = t.match(/^(\d{1,2})(?::?(\d{2}))?\s*(am|pm|a|p)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const ap = m[3];
  if (min > 59) return null;
  if (ap) {
    if (h < 1 || h > 12) return null;
    if (ap.startsWith("p") && h !== 12) h += 12;
    if (ap.startsWith("a") && h === 12) h = 0;
  } else if (h > 23) return null;
  return `${pad(h)}:${pad(min)}`;
}

/** "14:30" -> "2:30 PM" for showing the time back. */
export function timeLabel(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${pad(m)} ${h >= 12 ? "PM" : "AM"}`;
}

/** Validate the new booking form; returns field errors (empty when fine). */
export function checkNewBooking(f: { clientName: string; clientEmail: string; title: string; date: string; time: string; duration: string; price: string; awaitingClient: boolean; hasContact: boolean }): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.hasContact && !f.clientName.trim()) e.clientName = "Add the client's name";
  if (!f.hasContact && f.clientEmail.trim() && !EMAIL_RE.test(f.clientEmail.trim())) e.clientEmail = "That email doesn't look right";
  if (!f.hasContact && f.awaitingClient && !f.clientEmail.trim()) e.clientEmail = "The client needs an email to finish their booking";
  if (!f.title.trim()) e.title = "Name the session, like Family session";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date) || isNaN(new Date(`${f.date}T00:00:00`).getTime())) e.date = "Pick a day";
  if (!parseTimeInput(f.time)) e.time = "Enter a start time, like 2:30 PM";
  const d = Number(f.duration);
  if (!Number.isFinite(d) || d < 5 || d > 24 * 60) e.duration = "Minutes, from 5 to 1440";
  if (f.price.trim() && parseMoney(f.price) === null) e.price = "Enter an amount, like 250.00";
  return e;
}

// ---------------------------------------------------------------- push

/**
 * The body for POST /api/push/devices, matching parseRegister in src/lib/push.ts:
 * iOS sends the hex APNs device token, Android the FCM registration token.
 */
export function pushRegisterBody(os: string, token: unknown, opts: { appId: string; sandbox: boolean; label?: string }): PushRegisterBody | { error: string } {
  const raw = typeof token === "string" ? token.trim() : "";
  if (os === "ios") {
    const hex = raw.replace(/[<>\s]/g, "");
    if (!/^[0-9a-fA-F]{64,200}$/.test(hex)) return { error: "The phone gave an Apple alert key Pixora can't use." };
    return { platform: "IOS", token: hex.toLowerCase(), label: opts.label || "Pixora Studio on iPhone", appId: opts.appId, sandbox: opts.sandbox };
  }
  if (os === "android") {
    if (!/^[A-Za-z0-9_:\-]{20,400}$/.test(raw)) return { error: "The phone gave an Android alert key Pixora can't use." };
    return { platform: "ANDROID", token: raw, label: opts.label || "Pixora Studio on Android", appId: opts.appId, sandbox: false };
  }
  return { error: "Alerts work on iPhone and Android phones." };
}

/** Where a tapped alert wants to go: the server puts href in data (Android) or at the top of the APNs payload (iOS). */
export function hrefFromNotification(n: { request?: { content?: { data?: Record<string, unknown> | null }; trigger?: unknown } } | null | undefined): string | null {
  if (!n?.request) return null;
  const data = n.request.content?.data ?? {};
  if (typeof data.href === "string") return data.href;
  const body = data.body as Record<string, unknown> | undefined;
  if (body && typeof body === "object" && typeof body.href === "string") return body.href;
  const trig = n.request.trigger as { payload?: Record<string, unknown>; remoteMessage?: { data?: Record<string, unknown> } } | null | undefined;
  if (trig && typeof trig === "object") {
    if (trig.payload && typeof trig.payload.href === "string") return trig.payload.href;
    if (trig.remoteMessage?.data && typeof trig.remoteMessage.data.href === "string") return trig.remoteMessage.data.href;
  }
  return null;
}

// ---------------------------------------------------------------- paperwork

export const KIND_LABEL: Record<DocKind, { one: string; many: string }> = {
  contract: { one: "contract", many: "Contracts" },
  quote: { one: "quote", many: "Quotes" },
  questionnaire: { one: "questionnaire", many: "Questionnaires" },
};

export function docStatusLabel(status: string): string {
  const s = status.toUpperCase();
  const map: Record<string, string> = {
    DRAFT: "Draft", SENT: "Sent", VIEWED: "Opened", SIGNED: "Signed", COMPLETED: "Completed", ACCEPTED: "Accepted",
    DECLINED: "Declined", CANCELLED: "Cancelled", EXPIRED: "Expired", ACTIVE: "Ready to send", ARCHIVED: "Archived",
  };
  return map[s] ?? (status ? status.charAt(0).toUpperCase() + status.slice(1).toLowerCase() : "");
}

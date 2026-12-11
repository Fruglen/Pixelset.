import { NextResponse } from "next/server";
import { getCurrentSession, getCurrentUser } from "./auth";
import { absoluteUrl } from "./mailer";
import { invoiceEffectiveStatus, parseItems } from "./studio";
import { invoiceMoney as storedInvoiceMoney } from "./invoices";
import { zonedTimeToUtc } from "./utils";

// Studio build 2026-12-11 (D06-D11): shared pieces of the Studio Manager
// phone API under /api/v1/studio. Every call is signed in the same way as the
// web dashboard: the browser cookie, or the phone app's bearer token from
// /api/v1/auth/sign-in. Team logins see the studio owner's data with their own
// role, exactly as on the web.

export type StudioUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

export async function studioApiContext(): Promise<{ user: StudioUser; role: string } | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  const session = await getCurrentSession();
  return { user, role: session?.role ?? "OWNER" };
}

export function apiUnauthorized() {
  return NextResponse.json(
    { error: "Please sign in again." },
    { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="pixora", error="invalid_token"' } }
  );
}

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Today's date (YYYY-MM-DD) on the photographer's wall clock. */
export function todayIn(timeZone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** UTC instants for the start of `from` and the end of `to` (inclusive days) in the zone. */
export function dayRange(from: string, to: string, timeZone: string): { start: Date; end: Date } {
  const start = zonedTimeToUtc(from, "00:00:00", timeZone);
  const next = new Date(`${to}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const end = zonedTimeToUtc(next.toISOString().slice(0, 10), "00:00:00", timeZone);
  return { start, end };
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

/** A page of rows plus the cursor for the next page (the last row's id), cuid order is not time order so we page by createdAt then id. */
export function pageSize(raw: string | null, fallback = 30, max = 100): number {
  const n = Math.round(Number(raw));
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : fallback;
}

// ------------------------------------------------------------ serializers

type ContactLite = { id: string; name: string; email: string; phone?: string } | null | undefined;

export function contactOut(c: ContactLite) {
  return c ? { id: c.id, name: c.name, email: c.email, phone: c.phone ?? "" } : null;
}

export function bookingOut(b: {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  status: string;
  approvalState: string;
  paymentStatus: string;
  totalCents: number;
  paidCents: number;
  meetingLink: string;
  callPhone: string;
  notes: string;
  contact?: ContactLite;
  sessionType?: { id: string; name: string; locationType: string; location: string } | null;
}) {
  return {
    id: b.id,
    title: b.title,
    startsAt: b.startsAt.toISOString(),
    endsAt: b.endsAt.toISOString(),
    status: b.status,
    needsApproval: b.approvalState === "REQUESTED",
    paymentStatus: b.paymentStatus,
    totalCents: b.totalCents,
    paidCents: b.paidCents,
    meetingLink: b.meetingLink,
    callPhone: b.callPhone,
    where: b.sessionType ? (b.sessionType.locationType === "IN_PERSON" ? b.sessionType.location : b.sessionType.locationType) : "",
    sessionType: b.sessionType ? { id: b.sessionType.id, name: b.sessionType.name } : null,
    contact: contactOut(b.contact),
    notes: b.notes,
  };
}

export interface InvoiceLike {
  id: string;
  number: string;
  title: string;
  status: string;
  issueDate: Date;
  dueDate: Date | null;
  items: string;
  taxRate: number;
  taxLines?: string; // one row per tax rate (Dec 11 invoices build)
  currency?: string;
  discountType: string;
  discountValue: number;
  tipCents: number;
  token: string;
  paidAt: Date | null;
  installments: { id: string; label: string; dueDate: Date; amountCents: number; paidAt: Date | null; paymentMethod: string; order: number }[];
  contact?: ContactLite;
}

/** Totals and what is still owed, the same way the dashboard counts them. */
export function invoiceMoney(inv: InvoiceLike) {
  // Same maths as the dashboard: several tax rates and the invoice's own currency.
  const totals = storedInvoiceMoney({ items: inv.items, taxRate: inv.taxRate, taxLines: inv.taxLines ?? "", discountType: inv.discountType, discountValue: inv.discountValue, tipCents: inv.tipCents, currency: inv.currency || "USD" });
  // The invoice's own due date counts too, so one with no payment schedule also turns overdue.
  const status = invoiceEffectiveStatus(inv.status, inv.installments, inv.dueDate);
  let balanceCents = 0;
  if (status !== "PAID" && status !== "CANCELLED" && status !== "DRAFT") {
    balanceCents = inv.installments.length ? inv.installments.filter((i) => !i.paidAt).reduce((n, i) => n + i.amountCents, 0) : totals.total;
  }
  return { totals, status, balanceCents, currency: totals.currency };
}

export function invoiceOut(inv: InvoiceLike, detail = false) {
  const { totals, status, balanceCents, currency } = invoiceMoney(inv);
  return {
    id: inv.id,
    number: inv.number,
    title: inv.title,
    status,
    issueDate: inv.issueDate.toISOString(),
    dueDate: inv.dueDate ? inv.dueDate.toISOString() : null,
    currency,
    totalCents: totals.total,
    balanceCents,
    contact: contactOut(inv.contact),
    payUrl: inv.status === "DRAFT" ? "" : absoluteUrl(`/pay/${inv.token}`),
    ...(detail
      ? {
          subtotalCents: totals.subtotal,
          discountCents: totals.discount,
          taxCents: totals.tax,
          taxes: totals.taxes,
          tipCents: totals.tip,
          items: parseItems(inv.items),
          payments: [...inv.installments]
            .sort((a, b) => a.order - b.order)
            .map((i) => ({ id: i.id, label: i.label, dueDate: i.dueDate.toISOString(), amountCents: i.amountCents, paidAt: i.paidAt ? i.paidAt.toISOString() : null, method: i.paymentMethod })),
        }
      : {}),
  };
}

/** Ways a payment can be recorded by hand in the app. Card payments come in through the processor, never by hand. */
export const OFFLINE_METHODS = ["cash", "check", "bank_transfer", "other"] as const;
export type OfflineMethod = (typeof OFFLINE_METHODS)[number];
export const OFFLINE_METHOD_LABELS: Record<OfflineMethod, string> = {
  cash: "Cash",
  check: "Check",
  bank_transfer: "Bank transfer",
  other: "Other",
};

/** The longest stretch the calendar call returns at once. */
export const MAX_CALENDAR_DAYS = 62;

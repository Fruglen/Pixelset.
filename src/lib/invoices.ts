import { db } from "./db";
import { fmtMoney, logStudioMessage, parseItems } from "./studio";
import { renderTemplate } from "./emails";
import { absoluteUrl, deliveryNote, mailDeliveryConfigured, sendMail } from "./mailer";
import { notify } from "./notify";
import { dateInZone, formatDate, tzOffsetMinutes, zonedTimeToUtc } from "./utils";
import {
  cleanCurrency,
  invoiceHeaderLines,
  invoiceTotals,
  offsetLabel,
  parseFieldValues,
  parseOffsets,
  parseStudioFields,
  parseTaxLines,
  reminderDue,
  taxLabel,
  termsDueDay,
  type InvoiceTotals,
} from "./invoice-math";

// Invoice flows that touch the database: totals for a stored invoice, sending
// (now or on a schedule), reminders around each due date, and receipts.
// Emails go through sendMail(), which only delivers when RESEND_API_KEY is
// set; every send is logged to the Studio inbox with what really happened.

export interface StoredInvoiceMoney {
  items: string;
  taxRate: number;
  taxLines: string;
  discountType: string;
  discountValue: number;
  tipCents: number;
  currency: string;
}

/** Totals for an invoice row, with one line per tax rate. */
export function invoiceMoney(inv: StoredInvoiceMoney, includeTip = true): InvoiceTotals & { currency: string } {
  const t = invoiceTotals({
    items: parseItems(inv.items),
    taxLines: parseTaxLines(inv.taxLines, inv.taxRate),
    discountType: inv.discountType,
    discountValue: inv.discountValue,
    tipCents: includeTip ? inv.tipCents : 0,
  });
  return { ...t, currency: cleanCurrency(inv.currency) };
}

/** Plain text money summary for emails: subtotal, discount, each tax, total. */
export function moneyLines(t: InvoiceTotals & { currency: string }): string {
  const rows: string[] = [`Subtotal: ${fmtMoney(t.subtotal, t.currency)}`];
  if (t.discount > 0) rows.push(`Discount: -${fmtMoney(t.discount, t.currency)}`);
  for (const x of t.taxes) rows.push(`${taxLabel(x)}: ${fmtMoney(x.cents, t.currency)}`);
  if (t.tip > 0) rows.push(`Tip: ${fmtMoney(t.tip, t.currency)}`);
  rows.push(`Total: ${fmtMoney(t.total, t.currency)}`);
  return rows.join("\n");
}

export async function studioZone(userId: string): Promise<string> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { timezone: true } });
  return u?.timezone || "America/Chicago";
}

/**
 * A due day (YYYY-MM-DD) as it is stored: the end of that day on the server
 * clock, the same way every other due date in the app is stored and shown.
 */
export function dueDateFromDay(day: string): Date | null {
  const d = new Date(`${day}T23:59:59`);
  return isNaN(d.getTime()) ? null : d;
}

/** The calendar day of a stored due date (the reverse of dueDateFromDay). */
export function storedDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** An instant as the "YYYY-MM-DDTHH:MM" a date and time box shows in the zone. */
export function toZonedInput(at: Date, zone: string): string {
  const shifted = new Date(at.getTime() + tzOffsetMinutes(at, zone) * 60000);
  return shifted.toISOString().slice(0, 16);
}

export function zonedLabel(at: Date, zone: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(at);
  } catch {
    return at.toISOString();
  }
}

export interface DeliveryState {
  /** Emails really reach clients (RESEND_API_KEY and a sender address are set). */
  emailConnected: boolean;
  /** The timer that sends on time is connected (CRON_SECRET is set). */
  schedulerConnected: boolean;
}

export async function deliveryState(userId: string): Promise<DeliveryState> {
  return { emailConnected: await mailDeliveryConfigured(userId), schedulerConnected: Boolean(process.env.CRON_SECRET) };
}

async function businessNameFor(userId: string): Promise<string> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { businessName: true, name: true } });
  return u?.businessName || u?.name || "Your photographer";
}

/** The studio's header lines (tax ID, PO number and so on) for one invoice. */
export async function headerLinesFor(invoice: { userId: string; headerFields: string }): Promise<{ label: string; value: string }[]> {
  const profile = await db.studioProfile.findUnique({ where: { userId: invoice.userId }, select: { invoiceFieldsJson: true, taxId: true } });
  return invoiceHeaderLines(parseStudioFields(profile?.invoiceFieldsJson), parseFieldValues(invoice.headerFields), profile?.taxId ?? "");
}

// ---------------------------------------------------------------- send

export type SendResult = { ok: true; note: string; delivered: boolean } | { error: string };

/**
 * Send a draft invoice: it becomes payable, the due date is worked out from
 * its payment terms, and the client gets the email with the payment link.
 */
export async function sendInvoice(invoiceId: string, opts: { scheduled?: boolean } = {}): Promise<SendResult> {
  const invoice = await db.invoice.findUnique({ where: { id: invoiceId }, include: { contact: true, user: true } });
  if (!invoice) return { error: "Invoice not found" };
  if (invoice.status !== "DRAFT") return { error: "This invoice was already sent." };
  const zone = invoice.user.timezone || "America/Chicago";
  const now = new Date();
  const dueDay = termsDueDay(invoice.paymentTerms, dateInZone(now, zone));
  const dueDate = (dueDay ? dueDateFromDay(dueDay) : null) ?? invoice.dueDate;
  await db.invoice.update({
    where: { id: invoice.id },
    data: { status: "SENT", sentAt: now, issueDate: now, scheduledSendAt: null, dueDate, remindersSent: "[]" },
  });

  const t = invoiceMoney(invoice, false);
  const lines = await headerLinesFor(invoice);
  const businessName = invoice.user.businessName || invoice.user.name;
  const tpl = await renderTemplate(invoice.userId, "INVOICE_SENT", {
    client_name: invoice.contact?.name || "there",
    invoice_number: invoice.number,
    invoice_title: invoice.title ? ` (${invoice.title})` : "",
    invoice_amount: fmtMoney(t.total, t.currency),
    payment_link: absoluteUrl(`/pay/${invoice.token}`),
    due_date: dueDate ? `\nDue date: ${dueDate.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}\n` : "",
    business_name: businessName,
  });
  // The amounts and the studio's business numbers always go in, whatever the
  // photographer's own wording of the template says.
  const extra = [moneyLines(t), ...lines.map((l) => `${l.label}: ${l.value}`)].join("\n");
  const to = invoice.contact?.email ?? "";
  const mail = await sendMail({ userId: invoice.userId, to, subject: tpl.subject, text: `${tpl.body}\n\n${extra}` });
  const note = to ? deliveryNote(mail) : "No client email on this invoice, so nothing was emailed. Share the payment link yourself.";
  await logStudioMessage(invoice.userId, {
    kind: "EMAIL",
    email: to,
    name: invoice.contact?.name ?? "",
    subject: `Invoice ${invoice.number} sent${opts.scheduled ? " (scheduled)" : ""}`,
    body: `Invoice ${invoice.number} for ${fmtMoney(t.total, t.currency)} was ${opts.scheduled ? "sent at the time you scheduled" : "sent"} to ${invoice.contact?.name || "the client"} with a payment link (/pay/${invoice.token}).`,
    meta: [to ? `To ${to}` : "", note].filter(Boolean).join(" · "),
  });
  if (opts.scheduled) {
    await notify(invoice.userId, "SYSTEM", `Invoice ${invoice.number} was sent on schedule`, note, `/studio/invoices/${invoice.id}`).catch(() => undefined);
  }
  return { ok: true, note, delivered: mail.sent };
}

/** Send every draft whose scheduled time has come. Runs from the cron route and when Studio is opened. */
export async function runScheduledInvoiceSends(userId: string): Promise<number> {
  const due = await db.invoice.findMany({
    where: { userId, status: "DRAFT", scheduledSendAt: { lte: new Date() } },
    include: { contact: true },
    take: 50,
  });
  let sent = 0;
  for (const inv of due) {
    if (!inv.contact?.email) {
      // Nobody to send it to: keep it a draft and say so, instead of calling it sent.
      await db.invoice.update({ where: { id: inv.id }, data: { scheduledSendAt: null } });
      await notify(userId, "SYSTEM", `Invoice ${inv.number} was not sent`, "Its scheduled time came but the client has no email address. Add one and send it again.", `/studio/invoices/${inv.id}`).catch(() => undefined);
      await logStudioMessage(userId, { kind: "EMAIL", subject: `Invoice ${inv.number} was not sent`, body: "The scheduled send was skipped because the client has no email address. The invoice is still a draft.", meta: "Scheduled send skipped" });
      continue;
    }
    const out = await sendInvoice(inv.id, { scheduled: true });
    if ("ok" in out) sent++;
  }
  return sent;
}

// ---------------------------------------------------------------- reminders

/** Reminders for a due day go out at 9 in the morning, studio time. */
export function reminderMoment(dueDate: Date, zone: string): number {
  return zonedTimeToUtc(storedDay(dueDate), "09:00:00", zone).getTime();
}

function duePhrase(offset: number, dueDate: Date): string {
  const day = formatDate(dueDate);
  if (offset < 0) return ` (due in ${-offset} day${offset === -1 ? "" : "s"}, on ${day})`;
  if (offset === 0) return " (due today)";
  return ` (it was due on ${day}, ${offset} day${offset === 1 ? "" : "s"} ago)`;
}

/**
 * Reminder emails before, on and after each due date. An invoice with a
 * payment schedule is reminded payment by payment (each unpaid payment has
 * its own due date and its own record of what was sent); an invoice without
 * one is reminded on its single due date.
 */
export async function runInvoiceReminders(userId: string, nowMs = Date.now()): Promise<number> {
  const invoices = await db.invoice.findMany({
    where: { userId, status: "SENT" },
    include: { contact: true, installments: { orderBy: { order: "asc" } } },
  });
  if (invoices.length === 0) return 0;
  const zone = await studioZone(userId);
  const business = await businessNameFor(userId);
  let sent = 0;
  for (const inv of invoices) {
    if (!inv.contact?.email) continue;
    const schedule = parseOffsets(inv.reminderSchedule);
    if (schedule.length === 0) continue;
    const sentAt = (inv.sentAt ?? inv.createdAt).getTime();
    const currency = cleanCurrency(inv.currency);
    const targets: { id: string | null; label: string; dueDate: Date; amountCents: number; done: number[] }[] = [];
    if (inv.installments.length > 0) {
      for (const i of inv.installments) {
        if (i.paidAt) continue;
        targets.push({ id: i.id, label: i.label || `Payment ${i.order + 1}`, dueDate: i.dueDate, amountCents: i.amountCents, done: parseOffsets(i.remindersSent) });
      }
    } else if (inv.dueDate) {
      targets.push({ id: null, label: "", dueDate: inv.dueDate, amountCents: invoiceMoney(inv, false).total, done: parseOffsets(inv.remindersSent) });
    }
    for (const target of targets) {
      const hit = reminderDue({ schedule, done: target.done, dueAt: reminderMoment(target.dueDate, zone), sentAt, now: nowMs });
      if (!hit) continue;
      const tpl = await renderTemplate(userId, "INVOICE_REMINDER", {
        client_name: inv.contact.name,
        invoice_number: target.label ? `${inv.number}, ${target.label}` : inv.number,
        invoice_amount: fmtMoney(target.amountCents, currency),
        due_phrase: duePhrase(hit.offset, target.dueDate),
        payment_link: absoluteUrl(`/pay/${inv.token}`),
        business_name: business,
      });
      // Mark first, so a slow or failing mail call can never send the same reminder twice.
      if (target.id) await db.invoiceInstallment.update({ where: { id: target.id }, data: { remindersSent: JSON.stringify(hit.markDone) } });
      else await db.invoice.update({ where: { id: inv.id }, data: { remindersSent: JSON.stringify(hit.markDone) } });
      const mail = await sendMail({ userId, to: inv.contact.email, subject: tpl.subject, text: tpl.body });
      await logStudioMessage(userId, {
        kind: "EMAIL",
        name: inv.contact.name,
        email: inv.contact.email,
        subject: tpl.subject,
        body: tpl.body,
        meta: `Invoice reminder, ${offsetLabel(hit.offset).toLowerCase()}${target.label ? ` (${target.label})` : ""} · ${deliveryNote(mail)}`,
      });
      sent++;
    }
  }
  return sent;
}

// ---------------------------------------------------------------- receipt

/** Email the client a receipt for a payment on an invoice, with the tax shown. */
export async function sendInvoiceReceipt(invoiceId: string, paid: { label: string; amountCents: number; tipCents: number; method: string }): Promise<string> {
  const invoice = await db.invoice.findUnique({ where: { id: invoiceId }, include: { contact: true, user: true, installments: true } });
  if (!invoice || !invoice.contact?.email) return "No client email on file";
  const t = invoiceMoney(invoice, false);
  const lines = await headerLinesFor(invoice);
  const businessName = invoice.user.businessName || invoice.user.name;
  const left = invoice.installments.filter((i) => !i.paidAt).reduce((s, i) => s + i.amountCents, 0);
  const tpl = await renderTemplate(invoice.userId, "INVOICE_RECEIPT", {
    client_name: invoice.contact.name || "there",
    invoice_number: invoice.number,
    amount_paid: fmtMoney(paid.amountCents + paid.tipCents, t.currency),
    payment_label: paid.label,
    payment_method: paid.method,
    paid_date: formatDate(new Date()),
    money_summary: moneyLines(t),
    balance_left: invoice.status === "PAID" || left === 0 ? "This invoice is now paid in full." : `Still to pay: ${fmtMoney(left, t.currency)}.`,
    business_details: lines.map((l) => `${l.label}: ${l.value}`).join("\n"),
    receipt_link: absoluteUrl(`/pay/${invoice.token}/receipt`),
    business_name: businessName,
  });
  const body = tpl.body.replace(/\n{3,}/g, "\n\n");
  const mail = await sendMail({ userId: invoice.userId, to: invoice.contact.email, subject: tpl.subject, text: body });
  const note = deliveryNote(mail);
  await logStudioMessage(invoice.userId, { kind: "EMAIL", name: invoice.contact.name, email: invoice.contact.email, subject: tpl.subject, body, meta: `Payment receipt · ${note}` });
  return note;
}

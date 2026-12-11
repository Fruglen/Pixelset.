import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { logStudioMessage, parseItems } from "@/lib/studio";
import { permissionError } from "@/lib/team";
import { absoluteUrl } from "@/lib/mailer";
import { cleanCurrency, cleanTaxLines, cleanTerms, isInvoiceCurrency, parseFieldValues, splitLocalDateTime, termsDueDay, totalTaxRate } from "@/lib/invoice-math";
import { dueDateFromDay, invoiceMoney, sendInvoice, zonedLabel } from "@/lib/invoices";
import { dateInZone, zonedTimeToUtc } from "@/lib/utils";

async function own(id: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  const invoice = await db.invoice.findFirst({
    where: { id, userId: user.id },
    include: { contact: true, installments: { orderBy: { order: "asc" } } },
  });
  return invoice ? { user, invoice } : null;
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await own(params.id);
  if (!ctx) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { invoice } = ctx;
  const body = await req.json();
  const data: Record<string, unknown> = {};

  if (typeof body.title === "string") data.title = body.title.trim();
  if (typeof body.notes === "string") data.notes = body.notes;
  // Night build follow-up: featured photo shown at the top of the pay page.
  if (typeof body.featuredPhotoUrl === "string") data.featuredPhotoUrl = body.featuredPhotoUrl.trim().slice(0, 1000);
  // Phase 5B: template + per invoice reminder schedule (days relative to the due date)
  if (["CLASSIC", "MODERN", "MINIMAL"].includes(body.template)) data.template = body.template;
  if (Array.isArray(body.reminderSchedule)) {
    const offsets = Array.from(
      new Set(body.reminderSchedule.map((n: unknown) => Math.round(Number(n))).filter((n: number) => Number.isFinite(n) && n >= -60 && n <= 120))
    ).sort((a, b) => (a as number) - (b as number));
    if (offsets.length > 8) return NextResponse.json({ error: "Up to 8 reminders per invoice." }, { status: 400 });
    data.reminderSchedule = JSON.stringify(offsets);
  }
  if (Array.isArray(body.items)) data.items = JSON.stringify(parseItems(JSON.stringify(body.items)));
  // Tax: a list of named rates (taxRate keeps their sum so every total in the
  // app agrees). A plain taxRate with no list is still accepted.
  if (Array.isArray(body.taxLines)) {
    const lines = cleanTaxLines(body.taxLines);
    if (totalTaxRate(lines) > 100) return NextResponse.json({ error: "The tax rates add up to more than 100%." }, { status: 400 });
    data.taxLines = JSON.stringify(lines);
    data.taxRate = totalTaxRate(lines);
  } else if (body.taxRate !== undefined) {
    const r = Number(body.taxRate);
    if (!isNaN(r) && r >= 0 && r <= 100) {
      data.taxRate = r;
      data.taxLines = "[]";
    }
  }
  // Currency: fixed once money has been taken, so a paid amount never changes meaning.
  if (body.currency !== undefined && cleanCurrency(body.currency) !== cleanCurrency(invoice.currency)) {
    if (!isInvoiceCurrency(body.currency)) return NextResponse.json({ error: "Choose one of the listed currencies." }, { status: 400 });
    const moneyIn = invoice.status === "PAID" || invoice.installments.some((i) => i.paidAt) || invoice.creditCents > 0;
    if (moneyIn) return NextResponse.json({ error: "A payment was already made on this invoice, so its currency can't change." }, { status: 400 });
    data.currency = cleanCurrency(body.currency);
  }
  // Payment terms: "" = a set due date, otherwise the due date is counted from the day it is sent.
  const zone = ctx.user.timezone || "America/Chicago";
  if (body.paymentTerms !== undefined) {
    const terms = cleanTerms(body.paymentTerms);
    data.paymentTerms = terms;
    if (terms && invoice.status === "DRAFT") {
      const day = termsDueDay(terms, dateInZone(new Date(), zone));
      if (day) data.dueDate = dueDateFromDay(day);
    }
  }
  // This invoice's own values for the studio's header fields (PO number and so on).
  if (body.headerFields && typeof body.headerFields === "object" && !Array.isArray(body.headerFields)) {
    data.headerFields = JSON.stringify(parseFieldValues(JSON.stringify(body.headerFields)));
  }
  if (["NONE", "PERCENT", "FIXED"].includes(body.discountType)) data.discountType = body.discountType;
  if (body.discountValue !== undefined) data.discountValue = Math.max(0, Math.round(Number(body.discountValue) || 0));
  if (body.tipCents !== undefined) data.tipCents = Math.max(0, Math.round(Number(body.tipCents) || 0));
  if (body.dueDate !== undefined && !(data.paymentTerms && invoice.status === "DRAFT")) {
    data.dueDate = body.dueDate ? dueDateFromDay(String(body.dueDate)) : null;
  }
  // A new due date starts its reminders over.
  if (data.dueDate !== undefined && (data.dueDate as Date | null)?.getTime() !== invoice.dueDate?.getTime()) data.remindersSent = "[]";
  if (body.contactId !== undefined) {
    if (!body.contactId) data.contactId = null;
    else {
      const c = await db.contact.findFirst({ where: { id: body.contactId, userId: ctx.user.id } });
      if (c) data.contactId = c.id;
    }
  }

  // Replace the payment schedule (up to 12 instalments). Paid instalments keep their paidAt.
  if (Array.isArray(body.installments)) {
    if (body.installments.length > 12) {
      return NextResponse.json({ error: "A payment schedule can have at most 12 instalments." }, { status: 400 });
    }
    const paidByOrder = new Map(invoice.installments.filter((i) => i.paidAt).map((i) => [i.order, i]));
    await db.invoiceInstallment.deleteMany({ where: { invoiceId: invoice.id } });
    let order = 0;
    for (const inst of body.installments) {
      const due = inst.dueDate ? new Date(`${inst.dueDate}T23:59:59`) : new Date();
      const prevPaid = paidByOrder.get(order);
      const prev = invoice.installments.find((i) => i.order === order);
      await db.invoiceInstallment.create({
        data: {
          invoiceId: invoice.id,
          label: typeof inst.label === "string" ? inst.label : `Payment ${order + 1}`,
          dueDate: isNaN(due.getTime()) ? new Date() : due,
          // Reminders already emailed for a payment stay recorded while its due date is unchanged.
          remindersSent: prev && prev.dueDate.getTime() === due.getTime() ? prev.remindersSent : "[]",
          amountCents: Math.max(0, Math.round(Number(inst.amountCents) || 0)),
          paidAt: inst.paid === true ? prevPaid?.paidAt ?? new Date() : null,
          paymentMethod: inst.paid === true ? prevPaid?.paymentMethod ?? "manual" : "",
          order,
        },
      });
      order++;
    }
  }

  // Actions
  // Schedule the send for a date and time on the studio's own clock. The
  // cron route (or the next time Studio is opened) sends it when the time comes.
  let scheduledNote = "";
  if (body.action === "schedule") {
    if (invoice.status !== "DRAFT") return NextResponse.json({ error: "This invoice was already sent." }, { status: 400 });
    const when = splitLocalDateTime(body.scheduledSendLocal);
    if (!when) return NextResponse.json({ error: "Pick the date and time to send this invoice." }, { status: 400 });
    const at = zonedTimeToUtc(when.date, when.time, zone);
    if (at.getTime() <= Date.now() + 60_000) return NextResponse.json({ error: "Pick a time in the future, or send the invoice now." }, { status: 400 });
    if (at.getTime() > Date.now() + 366 * 86_400_000) return NextResponse.json({ error: "Pick a time within the next year." }, { status: 400 });
    const contactId = data.contactId !== undefined ? (data.contactId as string | null) : invoice.contactId;
    const contact = contactId ? await db.contact.findFirst({ where: { id: contactId, userId: ctx.user.id } }) : null;
    if (!contact?.email) return NextResponse.json({ error: "Choose a client with an email address first, so there is someone to send it to." }, { status: 400 });
    data.scheduledSendAt = at;
    scheduledNote = zonedLabel(at, zone);
  }
  if (body.action === "unschedule" && invoice.status === "DRAFT") data.scheduledSendAt = null;
  if (body.action === "markPaid") {
    const denied = await permissionError("payments");
    if (denied) return NextResponse.json({ error: denied }, { status: 403 });
    data.status = "PAID";
    data.paidAt = new Date();
    await db.invoiceInstallment.updateMany({
      where: { invoiceId: invoice.id, paidAt: null },
      data: { paidAt: new Date(), paymentMethod: "manual" },
    });
  }
  // Night build: Tap to Pay / in-person collection. With Stripe live, the
  // charge runs through Stripe Terminal on the photographer's phone; here we
  // settle the next open instalment (or the full balance) as an in-person
  // card payment and record it like any other payment.
  if (body.action === "tapToPay") {
    // In-person payment never marks an invoice paid by itself. The
    // photographer shows the client a QR code for the invoice's pay page (or
    // uses Tap to Pay in the phone app when it exists) and the invoice turns
    // paid when the processor confirms the money.
    const denied = await permissionError("payments");
    if (denied) return NextResponse.json({ error: denied }, { status: 403 });
    if (invoice.status === "DRAFT") return NextResponse.json({ error: "Send the invoice first, then take the payment." }, { status: 400 });
    return NextResponse.json({ ok: true, payUrl: absoluteUrl(`/pay/${invoice.token}`), message: "Show the QR code to your client. The invoice turns paid as soon as their payment goes through." });
  }
  // Cancel an invoice: nothing more can be paid on it. Money already paid
  // stays recorded (refund it from the payments list if it should go back).
  if (body.action === "cancel") {
    const denied = await permissionError("payments");
    if (denied) return NextResponse.json({ error: denied }, { status: 403 });
    if (invoice.status === "PAID") return NextResponse.json({ error: "This invoice is fully paid. Refund the payment instead of cancelling." }, { status: 400 });
    if (invoice.status !== "CANCELLED") {
      data.status = "CANCELLED";
      data.cancelledAt = new Date();
      await logStudioMessage(ctx.user.id, {
        kind: "EMAIL",
        email: invoice.contact?.email ?? "",
        name: invoice.contact?.name ?? "",
        subject: `Invoice ${invoice.number} cancelled`,
        body: `You cancelled invoice ${invoice.number}. The payment page now says nothing is due.`,
      });
    }
  }
  if (body.action === "reopen" && invoice.status === "CANCELLED") {
    data.status = "SENT";
    data.cancelledAt = null;
  }
  // Payment methods allowed on this invoice (empty = every method that is switched on).
  if (Array.isArray(body.paymentMethods)) {
    data.paymentMethods = Array.from(new Set((body.paymentMethods as unknown[]).map((m) => String(m)).filter((m) => ["card", "paypal", "manual"].includes(m)))).join(",");
  }
  if (body.action === "revertToDraft" && invoice.status === "SENT") {
    data.status = "DRAFT";
    data.sentAt = null;
  }

  await db.invoice.update({ where: { id: invoice.id }, data });

  // Send now: after the save, so the email carries what was just typed.
  if (body.action === "send" && invoice.status === "DRAFT") {
    const sent = await sendInvoice(invoice.id);
    if ("error" in sent) return NextResponse.json({ error: sent.error }, { status: 400 });
    return NextResponse.json({ ok: true, sent: true, delivered: sent.delivered, note: sent.note });
  }
  if (scheduledNote) return NextResponse.json({ ok: true, scheduled: true, scheduledFor: scheduledNote, schedulerConnected: Boolean(process.env.CRON_SECRET) });

  // M45: editing a paid invoice so it costs more opens the difference as a
  // new payment (and an unpaid row added to its schedule reopens it), so the
  // extra amount can be collected instead of the invoice staying PAID.
  if (invoice.status === "PAID" && !body.action) {
    const after = await db.invoice.findUnique({ where: { id: invoice.id }, include: { installments: { orderBy: { order: "asc" } } } });
    if (after && after.status === "PAID") {
      const oldTotal = invoiceMoney(invoice).total;
      const extra = invoiceMoney(after).total - oldTotal;
      let open = after.installments.some((i) => !i.paidAt);
      if (!open && extra > 0) {
        let order = after.installments.reduce((m, i) => Math.max(m, i.order + 1), 0);
        if (after.installments.length === 0) {
          // What was paid before becomes the first, paid row of a schedule.
          const last = await db.studioPayment.findFirst({ where: { userId: ctx.user.id, source: "INVOICE", sourceId: invoice.id }, orderBy: { createdAt: "desc" }, select: { method: true } });
          const paidAt = invoice.paidAt ?? new Date();
          await db.invoiceInstallment.create({
            data: { invoiceId: invoice.id, label: "Paid", dueDate: paidAt, amountCents: oldTotal, paidAt, paymentMethod: last?.method || "manual", order: 0 },
          });
          order = 1;
        }
        const due = new Date();
        due.setDate(due.getDate() + 7);
        due.setHours(23, 59, 59, 0);
        await db.invoiceInstallment.create({
          data: { invoiceId: invoice.id, label: "Balance after changes", dueDate: due, amountCents: extra, order },
        });
        open = true;
      }
      if (open) await db.invoice.update({ where: { id: invoice.id }, data: { status: "SENT", paidAt: null } });
    }
  }

  // Recompute whether the invoice is fully paid after schedule edits.
  const fresh = await db.invoice.findUnique({ where: { id: invoice.id }, include: { installments: true } });
  if (fresh && fresh.status === "SENT" && fresh.installments.length > 0 && fresh.installments.every((i) => i.paidAt)) {
    await db.invoice.update({ where: { id: invoice.id }, data: { status: "PAID", paidAt: new Date() } });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await own(params.id);
  if (!ctx) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const denied = await permissionError("delete");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  await db.invoice.delete({ where: { id: ctx.invoice.id } });
  return NextResponse.json({ ok: true });
}

// GET returns computed totals, used by the editor for live validation.
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await own(params.id);
  if (!ctx) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { invoice } = ctx;
  const totals = invoiceMoney(invoice);
  return NextResponse.json({ totals, currency: totals.currency });
}

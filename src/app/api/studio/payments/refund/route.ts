import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { db } from "@/lib/db";
import { calcTotals, parseItems } from "@/lib/studio";
import { ledger, refundLedgerPayment } from "@/lib/pay-settle";

export const runtime = "nodejs";

// Refund a Studio payment, in full or in part. POST { kind: "ledger" |
// "invoice", id, amountCents?, reason? }.
// - ledger: a booking, payment link or invoice payment row
// - invoice: a paid instalment (its id) or a fully paid invoice (its id)
// Payments Stripe took are sent back through the Stripe refund API first, and
// nothing is recorded unless Stripe accepts. Payments taken another way are
// recorded so the books are right, and the photographer returns the money.
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("payments");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const id = String(body.id ?? body.paymentId ?? "");
  const reason = typeof body.reason === "string" ? body.reason.slice(0, 300) : "";
  const amount = body.amountCents == null || body.amountCents === "" ? null : Math.round(Number(body.amountCents));
  if (amount != null && (!Number.isFinite(amount) || amount <= 0)) return NextResponse.json({ error: "Enter the amount to refund." }, { status: 400 });

  let paymentId = id;
  if (body.kind === "invoice") {
    const found = await invoiceLedgerRow(user.id, id);
    if (!found) return NextResponse.json({ error: "Payment not found" }, { status: 404 });
    paymentId = found;
  }
  const out = await refundLedgerPayment(user.id, paymentId, amount, reason);
  if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.error === "Payment not found" ? 404 : 400 });
  return NextResponse.json(out);
}

/** The ledger row behind an invoice payment; one is written for older payments that have none. */
async function invoiceLedgerRow(userId: string, id: string): Promise<string | null> {
  const inst = await db.invoiceInstallment.findFirst({ where: { id, invoice: { userId } }, include: { invoice: { include: { contact: true } } } });
  if (inst) {
    if (!inst.paidAt) return null;
    const inv = inst.invoice;
    const label = `${inv.number}, ${inst.label || `Payment ${inst.order + 1}`}`;
    const rows = await db.studioPayment.findMany({ where: { userId, source: "INVOICE", sourceId: inv.id, amountCents: { gt: 0 }, status: { not: "REFUNDED" } }, orderBy: { createdAt: "desc" } });
    const row = rows.find((r) => inst.processorRef && r.processorRef === inst.processorRef) ?? rows.find((r) => r.label === label);
    if (row) return row.id;
    const made = await ledger({ userId, source: "INVOICE", sourceId: inv.id, label, payerName: inv.contact?.name, payerEmail: inv.contact?.email, amountCents: inst.amountCents, method: inst.paymentMethod || "manual" });
    return made.id;
  }
  const inv = await db.invoice.findFirst({ where: { id, userId }, include: { contact: true, installments: true } });
  if (!inv || inv.status !== "PAID" || inv.installments.length > 0) return null;
  const rows = await db.studioPayment.findMany({ where: { userId, source: "INVOICE", sourceId: inv.id, amountCents: { gt: 0 }, status: { not: "REFUNDED" } }, orderBy: { createdAt: "desc" } });
  if (rows[0]) return rows[0].id;
  const total = calcTotals(parseItems(inv.items), inv.taxRate, inv.discountType, inv.discountValue, 0).total;
  const made = await ledger({ userId, source: "INVOICE", sourceId: inv.id, label: `${inv.number}, Full balance`, payerName: inv.contact?.name, payerEmail: inv.contact?.email, amountCents: total, tipCents: inv.tipCents, method: "manual" });
  return made.id;
}

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { fmtMoney, logStudioMessage } from "@/lib/studio";
import { roleHas, ROLE_LABELS } from "@/lib/team";
import { apiUnauthorized, invoiceMoney, invoiceOut, OFFLINE_METHOD_LABELS, OFFLINE_METHODS, studioApiContext, type OfflineMethod } from "@/lib/studio-api";

// Studio build 2026-12-11 (D08): record a payment the client made outside the
// app (cash, check, bank transfer). Card payments never come through here: they
// are recorded when the processor confirms them.
// POST /api/v1/studio/invoices/{id}/payments  { method, installmentId? }
// Pays the chosen instalment, or the next open one, or (no schedule) the whole balance.
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await studioApiContext();
  if (!ctx) return apiUnauthorized();
  if (!roleHas(ctx.role, "payments")) {
    return NextResponse.json({ error: `Your role (${ROLE_LABELS[ctx.role] ?? ctx.role}) doesn't allow this, ask the studio Owner.` }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const method = String(body.method || "").toLowerCase() as OfflineMethod;
  if (!OFFLINE_METHODS.includes(method)) return NextResponse.json({ error: `method must be one of ${OFFLINE_METHODS.join(", ")}` }, { status: 400 });

  const inv = await db.invoice.findFirst({ where: { id: params.id, userId: ctx.user.id }, include: { installments: true, contact: true } });
  if (!inv) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { status, balanceCents, totals } = invoiceMoney(inv);
  if (status === "DRAFT") return NextResponse.json({ error: "Send the invoice first, then record the payment." }, { status: 400 });
  if (status === "CANCELLED") return NextResponse.json({ error: "This invoice is cancelled." }, { status: 400 });
  if (status === "PAID" || balanceCents <= 0) return NextResponse.json({ error: "Nothing is owed on this invoice." }, { status: 409 });

  const now = new Date();
  const open = [...inv.installments].filter((i) => !i.paidAt).sort((a, b) => a.order - b.order);
  let paidLabel = "";
  let paidCents = 0;
  if (inv.installments.length) {
    const target = body.installmentId ? open.find((i) => i.id === body.installmentId) : open[0];
    if (!target) return NextResponse.json({ error: "That payment is already recorded." }, { status: 409 });
    // Only mark it when it is still open, so two taps never record it twice.
    const res = await db.invoiceInstallment.updateMany({ where: { id: target.id, paidAt: null }, data: { paidAt: now, paymentMethod: method } });
    if (res.count === 0) return NextResponse.json({ error: "That payment is already recorded." }, { status: 409 });
    paidLabel = target.label || "Payment";
    paidCents = target.amountCents;
  } else {
    await db.invoiceInstallment.create({
      data: { invoiceId: inv.id, label: "Full balance", dueDate: inv.dueDate ?? now, amountCents: totals.total, paidAt: now, paymentMethod: method, order: 0 },
    });
    paidLabel = "Full balance";
    paidCents = totals.total;
  }

  const fresh = await db.invoice.findUniqueOrThrow({ where: { id: inv.id }, include: { installments: true, contact: true } });
  if (fresh.installments.every((i) => i.paidAt) && fresh.status !== "PAID") {
    await db.invoice.update({ where: { id: inv.id }, data: { status: "PAID", paidAt: now } });
    fresh.status = "PAID";
    fresh.paidAt = now;
  }
  await logStudioMessage(ctx.user.id, {
    kind: "PAYMENT",
    name: inv.contact?.name ?? "",
    email: inv.contact?.email ?? "",
    subject: `Payment recorded on invoice ${inv.number}`,
    body: `${paidLabel}: ${fmtMoney(paidCents, inv.currency)} paid by ${OFFLINE_METHOD_LABELS[method].toLowerCase()}, recorded in the Pixora app.`,
    read: true,
  });
  return NextResponse.json({ ok: true, invoice: invoiceOut(fresh, true) });
}

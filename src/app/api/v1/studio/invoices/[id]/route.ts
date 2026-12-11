import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { absoluteUrl } from "@/lib/mailer";
import { roleHas } from "@/lib/team";
import { apiUnauthorized, invoiceOut, OFFLINE_METHOD_LABELS, studioApiContext } from "@/lib/studio-api";

// Studio build 2026-12-11 (D08): one invoice with its lines, totals and payments.
// GET /api/v1/studio/invoices/{id}
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await studioApiContext();
  if (!ctx) return apiUnauthorized();
  const inv = await db.invoice.findFirst({
    where: { id: params.id, userId: ctx.user.id },
    include: { installments: true, contact: true, booking: { select: { id: true, title: true, startsAt: true } } },
  });
  if (!inv) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({
    invoice: {
      ...invoiceOut(inv, true),
      notes: inv.notes,
      booking: inv.booking ? { id: inv.booking.id, title: inv.booking.title, startsAt: inv.booking.startsAt.toISOString() } : null,
      webUrl: absoluteUrl(`/studio/invoices/${inv.id}`),
      canRecordPayment: roleHas(ctx.role, "payments"),
      paymentMethods: Object.entries(OFFLINE_METHOD_LABELS).map(([id, label]) => ({ id, label })),
    },
  });
}

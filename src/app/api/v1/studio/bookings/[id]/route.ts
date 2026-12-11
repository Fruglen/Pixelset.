import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { absoluteUrl } from "@/lib/mailer";
import { apiUnauthorized, bookingOut, invoiceOut, studioApiContext } from "@/lib/studio-api";

// Studio build 2026-12-11 (D07): one booking with everything tied to it.
// GET /api/v1/studio/bookings/{id}
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await studioApiContext();
  if (!ctx) return apiUnauthorized();
  const b = await db.booking.findFirst({
    where: { id: params.id, userId: ctx.user.id },
    include: {
      contact: true,
      sessionType: true,
      contract: true,
      project: true,
      invoices: { include: { installments: true, contact: true }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!b) return NextResponse.json({ error: "Not found" }, { status: 404 });
  let addOns: { name: string; priceCents: number }[] = [];
  try {
    const parsed = JSON.parse(b.addOns);
    if (Array.isArray(parsed)) addOns = parsed.map((a) => ({ name: String(a?.name ?? ""), priceCents: Number(a?.priceCents) || 0 }));
  } catch {
    addOns = [];
  }
  return NextResponse.json({
    booking: {
      ...bookingOut(b),
      addOns,
      retainerCents: b.retainerCents,
      discountCents: b.discountCents,
      source: b.source,
      createdAt: b.createdAt.toISOString(),
      contract: b.contract
        ? { id: b.contract.id, title: b.contract.title, status: b.contract.status, signedAt: b.contract.signedAt?.toISOString() ?? null, url: absoluteUrl(`/sign/${b.contract.token}`) }
        : null,
      project: b.project ? { id: b.project.id, name: b.project.name, stage: b.project.stage } : null,
      invoices: b.invoices.map((i) => invoiceOut(i)),
      webUrl: absoluteUrl(`/studio/calendar`),
    },
  });
}

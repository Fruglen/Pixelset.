import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { isInvoiceCurrency } from "@/lib/invoice-math";

// Complaint fix 5: one currency per photographer. Picking it sets the account
// currency, the currency for new invoices and the store currency together.
// Invoices already made keep the currency they were made in.
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("settings");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  if (!isInvoiceCurrency(body.currency)) return NextResponse.json({ error: "Pick one of the listed currencies" }, { status: 400 });
  const currency = String(body.currency).toUpperCase();
  await db.user.update({ where: { id: user.id }, data: { currency } });
  const [studio, store] = await Promise.all([
    db.studioProfile.updateMany({ where: { userId: user.id }, data: { invoiceCurrency: currency } }),
    db.storeProfile.updateMany({ where: { userId: user.id }, data: { currency } }),
  ]);
  return NextResponse.json({ ok: true, currency, invoices: studio.count > 0, store: store.count > 0 });
}

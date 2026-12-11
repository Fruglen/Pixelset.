import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { getStudioProfile, nextInvoiceNumber } from "@/lib/studio";
import { cleanCurrency, cleanTerms, parseTaxLines, termsDueDay, totalTaxRate } from "@/lib/invoice-math";
import { dueDateFromDay } from "@/lib/invoices";
import { dateInZone } from "@/lib/utils";

// Create a draft invoice, blank, or prefilled from a booking.
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("send_documents");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const profile = await getStudioProfile(user.id);
  const body = await req.json();

  let contactId: string | null = null;
  if (typeof body.contactId === "string" && body.contactId) {
    const c = await db.contact.findFirst({ where: { id: body.contactId, userId: user.id } });
    if (c) contactId = c.id;
  }

  let bookingId: string | null = null;
  let items: { description: string; qty: number; unitCents: number }[] = [];
  let title = typeof body.title === "string" ? body.title.trim() : "";

  if (typeof body.bookingId === "string" && body.bookingId) {
    const booking = await db.booking.findFirst({
      where: { id: body.bookingId, userId: user.id },
      include: { contact: true },
    });
    if (booking) {
      bookingId = booking.id;
      contactId = contactId ?? booking.contactId;
      title = title || booking.title;
      items = [{ description: booking.title, qty: 1, unitCents: booking.totalCents }];
      const addOns = JSON.parse(booking.addOns || "[]") as { name: string; priceCents: number }[];
      for (const a of addOns) items.push({ description: a.name, qty: 1, unitCents: a.priceCents });
    }
  }

  // Studio defaults from Invoice settings: currency, payment terms and the
  // tax rates marked "add to every new invoice".
  const terms = cleanTerms(profile.invoiceTerms);
  const termsDay = termsDueDay(terms, dateInZone(new Date(), user.timezone || "America/Chicago"));
  let dueDate: Date | null = termsDay ? dueDateFromDay(termsDay) : null;
  if (!dueDate) {
    dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + 14);
  }
  const defaults = await db.studioTaxRate.findMany({ where: { userId: user.id, isDefault: true }, orderBy: [{ order: "asc" }, { createdAt: "asc" }] });
  const taxLines = defaults.length
    ? parseTaxLines(JSON.stringify(defaults.map((r) => ({ name: r.name, ratePct: r.ratePct }))))
    : parseTaxLines("[]", profile.defaultTaxRate);

  const invoice = await db.invoice.create({
    data: {
      userId: user.id,
      contactId,
      bookingId,
      number: await nextInvoiceNumber(user.id),
      title,
      status: "DRAFT",
      dueDate,
      items: JSON.stringify(items),
      taxRate: totalTaxRate(taxLines),
      taxLines: JSON.stringify(taxLines),
      currency: cleanCurrency(profile.invoiceCurrency),
      paymentTerms: terms,
    },
  });
  return NextResponse.json({ id: invoice.id });
}

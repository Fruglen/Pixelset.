import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { getStudioProfile } from "@/lib/studio";
import { cleanCurrency, cleanStudioFields, cleanTerms, isInvoiceCurrency, parseStudioFields } from "@/lib/invoice-math";
import { deliveryState } from "@/lib/invoices";

// Invoice settings for a studio: the tax rates it charges, the currency and
// payment terms new invoices start with, and its own header fields (tax ID,
// business number, PO number and so on).

async function load(userId: string) {
  const profile = await getStudioProfile(userId);
  const rates = await db.studioTaxRate.findMany({ where: { userId }, orderBy: [{ order: "asc" }, { createdAt: "asc" }] });
  return {
    currency: cleanCurrency(profile.invoiceCurrency),
    terms: cleanTerms(profile.invoiceTerms),
    fields: parseStudioFields(profile.invoiceFieldsJson),
    taxRates: rates.map((r) => ({ id: r.id, name: r.name, ratePct: r.ratePct, isDefault: r.isDefault })),
    delivery: await deliveryState(userId),
  };
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await load(user.id));
}

export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("payments");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const profile = await getStudioProfile(user.id);
  const body = await req.json().catch(() => ({}));
  const data: Record<string, unknown> = {};

  if (body.currency !== undefined) {
    if (!isInvoiceCurrency(body.currency)) return NextResponse.json({ error: "Choose one of the listed currencies." }, { status: 400 });
    data.invoiceCurrency = cleanCurrency(body.currency);
  }
  if (body.terms !== undefined) data.invoiceTerms = cleanTerms(body.terms);
  if (body.fields !== undefined) {
    if (!Array.isArray(body.fields)) return NextResponse.json({ error: "Header fields must be a list." }, { status: 400 });
    if (body.fields.length > 8) return NextResponse.json({ error: "You can have up to 8 header fields." }, { status: 400 });
    data.invoiceFieldsJson = JSON.stringify(cleanStudioFields(body.fields));
  }

  // The whole list of tax rates is saved at once: rows with an id are kept and
  // updated, rows without one are new, and saved rates left out are removed.
  // Invoices keep their own copy of the rates, so old invoices never change.
  if (body.taxRates !== undefined) {
    if (!Array.isArray(body.taxRates)) return NextResponse.json({ error: "Tax rates must be a list." }, { status: 400 });
    if (body.taxRates.length > 20) return NextResponse.json({ error: "You can save up to 20 tax rates." }, { status: 400 });
    const clean: { id: string; name: string; ratePct: number; isDefault: boolean }[] = [];
    for (const raw of body.taxRates as Record<string, unknown>[]) {
      const name = String(raw?.name ?? "").trim().slice(0, 40);
      const ratePct = Math.round(Number(raw?.ratePct) * 10000) / 10000;
      if (!name) return NextResponse.json({ error: "Give every tax rate a name, for example Sales tax or GST." }, { status: 400 });
      if (!Number.isFinite(ratePct) || ratePct <= 0 || ratePct > 100) return NextResponse.json({ error: `Enter a rate between 0 and 100 for ${name}.` }, { status: 400 });
      clean.push({ id: typeof raw.id === "string" ? raw.id : "", name, ratePct, isDefault: raw.isDefault === true });
    }
    if (clean.filter((r) => r.isDefault).reduce((s, r) => s + r.ratePct, 0) > 100) {
      return NextResponse.json({ error: "The rates added to every new invoice add up to more than 100%." }, { status: 400 });
    }
    const existing = await db.studioTaxRate.findMany({ where: { userId: user.id } });
    const keep = new Set(clean.map((r) => r.id).filter(Boolean));
    await db.studioTaxRate.deleteMany({ where: { userId: user.id, id: { notIn: Array.from(keep) } } });
    for (let i = 0; i < clean.length; i++) {
      const r = clean[i];
      const row = { name: r.name, ratePct: r.ratePct, isDefault: r.isDefault, order: i };
      if (r.id && existing.some((e) => e.id === r.id)) await db.studioTaxRate.update({ where: { id: r.id }, data: row });
      else await db.studioTaxRate.create({ data: { ...row, userId: user.id } });
    }
  }

  if (Object.keys(data).length) await db.studioProfile.update({ where: { id: profile.id }, data });
  return NextResponse.json({ ok: true, ...(await load(user.id)) });
}

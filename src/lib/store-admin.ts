// Phase 5B store admin input cleaners (tax rates, shipping methods).
import { normaliseCountries } from "./store-rules";

export function cleanRate(body: Record<string, unknown>) {
  const data: Record<string, unknown> = {};
  if (typeof body.name === "string") data.name = body.name.trim().slice(0, 80);
  if (typeof body.country === "string") data.country = body.country.trim().toUpperCase().slice(0, 10) || "US";
  if (typeof body.region === "string") data.region = body.region.trim().toUpperCase().slice(0, 10);
  if ("ratePct" in body) data.ratePct = Math.min(50, Math.max(0, Number(body.ratePct) || 0));
  if (typeof body.active === "boolean") data.active = body.active;
  return data;
}

export function cleanMethod(body: Record<string, unknown>) {
  const data: Record<string, unknown> = {};
  const cents = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
  if (typeof body.name === "string") data.name = body.name.trim().slice(0, 80);
  if (typeof body.speed === "string") data.speed = body.speed.trim().slice(0, 80);
  if (body.appliesTo === "SELF" || body.appliesTo === "LAB" || body.appliesTo === "ALL") data.appliesTo = body.appliesTo;
  if ("baseCents" in body) data.baseCents = cents(body.baseCents);
  if ("perItemCents" in body) data.perItemCents = cents(body.perItemCents);
  if ("freeOverCents" in body) data.freeOverCents = cents(body.freeOverCents);
  if (typeof body.active === "boolean") data.active = body.active;
  if ("order" in body) data.order = Math.round(Number(body.order) || 0);
  // Store build 2026-12-11 (S46, S47): countries a method serves, and local pickup.
  if (body.kind === "SHIP" || body.kind === "PICKUP") data.kind = body.kind;
  if (typeof body.pickupAddress === "string") data.pickupAddress = body.pickupAddress.trim().slice(0, 300);
  if (typeof body.pickupNote === "string") data.pickupNote = body.pickupNote.trim().slice(0, 300);
  if ("countries" in body) data.countries = normaliseCountries(body.countries);
  return data;
}

/** Store build (S39, S40, S42): what a coupon applies to. Only ids the photographer owns are kept. */
export async function couponRuleFields(userId: string, body: Record<string, unknown>) {
  const list = (v: unknown) => (Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 100);
  const { db } = await import("./db");
  const sheets = await db.priceSheet.findMany({ where: { userId }, select: { id: true, products: { select: { id: true } } } });
  const sheetIds = new Set(sheets.map((s) => s.id));
  const productIds = new Set(sheets.flatMap((s) => s.products.map((p) => p.id)));
  const cats = ["PRINT", "CANVAS", "METAL", "ACRYLIC", "WOOD", "FRAMED", "ALBUM", "CARD", "DIGITAL", "PACKAGE"];
  const data: Record<string, unknown> = {};
  if ("startsAt" in body) data.startsAt = body.startsAt ? new Date(`${String(body.startsAt).slice(0, 10)}T00:00:00`) : null;
  if (body.scope === "ORDER" || body.scope === "ITEMS") data.scope = body.scope;
  if ("productIds" in body) data.productIds = list(body.productIds).filter((x) => productIds.has(x)).join(",");
  if ("categories" in body) data.categories = list(body.categories).map((x) => x.toUpperCase()).filter((x) => cats.includes(x)).join(",");
  if ("priceSheetIds" in body) data.priceSheetIds = list(body.priceSheetIds).filter((x) => sheetIds.has(x)).join(",");
  if ("perCollectionLimit" in body) data.perCollectionLimit = body.perCollectionLimit ? Math.max(1, Math.round(Number(body.perCollectionLimit))) : null;
  if ("buyProductId" in body) data.buyProductId = productIds.has(String(body.buyProductId)) ? String(body.buyProductId) : "";
  if ("buyQty" in body) data.buyQty = Math.min(50, Math.max(1, Math.round(Number(body.buyQty) || 1)));
  if ("getProductId" in body) data.getProductId = productIds.has(String(body.getProductId)) ? String(body.getProductId) : "";
  if (data.scope === "ITEMS" && !data.productIds && !data.categories) data.scope = "ORDER";
  return data;
}


import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { couponRuleFields } from "@/lib/store-admin";

async function owned(id: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  return db.coupon.findFirst({ where: { id, userId: user.id } });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const coupon = await owned(params.id);
  if (!coupon) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const denied = await permissionError("manage_store");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const body = await req.json();
  const data: Record<string, unknown> = {};
  if (typeof body.active === "boolean") data.active = body.active;
  if (typeof body.showBanner === "boolean") data.showBanner = body.showBanner;
  if (typeof body.bannerText === "string") data.bannerText = body.bannerText.trim().slice(0, 140);
  // Store build (S39, S40, S42): edit what the coupon applies to after it is made.
  if (body.rules === true) {
    const kinds = ["PERCENT", "FIXED", "FREE_SHIPPING", "FREE_PRODUCT"];
    if (kinds.includes(body.type)) data.type = body.type;
    if ("value" in body) data.value = Math.max(0, Math.round(Number(body.value) || 0));
    if ((data.type ?? coupon.type) === "PERCENT" && Number(data.value ?? coupon.value) > 100) return NextResponse.json({ error: "Percent discount cannot exceed 100" }, { status: 400 });
    Object.assign(data, await couponRuleFields(coupon.userId, body));
    if ("minSpendCents" in body) data.minSpendCents = Math.max(0, Math.round(Number(body.minSpendCents) || 0));
    if ("useLimit" in body) data.useLimit = body.useLimit ? Math.max(1, Math.round(Number(body.useLimit))) : null;
    if ("expiresAt" in body) data.expiresAt = body.expiresAt ? new Date(`${body.expiresAt}T23:59:59`) : null;
  }
  await db.coupon.update({ where: { id: coupon.id }, data });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const coupon = await owned(params.id);
  if (!coupon) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const denied = await permissionError("manage_store");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  await db.coupon.delete({ where: { id: coupon.id } });
  return NextResponse.json({ ok: true });
}

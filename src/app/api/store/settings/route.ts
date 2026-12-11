import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { getStoreProfile } from "@/lib/store";
import { STORE_CURRENCIES, STORE_ROUNDINGS } from "@/lib/store-rates";
import { normaliseCountries, readShipTo } from "@/lib/store-rules";
import { LAB_PROVIDERS } from "@/lib/labs";

export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("settings");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });

  const profile = await getStoreProfile(user.id);
  const body = await req.json();
  const data: Record<string, unknown> = {};
  if (typeof body.taxEnabled === "boolean") data.taxEnabled = body.taxEnabled;
  if ("taxRate" in body) data.taxRate = Math.min(50, Math.max(0, Number(body.taxRate) || 0));
  if (typeof body.digitalLicense === "string") data.digitalLicense = body.digitalLicense;
  if (typeof body.termsOfSale === "string") data.termsOfSale = body.termsOfSale;
  // Phase 5A, lab fulfillment settings
  if (typeof body.labEnabled === "boolean") data.labEnabled = body.labEnabled;
  if (typeof body.labName === "string") data.labName = body.labName.trim() || "WHCC";
  // Night build follow-up: white label packaging for lab shipments.
  if (typeof body.whiteLabelPackaging === "boolean") data.whiteLabelPackaging = body.whiteLabelPackaging;
  if (typeof body.labEmail === "string") data.labEmail = body.labEmail.trim();
  if (typeof body.labEndpoint === "string") data.labEndpoint = body.labEndpoint.trim();

  // Phase 5B: store status, currency, payment methods (mocked), offline payments, tax mode
  if (typeof body.storeOpen === "boolean") data.storeOpen = body.storeOpen;
  if (typeof body.closedMessage === "string") data.closedMessage = body.closedMessage.slice(0, 300);
  if (typeof body.currency === "string" && (STORE_CURRENCIES as readonly string[]).includes(body.currency)) data.currency = body.currency;
  if (typeof body.cardPayments === "boolean") data.cardPayments = body.cardPayments;
  if (typeof body.offlinePayments === "boolean") data.offlinePayments = body.offlinePayments;
  if (typeof body.paypalPayments === "boolean") data.paypalPayments = body.paypalPayments;
  // Minimum order: goods after coupons, before shipping, tax and gift cards. 0 = no minimum.
  if ("minOrderCents" in body) data.minOrderCents = Math.min(100000000, Math.max(0, Math.round(Number(body.minOrderCents) || 0)));
  if (typeof body.offlineInstructions === "string") data.offlineInstructions = body.offlineInstructions.slice(0, 1000);
  if (body.taxMode === "AUTO" || body.taxMode === "MANUAL" || body.taxMode === "STRIPE") data.taxMode = body.taxMode;
  // Store build 2026-12-11: where the store ships, and how lab orders are made.
  if ("shipCountries" in body) data.shipCountries = normaliseCountries(body.shipCountries);
  if (typeof body.labProvider === "string" && ["", "auto", ...LAB_PROVIDERS.map((l) => l.id)].includes(body.labProvider)) data.labProvider = body.labProvider;
  if (typeof body.labColorCorrection === "boolean") data.labColorCorrection = body.labColorCorrection;
  if (typeof body.labPackaging === "string") data.labPackaging = body.labPackaging.slice(0, 40);
  if (["economy", "expedited", "express"].includes(body.labShipSpeed)) data.labShipSpeed = body.labShipSpeed;
  if (body.studioAddress && typeof body.studioAddress === "object") {
    const a = readShipTo(body.studioAddress);
    data.studioAddress = a.line1 || a.city ? JSON.stringify(a) : "";
  }
  if (typeof body.taxShipping === "boolean") data.taxShipping = body.taxShipping;
  if (typeof body.taxNexus === "string") {
    data.taxNexus = body.taxNexus
      .split(",")
      .map((x: string) => x.trim().toUpperCase())
      .filter((x: string) => /^[A-Z]{2}-[A-Z]{2}$/.test(x))
      .join(",");
  }
  // Run 3 wave D: Order delay / Maintain markup / Rounding / Gift card sharing
  if ("orderDelayHours" in body) data.orderDelayHours = Math.min(168, Math.max(0, Math.round(Number(body.orderDelayHours) || 0)));
  if (typeof body.maintainMarkup === "boolean") data.maintainMarkup = body.maintainMarkup;
  if (typeof body.rounding === "string" && (STORE_ROUNDINGS as readonly string[]).includes(body.rounding)) data.rounding = body.rounding;
  if (body.giftCardSharing === "Email" || body.giftCardSharing === "Link") data.giftCardSharing = body.giftCardSharing;
  const card = typeof data.cardPayments === "boolean" ? data.cardPayments : profile.cardPayments;
  const offline = typeof data.offlinePayments === "boolean" ? data.offlinePayments : profile.offlinePayments;
  const paypal = typeof data.paypalPayments === "boolean" ? data.paypalPayments : profile.paypalPayments;
  if (!card && !offline && !paypal) return NextResponse.json({ error: "Keep at least one payment method switched on" }, { status: 400 });

  await db.storeProfile.update({ where: { id: profile.id }, data });
  return NextResponse.json({ ok: true });
}

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { logStudioMessage, fmtMoney } from "@/lib/studio";
import { absoluteUrl, deliveryNote, sendMail } from "@/lib/mailer";
import { createLabOrder, sendLabOrder } from "@/lib/lab";
import {
  computeCheckout,
  downloadExpiry,
  getStoreProfile,
  newDownloadToken,
  nextOrderNumber,
  resolveCoupon,
  resolveGiftCard,
  type PricedLine,
} from "@/lib/store";
import { formatStoreMoney, parseFrames, quoteShipping, resolveTax } from "@/lib/store-rates";
import { createPayout, selfShareCents } from "@/lib/store-orders";
import { settleOrderMaths } from "@/lib/order-maths";
import { effectiveVariantPriceCents, parsePackageItems } from "@/lib/store-pricing";
import { minimumOrderShortfall, printCreditLimitCents } from "@/lib/pay-math";
import { orderPayOptions, startOrderCardCheckout, startOrderPayPal } from "@/lib/order-checkout";
import { holdUntil } from "@/lib/lab";
import { readShipTo, shipCountryList, shipToProblem, shipToText, shipsTo, countryName } from "@/lib/store-rules";
import { stripeTaxQuote, stripeTaxReady } from "@/lib/store-tax";
import { chargeSetup } from "@/lib/pay-settle";
import { cleanDesignData, designProblem, layoutsForProduct, needsDesign, type DesignData } from "@/lib/store-layouts";
import { ensurePrintFile } from "@/lib/store-designs";
import { parsePolicies } from "@/lib/gallery-policies";

// Public gallery checkout. POST { lines, customer, couponCode, giftCardCode, paymentMethod, confirm }
// confirm=false → totals preview; confirm=true → create the order.
// No client input can make an order PAID. Anything with a balance is created
// AWAITING_PAYMENT, with downloads and lab orders held until the money is
// confirmed: by Stripe (card, Apple Pay, Google Pay), by a PayPal capture, or
// by the photographer marking an offline payment received. When payments are
// not connected the client is told so and only the offline route is offered.
export async function POST(req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const collection = await db.collection.findUnique({
    where: { slug: params.slug },
    include: {
      priceSheet: { include: { products: { include: { variants: true } } } },
      user: true,
    },
  });
  if (!collection || !collection.storeEnabled || !collection.priceSheet) {
    return NextResponse.json({ error: "The store is not available for this gallery" }, { status: 404 });
  }
  if (collection.status === "DRAFT") {
    return NextResponse.json({ error: "This gallery is not available" }, { status: 404 });
  }

  const storeProfile = await getStoreProfile(collection.userId);
  if (!storeProfile.storeOpen) {
    return NextResponse.json(
      { error: storeProfile.closedMessage || "The store is closed right now, please check back soon" },
      { status: 403 }
    );
  }

  const body = await req.json();
  const rawLines = Array.isArray(body.lines) ? body.lines : [];
  if (rawLines.length === 0) return NextResponse.json({ error: "Your cart is empty" }, { status: 400 });
  if (rawLines.length > 100) return NextResponse.json({ error: "Too many items" }, { status: 400 });

  // Resolve + price each line against the assigned price sheet.
  const products = new Map(collection.priceSheet.products.map((p) => [p.id, p]));
  const photoIds = Array.from(
    new Set(
      rawLines
        .flatMap((l: { photoId?: unknown; photoIds?: unknown; design?: { data?: { slots?: unknown } } }) => [
          l.photoId,
          ...(Array.isArray(l.photoIds) ? l.photoIds.slice(0, 200) : []),
          ...(Array.isArray(l.design?.data?.slots) ? (l.design?.data?.slots as unknown[]).slice(0, 12) : []),
        ])
        .map((x: unknown) => String(x ?? ""))
        .filter(Boolean)
    )
  ) as string[];
  const photos = await db.photo.findMany({ where: { id: { in: photoIds }, collectionId: collection.id } });
  const photoById = new Map(photos.map((p) => [p.id, p]));

  const lines: PricedLine[] = [];
  // Store build (S17, S18): cards and multi-photo products carry a design.
  const designs = new Map<number, { layoutId: string; kind: string; data: DesignData; productId: string; variantId: string }>();
  // "Pick N" download packages: the photos the client chose beyond the first
  // ride along as extra download items at $0 (the package line has the price).
  const pickedExtras: { productId: string; productName: string; variantName: string; photoId: string; photoUrl: string; photoName: string }[] = [];
  for (const raw of rawLines) {
    const product = products.get(String(raw.productId ?? ""));
    if (!product || !product.active) return NextResponse.json({ error: "A product in your cart is no longer available" }, { status: 400 });
    const variant = product.variants.find((v) => v.id === String(raw.variantId ?? ""));
    if (!variant) return NextResponse.json({ error: "A size in your cart is no longer available" }, { status: 400 });
    // "All photos" download: one price for every photo in the gallery.
    if (product.allPhotos && product.category === "DIGITAL") {
      const [count, first] = await Promise.all([
        db.photo.count({ where: { collectionId: collection.id, isPrivate: false } }),
        db.photo.findFirst({ where: { collectionId: collection.id, isPrivate: false }, orderBy: { createdAt: "asc" } }),
      ]);
      if (count === 0) return NextResponse.json({ error: "This gallery has no photos to download yet" }, { status: 400 });
      lines.push({
        productId: product.id,
        productName: product.name,
        variantName: variant.name,
        category: product.category,
        photoId: "",
        photoUrl: first?.url ?? "",
        photoName: `All photos (${count})`,
        qty: 1,
        unitCents: effectiveVariantPriceCents(product, variant, storeProfile.rounding),
        shippingCents: 0,
        isDigital: true,
        selfFulfilled: true,
        frameName: "",
      });
      continue;
    }
    // "Pick N" download package: the client chooses up to N photos for one price.
    if (product.pickCount > 0 && product.category === "DIGITAL") {
      const wanted = Array.from(new Set([...(Array.isArray(raw.photoIds) ? raw.photoIds : []), raw.photoId].map((x: unknown) => String(x ?? "")).filter(Boolean)));
      if (wanted.length === 0) return NextResponse.json({ error: `Choose the photos for ${product.name}` }, { status: 400 });
      if (wanted.length > product.pickCount) {
        return NextResponse.json({ error: `${product.name} includes ${product.pickCount} photos. Remove ${wanted.length - product.pickCount} to check out.` }, { status: 400 });
      }
      const chosen = wanted.map((id) => photoById.get(id));
      if (chosen.some((ph) => !ph || ph.isPrivate)) return NextResponse.json({ error: "A photo in your cart is not available" }, { status: 400 });
      const [head, ...rest] = chosen as NonNullable<(typeof chosen)[number]>[];
      lines.push({
        productId: product.id,
        productName: product.name,
        variantName: variant.name,
        category: product.category,
        photoId: head.id,
        photoUrl: head.url,
        photoName: head.filename,
        qty: 1,
        unitCents: effectiveVariantPriceCents(product, variant, storeProfile.rounding),
        shippingCents: 0,
        isDigital: true,
        selfFulfilled: true,
        frameName: "",
      });
      for (const ph of rest) {
        pickedExtras.push({ productId: product.id, productName: product.name, variantName: variant.name, photoId: ph.id, photoUrl: ph.url, photoName: ph.filename });
      }
      continue;
    }
    // Cards and multi-photo products: the client's saved design decides the photos.
    if (needsDesign(product)) {
      const layouts = layoutsForProduct(product);
      const layout = layouts.find((l) => l.id === String(raw.design?.layoutId ?? "")) ?? null;
      if (!layout) return NextResponse.json({ error: `Design your ${product.name} before checking out` }, { status: 400 });
      const data = cleanDesignData(raw.design?.data, layout);
      const todo = designProblem(data, layout);
      if (todo) return NextResponse.json({ error: `${product.name}: ${todo.toLowerCase()} to finish your design` }, { status: 400 });
      const used = data.slots.map((id) => photoById.get(id));
      if (used.some((ph) => !ph || ph.isPrivate)) return NextResponse.json({ error: "A photo in your design is not available" }, { status: 400 });
      const head = used[0]!;
      // Cards are sold in sets: the size option's pack count is part of its name ("Set of 25").
      const dQty = Math.min(50, Math.max(1, Math.round(Number(raw.qty) || 1)));
      designs.set(lines.length, { layoutId: layout.id, kind: layout.kind, data, productId: product.id, variantId: variant.id });
      lines.push({
        productId: product.id,
        productName: product.name,
        variantName: variant.name,
        category: product.category,
        photoId: head.id,
        photoUrl: head.url,
        photoName: used.length > 1 ? `${layout.name} design, ${used.length} photos` : `${layout.name} design`,
        qty: dQty,
        unitCents: effectiveVariantPriceCents(product, variant, storeProfile.rounding),
        shippingCents: product.shippingCents,
        isDigital: false,
        selfFulfilled: product.selfFulfilled,
        frameName: "",
      });
      continue;
    }
    const photo = photoById.get(String(raw.photoId ?? ""));
    if (!photo || photo.isPrivate) return NextResponse.json({ error: "A photo in your cart is not available" }, { status: 400 });
    const qty = Math.min(50, Math.max(1, Math.round(Number(raw.qty) || 1)));
    // Phase 5B: optional frame choice, priced on top of the size
    const frameWanted = typeof raw.frame === "string" ? raw.frame.trim() : "";
    const frame = frameWanted ? parseFrames(product.frameOptions).find((f) => f.name === frameWanted) : undefined;
    if (frameWanted && !frame) return NextResponse.json({ error: "A frame option in your cart is no longer available" }, { status: 400 });
    lines.push({
      productId: product.id,
      productName: product.name,
      variantName: variant.name,
      category: product.category,
      photoId: photo.id,
      photoUrl: photo.url,
      photoName: photo.filename,
      qty,
      // MARKUP products price from lab cost + markup; FIXED use the stored price.
      unitCents: effectiveVariantPriceCents(product, variant, storeProfile.rounding) + (frame?.priceCents ?? 0),
      shippingCents: product.shippingCents,
      isDigital: product.category === "DIGITAL",
      selfFulfilled: product.selfFulfilled,
      frameName: frame?.name ?? "",
    });
  }

  // Night build follow-up: package products expand into their component
  // items, so fulfillment, lab routing, payout maths and digital downloads
  // treat the bundle's contents as real items (priced at 0; the package line
  // carries the price). Components use the package line's photo.
  type ExtraItem = {
    productId: string;
    productName: string;
    variantName: string;
    category: string;
    photoId: string;
    photoUrl: string;
    photoName: string;
    qty: number;
    unitCents: number;
    frameName: string;
    isDigital: boolean;
    selfFulfilled: boolean;
  };
  const extraItems: ExtraItem[] = pickedExtras.map((e) => ({ ...e, category: "DIGITAL", qty: 1, unitCents: 0, frameName: "", isDigital: true, selfFulfilled: true }));
  for (const l of lines) {
    const product = products.get(l.productId);
    if (!product || product.category !== "PACKAGE") continue;
    for (const comp of parsePackageItems(product.packageItems)) {
      const cp = products.get(comp.productId);
      const cv = cp?.variants.find((v) => v.id === comp.variantId);
      if (!cp || !cv) {
        return NextResponse.json({ error: "A product inside a package in your cart is no longer available" }, { status: 400 });
      }
      extraItems.push({
        productId: cp.id,
        productName: `${cp.name} · in ${product.name}`,
        variantName: cv.name,
        category: cp.category,
        photoId: l.photoId,
        photoUrl: l.photoUrl,
        photoName: l.photoName,
        qty: l.qty * comp.qty,
        unitCents: 0,
        frameName: "",
        isDigital: cp.category === "DIGITAL",
        selfFulfilled: cp.selfFulfilled,
      });
    }
  }

  const couponCode = typeof body.couponCode === "string" ? body.couponCode : "";
  const giftCode = typeof body.giftCardCode === "string" ? body.giftCardCode : "";
  const { coupon, error: couponError } = await resolveCoupon(collection.userId, couponCode, { collectionId: collection.id, priceSheetId: collection.priceSheetId });
  const resolvedGift = await resolveGiftCard(collection.userId, giftCode);
  const giftCard = resolvedGift.giftCard;
  let giftCardError = resolvedGift.error;

  // Phase 5B: named shipping methods per fulfillment group, regional tax.
  const [methods, manualRates] = await Promise.all([
    db.shippingMethod.findMany({ where: { userId: collection.userId, active: true }, orderBy: { order: "asc" } }),
    db.taxRate.findMany({ where: { userId: collection.userId, active: true } }),
  ]);
  const selection = body.shipping && typeof body.shipping === "object" ? (body.shipping as Record<string, string>) : {};
  // Store build (S46): a real address form. Country and region come from it
  // when given, so shipping methods, tax and the lab all see the same place.
  const customerNameEarly = typeof body.customerName === "string" ? body.customerName.trim() : "";
  const shipTo = readShipTo(body.shipTo, customerNameEarly);
  const country = shipTo.country || (typeof body.country === "string" ? body.country.trim().toUpperCase().slice(0, 2) : "");
  const region = shipTo.region || (typeof body.region === "string" ? body.region.trim().toUpperCase().slice(0, 10) : "");
  const shippingQuote = quoteShipping(
    lines.map((l) => ({ ...l, selfFulfilled: l.selfFulfilled !== false })),
    methods,
    selection,
    country
  );
  const physicalGroups = shippingQuote.groups;
  // S47: the order is collected in person when every shipped group uses a pickup option.
  const pickup = physicalGroups.length > 0 && physicalGroups.every((g) => g.pickup);
  const shipCountryError =
    physicalGroups.length > 0 && !pickup && country && !shipsTo(storeProfile.shipCountries, country)
      ? `Sorry, this store does not ship to ${countryName(country)}.${physicalGroups.some((g) => g.options.some((o) => o.pickup)) ? " You can choose pickup instead." : ""}`
      : "";
  let tax = resolveTax(storeProfile, manualRates, country, region);

  const productNames = Object.fromEntries(collection.priceSheet.products.map((p) => [p.id, p.name]));
  const baseInput = {
    lines,
    coupon,
    couponError,
    productNames,
    taxEnabled: storeProfile.taxEnabled,
    taxRate: tax.ratePct,
    shippingCents: shippingQuote.total,
    taxShipping: storeProfile.taxShipping,
  };
  // Store build (S49): with automatic tax switched on and Stripe Tax connected,
  // Stripe works out the exact tax for the delivery address. If it cannot
  // (no address yet, Stripe unreachable) the built-in rate table is used and
  // the order records which one applied.
  let taxSource = storeProfile.taxEnabled ? (storeProfile.taxMode === "MANUAL" ? "MANUAL" : "TABLE") : "";
  let taxCalcId = "";
  let taxCentsOverride: number | null = null;
  let taxNote = "";
  if (storeProfile.taxEnabled && storeProfile.taxMode === "STRIPE") {
    if (!stripeTaxReady()) taxNote = "Automatic tax through Stripe is not connected yet, so the built-in rates are used.";
    else if (country) {
      const first = computeCheckout({ ...baseInput, giftCardBalance: null });
      const goods = first.subtotal;
      let left = first.discount;
      const quoteLines = lines.map((l, i) => {
        const gross = l.qty * l.unitCents;
        const off = i === lines.length - 1 ? left : goods > 0 ? Math.min(left, Math.round((first.discount * gross) / goods)) : 0;
        left -= off;
        return { reference: `${i + 1} ${l.productName}`, amountCents: Math.max(0, gross - off), digital: l.isDigital };
      });
      const setup = await chargeSetup(collection.userId);
      const quoted = await stripeTaxQuote({
        currency: storeProfile.currency,
        lines: quoteLines,
        shippingCents: first.shipping,
        address: pickup ? { country, region } : { line1: shipTo.line1, city: shipTo.city, region, postal: shipTo.postal, country },
        stripeAccount: setup.stripeAccount || undefined,
      });
      if ("error" in quoted) taxNote = "";
      else {
        taxCentsOverride = quoted.taxCents;
        taxCalcId = quoted.calcId;
        taxSource = "STRIPE";
        tax = { ...tax, label: quoted.label, ratePct: quoted.ratePct };
      }
    }
  }
  const checkoutInput = { ...baseInput, taxRate: tax.ratePct, taxCentsOverride };
  // Print credits only pay for printed products (never downloads, shipping or tax).
  let giftBalance = giftCard ? giftCard.balanceCents : null;
  if (giftCard && giftCard.kind === "PRINT_CREDIT") {
    const before = computeCheckout({ ...checkoutInput, giftCardBalance: null });
    const limit = printCreditLimitCents({ lines, discountCents: before.discount });
    if (limit <= 0) giftCardError = "This print credit can only be used on printed products";
    giftBalance = Math.min(giftCard.balanceCents, limit);
  }
  const totals = computeCheckout({ ...checkoutInput, giftCardBalance: giftBalance, giftCardError });

  // Minimum order: goods after any coupon, before shipping, tax and gift cards.
  const shortfall = minimumOrderShortfall(totals.subtotal - totals.discount, storeProfile.minOrderCents);
  const minOrderError = shortfall > 0
    ? `The minimum order is ${formatStoreMoney(storeProfile.minOrderCents, storeProfile.currency)}. Add ${formatStoreMoney(shortfall, storeProfile.currency)} more to check out.`
    : "";

  // Ways to pay: card and wallets through Stripe and PayPal only when they are
  // connected and switched on; otherwise the photographer arranges payment.
  const pay = await orderPayOptions(collection.userId);
  const paymentMethods = [
    ...(pay.card ? [{ id: "card", label: "Card, Apple Pay or Google Pay", instructions: "" }] : []),
    ...(pay.paypal ? [{ id: "paypal", label: "PayPal", instructions: "" }] : []),
    ...(pay.offline ? [{ id: "offline", label: "Pay offline", instructions: storeProfile.offlineInstructions }] : []),
  ];
  const onlinePaymentEnabled = pay.card || pay.paypal;
  const meta = {
    shippingGroups: shippingQuote.groups,
    taxLabel: tax.label,
    taxRatePct: tax.ratePct,
    taxSource,
    taxNote,
    pickup,
    shipCountries: shipCountryList(storeProfile.shipCountries),
    shipCountryError,
    paymentMethods,
    onlinePaymentEnabled,
    paymentsMode: pay.mode,
    minOrderCents: storeProfile.minOrderCents,
    minOrderShortfallCents: shortfall,
    minOrderError,
    giftCardKind: giftCard?.kind ?? "",
    currency: storeProfile.currency,
  };

  if (!body.confirm) {
    return NextResponse.json({ totals, ...meta, digitalLicense: storeProfile.digitalLicense });
  }

  // ---- Confirm: validate customer, create the unpaid order ----
  if (totals.couponError) return NextResponse.json({ error: totals.couponError }, { status: 400 });
  if (totals.giftCardError) return NextResponse.json({ error: totals.giftCardError }, { status: 400 });
  if (minOrderError) return NextResponse.json({ error: minOrderError }, { status: 400 });

  // Plans build (P18): when the studio asks clients to agree to its policies, the order is refused without the tick.
  const studioPolicies = parsePolicies(collection.user.galleryPolicies);
  if (studioPolicies.requireAccept && body.acceptPolicies !== true) {
    return NextResponse.json({ error: "Please tick the box to agree to the terms and policies." }, { status: 400 });
  }
  const policyNote = studioPolicies.requireAccept ? `Agreed to the studio terms and policies on ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC.` : "";

  const customerName = typeof body.customerName === "string" ? body.customerName.trim() : "";
  const customerEmail = typeof body.customerEmail === "string" ? body.customerEmail.trim().toLowerCase() : "";
  const hasPhysicalEarly = lines.some((l) => !l.isDigital) || extraItems.some((e) => !e.isDigital);
  const structured = Boolean(body.shipTo && typeof body.shipTo === "object");
  if (hasPhysicalEarly && !pickup && structured) {
    const problem = shipToProblem(shipTo);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  }
  if (shipCountryError) return NextResponse.json({ error: shipCountryError }, { status: 400 });
  const pickupOption = pickup ? physicalGroups.flatMap((g) => g.options).find((o) => o.pickup && physicalGroups.some((g) => g.selectedId === o.id)) : undefined;
  const shippingAddress = pickup
    ? `Pickup${pickupOption?.pickupAddress ? `: ${pickupOption.pickupAddress}` : ""}`
    : structured
      ? shipToText(shipTo)
      : typeof body.shippingAddress === "string" ? body.shippingAddress.trim() : "";
  if (!customerName || !/.+@.+\..+/.test(customerEmail)) {
    return NextResponse.json({ error: "Please enter your name and a valid email" }, { status: 400 });
  }
  const hasPhysical = lines.some((l) => !l.isDigital) || extraItems.some((e) => !e.isDigital);
  if (storeProfile.taxEnabled && storeProfile.taxMode !== "MANUAL" && !country) {
    return NextResponse.json({ error: "Please choose your country and state or province for tax" }, { status: 400 });
  }
  // The client only chooses HOW to pay, from the methods that are really
  // available. Only a server-computed zero balance (fully covered by a
  // validated coupon or gift card) skips AWAITING_PAYMENT.
  const awaiting = totals.total > 0;
  const wanted = typeof body.paymentMethod === "string" ? body.paymentMethod : "";
  const chosen = paymentMethods.find((m) => m.id === wanted)?.id ?? paymentMethods[0].id;
  const paymentMethod = awaiting ? chosen : totals.giftCard > 0 ? (giftCard?.kind === "PRINT_CREDIT" ? "print credit" : "gift card") : "coupon";
  if (awaiting && chosen === "card" && totals.total < 50) {
    return NextResponse.json({ error: "Card payments need to be at least $0.50. Please choose another way to pay." }, { status: 400 });
  }
  if (hasPhysical && !shippingAddress) {
    return NextResponse.json({ error: "A shipping address is required for print orders" }, { status: 400 });
  }

  const selfCount =
    lines.filter((l) => !l.isDigital && products.get(l.productId)?.selfFulfilled).length +
    extraItems.filter((e) => !e.isDigital && e.selfFulfilled).length;
  const labCount =
    lines.filter((l) => !l.isDigital && !products.get(l.productId)?.selfFulfilled).length +
    extraItems.filter((e) => !e.isDigital && !e.selfFulfilled).length;
  const fulfillment = !hasPhysical ? "DIGITAL" : labCount === 0 ? "SELF" : selfCount === 0 ? "LAB" : "MIXED";

  const order = await db.order.create({
    data: {
      userId: collection.userId,
      collectionId: collection.id,
      number: await nextOrderNumber(collection.userId),
      status: "NEW",
      customerName,
      customerEmail,
      shippingAddress,
      subtotalCents: totals.subtotal,
      discountCents: totals.discount,
      shippingCents: totals.shipping,
      taxCents: totals.tax,
      giftCardCents: totals.giftCard,
      totalCents: totals.total,
      couponCode: coupon ? coupon.code : "",
      giftCardCode: giftCard ? giftCard.code : "",
      paymentMethod,
      notes: policyNote,
      paymentStatus: awaiting ? "AWAITING_PAYMENT" : "PAID",
      shippingMethod: shippingQuote.groups.map((g) => `${g.label}: ${g.selectedName}`).join("; "),
      shippingCountry: country,
      shippingRegion: region,
      taxLabel: totals.tax > 0 ? tax.label : "",
      taxSource: totals.tax > 0 || taxSource === "STRIPE" ? taxSource : "",
      taxCalcId,
      shipTo: structured && !pickup ? JSON.stringify(shipTo) : "",
      pickup,
      // S27: lab items wait this long after the order so the photographer can review or retouch first.
      labHoldUntil: labCount > 0 ? holdUntil(new Date(), storeProfile.orderDelayHours) : null,
      fulfillment,
      items: {
        create: [
          ...lines.map((l, i) => ({
            photoIds: designs.get(i)?.data.slots.join(",") ?? "",
            productId: l.productId,
            productName: l.productName,
            variantName: l.variantName,
            category: l.category,
            photoId: l.photoId,
            photoUrl: l.photoUrl,
            photoName: l.photoName,
            qty: l.qty,
            unitCents: l.unitCents,
            frameName: l.frameName ?? "",
            // offline orders get their links once the photographer marks them paid
            downloadToken: l.isDigital && !awaiting ? newDownloadToken() : null,
            downloadExpires: l.isDigital && !awaiting ? downloadExpiry() : null,
          })),
          // Package components ride along as their own items at $0.
          ...extraItems.map((e) => ({
            productId: e.productId,
            productName: e.productName,
            variantName: e.variantName,
            category: e.category,
            photoId: e.photoId,
            photoUrl: e.photoUrl,
            photoName: e.photoName,
            qty: e.qty,
            unitCents: 0,
            frameName: "",
            downloadToken: e.isDigital && !awaiting ? newDownloadToken() : null,
            downloadExpires: e.isDigital && !awaiting ? downloadExpiry() : null,
          })),
        ],
      },
    },
    include: { items: true },
  });

  // Night build (Pricing lane): snapshot the payout maths (lab costs,
  // processor fee, plan commission on the subtotal after discounts, payout).
  await settleOrderMaths(order.id);

  // Save each design and make its print file, so the lab (or the studio)
  // prints exactly what the client approved.
  for (const [i, d] of Array.from(designs.entries())) {
    const item = order.items[i];
    if (!item) continue;
    const saved = await db.storeDesign.create({
      data: { userId: collection.userId, collectionId: collection.id, productId: d.productId, variantId: d.variantId, kind: d.kind, layoutId: d.layoutId, dataJson: JSON.stringify(d.data) },
    });
    const printFileUrl = await ensurePrintFile(saved.id, item.variantName);
    await db.orderItem.update({ where: { id: item.id }, data: { designId: saved.id, printFileUrl } });
  }

  if (!awaiting && taxCalcId) {
    await import("@/lib/store-tax").then((m) => m.recordStripeTax(order.id)).catch(() => "");
  }
  if (coupon) {
    await db.coupon.update({ where: { id: coupon.id }, data: { useCount: { increment: 1 } } });
  }
  if (giftCard && totals.giftCard > 0) {
    await db.giftCard.update({
      where: { id: giftCard.id },
      data: { balanceCents: { decrement: totals.giftCard } },
    });
  }

  // Lab fulfillment: generate + store the complete lab order payload, then
  // attempt to send it when a lab is connected (stays queued otherwise).
  let labNote = "";
  if (labCount > 0) {
    const labOrder = await createLabOrder(order.id);
    if (labOrder && !awaiting) {
      // Honours the review hold: stays queued until the hold ends, then goes by itself.
      const result = await sendLabOrder(labOrder.id);
      labNote = result.detail;
    } else if (labOrder) {
      labNote = "held until the payment is received";
    }
  }

  // Self fulfilled and digital revenue is collected by the photographer
  // directly, recorded as a payout that settles when they mark the order paid.
  await createPayout({
    userId: collection.userId,
    orderId: order.id,
    amountCents: selfShareCents(
      order,
      lines.map((l) => ({ category: l.category, qty: l.qty, unitCents: l.unitCents, selfFulfilled: l.selfFulfilled !== false }))
    ),
    method: paymentMethod,
    awaiting,
    note: !awaiting ? "No payment due" : chosen === "offline" ? "Offline payment, collect directly from the client" : `Awaiting ${chosen === "paypal" ? "PayPal" : "card"} payment`,
  });

  // Online payment: open Stripe Checkout or PayPal for the saved order.
  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  const receiptPath = `/pay/order/${order.id}`;
  let checkoutUrl = "";
  let paymentError = "";
  if (awaiting && chosen !== "offline") {
    const started = chosen === "card" ? await startOrderCardCheckout(order.id, origin) : await startOrderPayPal(order.id, origin);
    if ("error" in started) paymentError = started.error;
    else checkoutUrl = started.url;
  }
  const payOnline = awaiting && chosen !== "offline";
  const money = (c: number) => formatStoreMoney(c, storeProfile.currency);

  await logActivity(
    collection.id,
    "ORDER",
    `Order ${order.number}, ${lines.length} item${lines.length === 1 ? "" : "s"}, ${fmtMoney(totals.total)}`,
    customerEmail
  );

  // Real order confirmation to the customer (incl. expiring download links).
  const businessName = collection.user.businessName || collection.user.name;
  const digitalItems = order.items.filter((i) => i.downloadToken);
  const confirmationMail = await sendMail({
    userId: collection.userId,
    to: customerEmail,
    subject: `Order ${order.number} confirmed, ${businessName}`,
    text: `Hi ${customerName},

Thank you for your order from "${collection.name}".

${[...lines, ...extraItems].map((l) => `- ${l.productName} (${l.variantName}${l.frameName ? `, ${l.frameName}` : ""}) x ${l.qty}, ${money(l.unitCents * l.qty)}`).join("\n")}

Subtotal: ${money(totals.subtotal)}${totals.discount ? `\nDiscount: -${money(totals.discount)}` : ""}${totals.shipping ? `\nShipping (${shippingQuote.groups.map((g) => g.selectedName).join(", ")}): ${money(totals.shipping)}` : ""}${totals.tax ? `\n${tax.label}: ${money(totals.tax)}` : ""}${totals.giftCard ? `\nGift card: -${money(totals.giftCard)}` : ""}
${
  payOnline
    ? `Total due: ${money(totals.total)}\n\nYou have not been charged yet. If you did not finish paying, you can pay here: ${absoluteUrl(receiptPath)}\nYour order is processed as soon as the payment goes through.`
    : awaiting
      ? `Total due: ${money(totals.total)}\n\nYou have not been charged.${onlinePaymentEnabled ? "" : " Payments are not connected yet, so you can't pay online here."}\nHow to pay: ${storeProfile.offlineInstructions || "the photographer will contact you with payment details"}.${order.items.some((i) => i.category === "DIGITAL") ? " Your download links are emailed once payment is received." : ""}`
      : `Total due: ${money(totals.total)}`
}
${
  digitalItems.length
    ? `\nYour digital downloads (links expire in 7 days):\n${digitalItems
        .map((i) => `- ${i.photoName}: ${absoluteUrl(`/api/store/download/${i.downloadToken}`)}`)
        .join("\n")}\n`
    : ""
}
${businessName}`,
  });

  await logStudioMessage(collection.userId, {
    kind: "PAYMENT",
    name: customerName,
    email: customerEmail,
    subject: `New store order ${order.number}, ${fmtMoney(totals.total)}`,
    body: `${customerName} ordered ${lines.length} item${lines.length === 1 ? "" : "s"} from “${collection.name}” (${fmtMoney(totals.total)} ${awaiting ? "due, not yet paid" : "due"}${totals.giftCard ? `, ${fmtMoney(totals.giftCard)} by gift card` : ""}). Fulfillment: ${fulfillment}.${labNote ? ` Lab: ${labNote}.` : ""}`,
    meta: `${!awaiting ? "No payment due" : chosen === "offline" ? "Offline payment, awaiting" : `Awaiting ${chosen === "paypal" ? "PayPal" : "card"} payment`} · store · confirmation ${deliveryNote(confirmationMail)}`,
    read: false,
  });

  return NextResponse.json({
    orderNumber: order.number,
    orderId: order.id,
    receiptUrl: receiptPath,
    checkoutUrl,
    paymentError,
    totals,
    ...meta,
    paymentMethod,
    pickupAddress: pickupOption?.pickupAddress ?? "",
    pickupNote: pickupOption?.pickupNote ?? "",
    awaitingPayment: awaiting,
    offlineInstructions: awaiting && chosen === "offline" ? storeProfile.offlineInstructions : "",
    emailDelivered: confirmationMail.sent,
    emailNote: deliveryNote(confirmationMail),
    digitalLicense: storeProfile.digitalLicense,
    downloads: order.items
      .filter((i) => i.downloadToken)
      .map((i) => ({
        photoName: i.photoName,
        productName: i.productName,
        url: `/api/store/download/${i.downloadToken}`,
        expires: i.downloadExpires?.toISOString() ?? "",
      })),
  });
}

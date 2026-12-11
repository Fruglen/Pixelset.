import { db } from "./db";
import { createLabOrder, parseAddress } from "./lab";
import { labConnection, LAB_NOT_CONNECTED } from "./labs";
import { createStripeCheckout, getStripeCheckout, processorTag, stripeMode } from "./processors";
import { getStoreProfile, nextOrderNumber } from "./store";
import { completeOrderPayment } from "./store-orders";

// Store build 2026-12-11 (S25): a photographer orders prints for themselves
// at the lab's price, with no markup, no commission and no client involved.
// The order is paid to Pixora by card (Stripe Checkout on Pixora's own
// account, because Pixora's lab account is the one the lab bills), goes to
// the lab the moment the payment is confirmed, and ships to the studio.

export const AT_COST_NO_PAYMENTS = "Payments not connected yet";

export interface AtCostLine {
  productId: string;
  variantId: string;
  photoId: string;
  qty: number;
}

export interface AtCostQuote {
  lines: { productId: string; variantId: string; photoId: string; qty: number; productName: string; variantName: string; photoName: string; photoUrl: string; category: string; unitCents: number }[];
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  currency: string;
  studioAddress: string;
  problems: string[];
  lab: { connected: boolean; label: string; note: string };
  payments: { ready: boolean; mode: "test" | "live" | null };
}

/** What the lab's delivery to the studio costs: the cheapest lab shipping rate the store has set. */
async function studioShippingCents(userId: string): Promise<number> {
  const methods = await db.shippingMethod.findMany({ where: { userId, active: true, kind: "SHIP", appliesTo: { in: ["LAB", "ALL"] } } });
  if (methods.length === 0) return 0;
  return Math.min(...methods.map((m) => m.baseCents));
}

export async function quoteAtCost(userId: string, collectionId: string, raw: AtCostLine[]): Promise<AtCostQuote | { error: string }> {
  const collection = await db.collection.findFirst({ where: { id: collectionId, userId }, select: { id: true } });
  if (!collection) return { error: "Gallery not found" };
  const store = await getStoreProfile(userId);
  const studio = parseAddress(store.studioAddress);
  const problems: string[] = [];
  const lines: AtCostQuote["lines"] = [];
  for (const l of raw.slice(0, 100)) {
    const qty = Math.max(1, Math.min(99, Math.floor(Number(l.qty) || 1)));
    const [product, photo] = await Promise.all([
      db.product.findFirst({ where: { id: l.productId, priceSheet: { userId } }, include: { variants: true } }),
      db.photo.findFirst({ where: { id: l.photoId, collectionId: collection.id }, select: { id: true, filename: true, url: true, mediaType: true } }),
    ]);
    const variant = product?.variants.find((v) => v.id === l.variantId);
    if (!product || !variant || !photo) return { error: "One of the items could not be found. Refresh and try again." };
    if (photo.mediaType === "VIDEO") return { error: "Videos cannot be printed." };
    if (product.category === "DIGITAL" || product.selfFulfilled) return { error: `${product.name} is not printed by the lab.` };
    if (variant.labCostCents <= 0) {
      problems.push(`${product.name} ${variant.name} has no lab cost yet. Add it on the price sheet so it can be ordered at cost.`);
      continue;
    }
    lines.push({ productId: product.id, variantId: variant.id, photoId: photo.id, qty, productName: product.name, variantName: variant.name, photoName: photo.filename, photoUrl: photo.url, category: product.category, unitCents: variant.labCostCents });
  }
  if (!studio.line1 || !studio.city) problems.push("Add your studio address in Store settings. At-cost orders are delivered there.");
  const conn = labConnection({ ...store, labEnabled: true }, studio.country || "US");
  const subtotalCents = lines.reduce((s, l) => s + l.unitCents * l.qty, 0);
  const shippingCents = lines.length ? await studioShippingCents(userId) : 0;
  return {
    lines,
    subtotalCents,
    shippingCents,
    totalCents: subtotalCents + shippingCents,
    currency: store.currency,
    studioAddress: [studio.name, studio.line1, studio.line2, studio.city, studio.region, studio.postal, studio.country].filter(Boolean).join(", "),
    problems: Array.from(new Set(problems)),
    lab: { connected: conn.connected, label: conn.label, note: conn.note },
    payments: { ready: !!process.env.STRIPE_SECRET_KEY, mode: stripeMode() },
  };
}

/** Save the order and open the card page. Nothing is sent to the lab until the payment is confirmed. */
export async function startAtCostOrder(userId: string, collectionId: string, raw: AtCostLine[], origin: string): Promise<{ orderId: string; url: string } | { error: string; status: number }> {
  const quote = await quoteAtCost(userId, collectionId, raw);
  if ("error" in quote) return { error: quote.error, status: 400 };
  if (quote.problems.length) return { error: quote.problems[0], status: 400 };
  if (quote.lines.length === 0) return { error: "Choose at least one photo and size.", status: 400 };
  if (!quote.lab.connected) return { error: `${LAB_NOT_CONNECTED}. ${quote.lab.note}`, status: 409 };
  if (!quote.payments.ready) return { error: `${AT_COST_NO_PAYMENTS}. You have not been charged and nothing was ordered.`, status: 409 };
  const user = await db.user.findUnique({ where: { id: userId }, select: { name: true, businessName: true, email: true } });
  if (!user) return { error: "Unauthorized", status: 401 };
  const store = await getStoreProfile(userId);
  const studio = parseAddress(store.studioAddress);
  const order = await db.order.create({
    data: {
      userId,
      collectionId,
      number: await nextOrderNumber(userId),
      status: "NEW",
      atCost: true,
      customerName: user.businessName || user.name,
      customerEmail: user.email,
      shippingAddress: quote.studioAddress,
      shipTo: JSON.stringify(studio),
      shippingCountry: studio.country || "US",
      shippingRegion: studio.region || "",
      shippingMethod: "Lab delivery to the studio",
      subtotalCents: quote.subtotalCents,
      shippingCents: quote.shippingCents,
      totalCents: quote.totalCents,
      labCostCents: quote.subtotalCents,
      paymentMethod: "card",
      paymentStatus: "AWAITING_PAYMENT",
      fulfillment: "LAB",
      notes: "Ordered by the studio at lab cost.",
      items: {
        create: quote.lines.map((l) => ({ productId: l.productId, photoId: l.photoId, productName: l.productName, variantName: l.variantName, category: l.category, photoName: l.photoName, photoUrl: l.photoUrl, qty: l.qty, unitCents: l.unitCents, frameName: "" })),
      },
    },
  });
  await createLabOrder(order.id);
  const out = await createStripeCheckout({
    lines: [...quote.lines.map((l) => ({ name: `${l.productName} ${l.variantName} (${l.photoName})`, amountCents: l.unitCents, quantity: l.qty })), ...(quote.shippingCents > 0 ? [{ name: "Delivery to the studio", amountCents: quote.shippingCents }] : [])],
    currency: quote.currency,
    description: `At-cost order ${order.number}`,
    successUrl: `${origin}/store/orders/${order.id}?session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${origin}/store/at-cost?cancelled=${order.id}`,
    customerEmail: user.email,
    metadata: { kind: "order", orderId: order.id, orderNumber: order.number, atCost: "1" },
  });
  if ("error" in out) {
    await cancelAtCost(order.id);
    return { error: `${out.error} Nothing was ordered.`, status: 502 };
  }
  await db.order.update({ where: { id: order.id }, data: { stripeSessionId: out.id, processor: processorTag(undefined) } });
  return { orderId: order.id, url: out.url };
}

async function cancelAtCost(orderId: string) {
  await db.order.updateMany({ where: { id: orderId, atCost: true, paymentStatus: "AWAITING_PAYMENT" }, data: { status: "CANCELLED" } });
  await db.labOrder.updateMany({ where: { orderId, status: "QUEUED" }, data: { status: "CANCELLED" } });
}

/** The photographer backed out of the card page: cancel the unpaid order. */
export async function cancelAtCostOrder(userId: string, orderId: string): Promise<boolean> {
  const order = await db.order.findFirst({ where: { id: orderId, userId, atCost: true, paymentStatus: "AWAITING_PAYMENT" } });
  if (!order) return false;
  await cancelAtCost(order.id);
  return true;
}

/** Back from the card page: ask Stripe, and if it is paid, send the order to the lab. */
export async function confirmAtCostOrder(userId: string, orderId: string, sessionId?: string): Promise<boolean> {
  const order = await db.order.findFirst({ where: { id: orderId, userId, atCost: true } });
  if (!order || order.paymentStatus !== "AWAITING_PAYMENT" || order.status === "CANCELLED") return false;
  if (!order.stripeSessionId || (sessionId && sessionId !== order.stripeSessionId)) return false;
  const s = await getStripeCheckout(order.stripeSessionId, undefined);
  if ("error" in s || !s.paid || s.metadata.orderId !== order.id || s.amountTotal !== order.totalCents) return false;
  await completeOrderPayment(order.id, { method: "card", processor: processorTag(undefined), ref: s.paymentIntent || s.id, sessionId: s.id });
  return true;
}

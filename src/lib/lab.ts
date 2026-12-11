import { db } from "./db";
import { absoluteUrl, appBaseUrl, deliveryNote, sendMail } from "./mailer";
import { LAB_NOT_CONNECTED, labConnection, labProvider, pickLab, type LabAddress, type LabJob, type LabStatusUpdate } from "./labs";

// Print lab fulfilment (store build 2026-12-11).
//
// A store order with lab-printed items gets a LabOrder row. Once the order is
// paid and its review hold (Store settings > Order delay) has passed, the lab
// order is sent to the lab that serves the delivery country, through that
// lab's provider in src/lib/labs. Status comes back by signed messages from
// the lab and can be re-read on demand. Self-printed items in the same order
// stay with the photographer (mixed fulfilment).
//
// No lab keys on the server = nothing is sent: the lab order stays QUEUED and
// every screen says "Lab not connected yet".

export const LAB_STATUSES = ["QUEUED", "SENT", "IN_PRODUCTION", "SHIPPED", "DELIVERED", "REPRINT_REQUESTED", "REJECTED", "CANCELLED"] as const;

export const LAB_STATUS_LABELS: Record<string, string> = {
  QUEUED: "Waiting to be sent",
  SENT: "Sent to lab",
  IN_PRODUCTION: "Being printed",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
  REPRINT_REQUESTED: "Reprint waiting to be sent",
  REJECTED: "Lab needs a fix",
  CANCELLED: "Cancelled at the lab",
};

export const HOLD_CHOICES = [0, 6, 12, 24, 48, 72, 168] as const;

export function holdLabel(hours: number): string {
  if (hours <= 0) return "No hold, send straight away";
  if (hours < 24) return `${hours} hours`;
  return hours === 24 ? "1 day" : `${hours / 24} days`;
}

/** When a new order's lab items may be sent. */
export function holdUntil(placedAt: Date, delayHours: number): Date | null {
  const h = Math.max(0, Math.min(168, Math.round(delayHours || 0)));
  return h > 0 ? new Date(placedAt.getTime() + h * 3600 * 1000) : null;
}

export interface LabSettings {
  labEnabled: boolean;
  labName: string;
  labEmail: string;
  labEndpoint: string;
  labProvider?: string;
  userId?: string;
}

function storeOf(p: { userId: string; labEnabled: boolean; labProvider: string; labEndpoint: string; labEmail: string } | null, userId: string) {
  return { userId, labEnabled: p?.labEnabled ?? false, labProvider: p?.labProvider ?? "", labEndpoint: p?.labEndpoint ?? "", labEmail: p?.labEmail ?? "" };
}

/** Kept for older callers: is a lab really reachable for this store. */
export function labConnected(settings: LabSettings, country = "US"): boolean {
  return labConnection({ userId: settings.userId ?? "", labEnabled: settings.labEnabled, labProvider: settings.labProvider ?? "", labEndpoint: settings.labEndpoint, labEmail: settings.labEmail }, country).connected;
}

export function labConnectionNote(settings: LabSettings, country = "US"): string {
  return labConnection({ userId: settings.userId ?? "", labEnabled: settings.labEnabled, labProvider: settings.labProvider ?? "", labEndpoint: settings.labEndpoint, labEmail: settings.labEmail }, country).note;
}

export function parseAddress(raw: string | null | undefined): Partial<LabAddress> {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== "object") return {};
    const s = (k: string) => (typeof v[k] === "string" ? v[k].trim().slice(0, 120) : "");
    return { name: s("name"), line1: s("line1"), line2: s("line2"), city: s("city"), region: s("region").toUpperCase(), postal: s("postal"), country: s("country").toUpperCase().slice(0, 2), phone: s("phone"), email: s("email") };
  } catch {
    return {};
  }
}

export function formatAddress(a: Partial<LabAddress>): string {
  return [a.line1, a.line2, [a.city, a.region, a.postal].filter(Boolean).join(", "), a.country].filter(Boolean).join("\n");
}

function parseOptions(raw: string): Record<string, string | number> {
  try {
    const v = JSON.parse(raw || "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Record<string, string | number> = {};
    for (const [k, val] of Object.entries(v)) if (typeof val === "string" || typeof val === "number") out[k.slice(0, 60)] = val;
    return out;
  } catch {
    return {};
  }
}

/**
 * Build the job a lab receives for the lab-printed items of an order, from the
 * order as it stands right now (so edits made during the review hold count).
 * Returns null when the order has nothing for a lab.
 */
export async function buildLabJob(orderId: string, labOrderId = "", opts: { reprint?: boolean } = {}): Promise<{ job: LabJob; providerId: string; problem: string } | null> {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { items: { include: { product: { include: { variants: true } } } }, user: true } });
  if (!order) return null;
  const labItems = order.items.filter((i) => i.category !== "DIGITAL" && i.product && !i.product.selfFulfilled);
  if (labItems.length === 0) return null;
  const profile = await db.storeProfile.findUnique({ where: { userId: order.userId } });
  const store = storeOf(profile, order.userId);
  const toStudio = order.pickup || order.atCost;
  const studio = parseAddress(profile?.studioAddress);
  const client = parseAddress(order.shipTo);
  const dest = toStudio ? studio : client;
  const studioName = order.user.businessName || order.user.name;
  const recipient: LabAddress = {
    name: (toStudio ? studio.name || studioName : client.name || order.customerName) || "",
    line1: dest.line1 ?? "",
    line2: dest.line2 ?? "",
    city: dest.city ?? "",
    region: dest.region ?? "",
    postal: dest.postal ?? "",
    country: dest.country || order.shippingCountry || "US",
    phone: dest.phone ?? "",
    email: toStudio ? order.user.email : order.customerEmail,
  };
  const provider = pickLab(store, recipient.country);
  let problem = "";
  if (!recipient.line1 || !recipient.city) {
    problem = toStudio
      ? "Add your studio address in Store settings so the lab knows where to send this order."
      : "This order has no full delivery address (street, city, postcode). Use Change order to add it, then send again.";
  }
  const colour = order.labColorCorrection === "on" ? true : order.labColorCorrection === "off" ? false : profile?.labColorCorrection ?? false;
  const packaging = order.labPackaging === "standard" ? "" : order.labPackaging || profile?.labPackaging || "";
  const offered = provider?.packaging.map((p) => p.id) ?? [];
  const job: LabJob = {
    labOrderId,
    orderId: order.id,
    reference: order.number,
    reprint: Boolean(opts.reprint),
    studioName,
    recipient,
    shipTo: toStudio ? "studio" : "client",
    speed: profile?.labShipSpeed === "expedited" || profile?.labShipSpeed === "express" ? profile.labShipSpeed : "economy",
    colorCorrection: colour,
    packaging: packaging && (offered.length === 0 || offered.includes(packaging)) ? packaging : "",
    callbackUrl: provider?.id === "prodigi" && process.env.LAB_WEBHOOK_SECRET ? `${appBaseUrl()}/api/store/lab-webhook/prodigi?key=${encodeURIComponent(process.env.LAB_WEBHOOK_SECRET)}` : "",
    items: labItems.map((i) => {
      const variant = i.product?.variants.find((v) => v.name === i.variantName || i.variantName.startsWith(`${v.name},`));
      const file = i.printFileUrl || i.photoUrl;
      return {
        name: i.productName,
        size: i.variantName,
        category: i.category,
        sku: variant?.labSku || i.product?.labSku || "",
        options: parseOptions(variant?.labOptions ?? ""),
        quantity: i.qty,
        imageUrl: absoluteUrl(file),
        imageUrls: [absoluteUrl(file)],
        filename: i.photoName,
        frame: i.frameName || "",
        crop: i.cropMode === "fit" ? "fit" : "fill",
      };
    }),
  };
  return { job, providerId: provider?.id ?? "", problem };
}

/** Older name, still used to show the payload on the order page. */
export async function buildLabPayload(orderId: string, opts: { reprint?: boolean } = {}): Promise<Record<string, unknown> | null> {
  const built = await buildLabJob(orderId, "", opts);
  return built ? ({ lab: labProvider(built.providerId)?.name ?? "", ...built.job } as unknown as Record<string, unknown>) : null;
}

/** Create a LabOrder row (QUEUED) for a store order. */
export async function createLabOrder(orderId: string, opts: { reprint?: boolean } = {}) {
  const built = await buildLabJob(orderId, "", opts);
  if (!built) return null;
  const name = labProvider(built.providerId)?.name ?? "";
  const labOrder = await db.labOrder.create({
    data: {
      orderId,
      lab: name || "Lab",
      provider: built.providerId,
      payload: JSON.stringify(built.job, null, 2),
      isReprint: Boolean(opts.reprint),
      status: opts.reprint ? "REPRINT_REQUESTED" : "QUEUED",
    },
  });
  await recordLabEvent(labOrder.id, labOrder.status, opts.reprint ? "Reprint prepared" : "Lab order prepared", "SYSTEM");
  return labOrder;
}

export interface LabSendResult {
  sent: boolean;
  held?: boolean;
  detail: string;
}

/**
 * Send a waiting lab order to its lab. Honest either way: with no lab
 * connected, an unpaid order or a review hold still running, it stays queued
 * and the reason is returned. `force` skips only the review hold.
 */
export async function sendLabOrder(labOrderId: string, opts: { force?: boolean } = {}): Promise<LabSendResult> {
  const labOrder = await db.labOrder.findUnique({ where: { id: labOrderId }, include: { order: true } });
  if (!labOrder) return { sent: false, detail: "Lab order not found" };
  const order = labOrder.order;
  if (!["QUEUED", "REPRINT_REQUESTED", "REJECTED"].includes(labOrder.status)) return { sent: false, detail: "This lab order was already sent." };
  if (order.status === "CANCELLED") return { sent: false, detail: "The order was cancelled, so nothing was sent to the lab." };
  if (order.paymentStatus === "AWAITING_PAYMENT") return { sent: false, detail: "Waiting for payment. The lab order is sent as soon as the order is paid." };
  if (!opts.force && order.labHoldUntil && order.labHoldUntil.getTime() > Date.now()) {
    return { sent: false, held: true, detail: `On hold for your review until ${order.labHoldUntil.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}. It is sent to the lab automatically after that, or press Send now.` };
  }
  const built = await buildLabJob(order.id, labOrder.id, { reprint: labOrder.isReprint });
  if (!built) return { sent: false, detail: "This order has no lab-printed items." };
  const profile = await db.storeProfile.findUnique({ where: { userId: order.userId } });
  const store = storeOf(profile, order.userId);
  const conn = labConnection(store, built.job.recipient.country);
  const keep = async (detail: string) => {
    await db.labOrder.update({ where: { id: labOrder.id }, data: { response: detail, payload: JSON.stringify(built.job, null, 2), provider: built.providerId, lab: conn.provider?.name ?? labOrder.lab } });
    return { sent: false, detail };
  };
  if (!conn.connected || !conn.provider) return keep(`${LAB_NOT_CONNECTED}. ${conn.note}`);
  if (built.problem) return keep(built.problem);

  // Claim it so a button press and the timed job cannot both send the same order.
  const claim = await db.labOrder.updateMany({ where: { id: labOrder.id, status: labOrder.status, sentAt: labOrder.isReprint || labOrder.status === "REJECTED" ? undefined : null }, data: { sentAt: new Date() } });
  if (claim.count === 0) return { sent: false, detail: "This lab order is already being sent." };
  let result;
  try {
    result = await conn.provider.submit(built.job, store);
  } catch (e) {
    result = { ok: false, detail: `Could not reach ${conn.provider.name}: ${e instanceof Error ? e.message : String(e)}. Nothing was ordered; try again in a moment.` };
  }
  if (!result.ok) {
    await db.labOrder.update({ where: { id: labOrder.id }, data: { sentAt: labOrder.sentAt, response: result.detail, payload: JSON.stringify(built.job, null, 2), provider: conn.provider.id, lab: conn.provider.name } });
    await recordLabEvent(labOrder.id, labOrder.status, `Not sent: ${result.detail}`, "SYSTEM");
    return { sent: false, detail: result.detail };
  }
  await db.labOrder.update({
    where: { id: labOrder.id },
    data: {
      status: result.status === "REJECTED" ? "REJECTED" : "SENT",
      sentAt: new Date(),
      response: (result.raw || result.detail).slice(0, 4000),
      labReference: result.reference ?? "",
      provider: conn.provider.id,
      lab: conn.provider.name,
      payload: JSON.stringify(built.job, null, 2),
      ...(result.costCents ? { costCents: result.costCents } : {}),
    },
  });
  await recordLabEvent(labOrder.id, "SENT", result.detail, "SYSTEM");
  await syncOrderFromLab(order.id);
  return { sent: true, detail: result.detail };
}

/** Send every paid lab order whose review hold has passed. Run by the timed job and when the orders pages open. */
export async function releaseDueLabOrders(userId?: string): Promise<{ id: string; orderNumber: string; sent: boolean; detail: string }[]> {
  const due = await db.labOrder.findMany({
    where: {
      status: { in: ["QUEUED", "REPRINT_REQUESTED"] },
      sentAt: null,
      order: { ...(userId ? { userId } : {}), status: { not: "CANCELLED" }, paymentStatus: { not: "AWAITING_PAYMENT" }, OR: [{ labHoldUntil: null }, { labHoldUntil: { lte: new Date() } }] },
    },
    include: { order: { select: { number: true, userId: true } } },
    take: 50,
  });
  const out = [];
  for (const lo of due) {
    const profile = await db.storeProfile.findUnique({ where: { userId: lo.order.userId } });
    // Nothing to do while no lab is connected: leave it queued without noise.
    if (!labConnection(storeOf(profile, lo.order.userId)).connected && (profile?.labProvider || "auto") !== "auto") continue;
    const r = await sendLabOrder(lo.id);
    out.push({ id: lo.id, orderNumber: lo.order.number, sent: r.sent, detail: r.detail });
  }
  return out;
}

/** Ask the lab where an order is and apply what it says. */
export async function refreshLabOrder(labOrderId: string): Promise<{ ok: boolean; detail: string }> {
  const lo = await db.labOrder.findUnique({ where: { id: labOrderId } });
  if (!lo) return { ok: false, detail: "Lab order not found" };
  const provider = labProvider(lo.provider);
  if (!provider?.refresh) return { ok: false, detail: "This lab does not report progress by itself. Update the status here when the lab tells you." };
  if (!lo.labReference) return { ok: false, detail: "This lab order has not been sent yet." };
  if (provider.mode() === null) return { ok: false, detail: `${LAB_NOT_CONNECTED}.` };
  let update: LabStatusUpdate | null = null;
  try {
    update = await provider.refresh(lo.labReference);
  } catch {
    update = null;
  }
  await db.labOrder.update({ where: { id: lo.id }, data: { checkedAt: new Date() } });
  if (!update) return { ok: false, detail: `${provider.name} did not answer. Try again in a moment.` };
  await applyLabUpdate(lo.id, update, "LAB");
  return { ok: true, detail: `${provider.name}: ${LAB_STATUS_LABELS[update.status] ?? update.status}` };
}

// ---------------------------------------------------------------- timeline

export async function recordLabEvent(labOrderId: string, status: string, note: string, source: "SYSTEM" | "PHOTOGRAPHER" | "LAB") {
  return db.labOrderEvent.create({ data: { labOrderId, status, note: note.slice(0, 1000), source } });
}

/** Normalise a lab's status word (messages send e.g. "in_production", "Shipped"). */
export function normaliseLabStatus(raw: string): string | null {
  const v = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  const aliases: Record<string, string> = {
    RECEIVED: "SENT",
    ACCEPTED: "SENT",
    PRINTING: "IN_PRODUCTION",
    PRODUCTION: "IN_PRODUCTION",
    PACKAGED: "IN_PRODUCTION",
    IN_TRANSIT: "SHIPPED",
    COMPLETE: "DELIVERED",
    COMPLETED: "DELIVERED",
    REPRINT: "REPRINT_REQUESTED",
    FAILED: "REJECTED",
    ERROR: "REJECTED",
    CANCELED: "CANCELLED",
  };
  const s = aliases[v] ?? v;
  return (LAB_STATUSES as readonly string[]).includes(s) ? s : null;
}

const RANK: Record<string, number> = { QUEUED: 0, REPRINT_REQUESTED: 0, SENT: 1, IN_PRODUCTION: 2, SHIPPED: 3, DELIVERED: 4 };

/** Apply a status message from a lab. Late or repeated messages never move an order backwards. */
export async function applyLabUpdate(labOrderId: string, u: LabStatusUpdate, source: "SYSTEM" | "LAB" = "LAB") {
  const lo = await db.labOrder.findUnique({ where: { id: labOrderId } });
  if (!lo) return null;
  const extra: Record<string, unknown> = {};
  if (u.trackingUrl) extra.trackingUrl = u.trackingUrl.slice(0, 500);
  if (u.costCents) extra.costCents = u.costCents;
  if (u.reference && u.reference !== lo.labReference && lo.provider === "whcc") extra.response = `${lo.response}\nconfirmation:${u.reference}`.slice(0, 4000);
  if (Object.keys(extra).length) await db.labOrder.update({ where: { id: lo.id }, data: extra });
  const same = lo.status === u.status && (!u.trackingNumber || u.trackingNumber === lo.trackingNumber);
  const backwards = u.status in RANK && lo.status in RANK && RANK[u.status] < RANK[lo.status];
  if (same || backwards) return { ok: true, changed: false };
  await applyLabStatus(lo.id, u.status, { source, note: u.note, trackingNumber: u.trackingNumber || undefined, carrier: u.carrier || undefined });
  return { ok: true, changed: true };
}

/**
 * Move a lab order to a new status, write the timeline event, store tracking,
 * roll the store order status up, and tell people: the client when it ships,
 * the photographer when the lab refuses or cancels it.
 */
export async function applyLabStatus(
  labOrderId: string,
  status: string,
  opts: { note?: string; source: "SYSTEM" | "PHOTOGRAPHER" | "LAB"; trackingNumber?: string; carrier?: string }
) {
  const labOrder = await db.labOrder.findUnique({ where: { id: labOrderId }, include: { order: { include: { user: true, collection: true } } } });
  if (!labOrder) return null;
  const data: Record<string, unknown> = { status };
  if (opts.trackingNumber !== undefined) data.trackingNumber = opts.trackingNumber.trim();
  if (opts.carrier !== undefined) data.carrier = opts.carrier.trim();
  if (status === "SENT" && !labOrder.sentAt) data.sentAt = new Date();
  await db.labOrder.update({ where: { id: labOrderId }, data });
  const tracking = opts.trackingNumber?.trim() || labOrder.trackingNumber;
  const carrier = opts.carrier?.trim() || labOrder.carrier;
  let note = opts.note?.trim() || "";
  if (status === "SHIPPED" && tracking) note = [note, `${carrier ? `${carrier} ` : ""}tracking ${tracking}`].filter(Boolean).join(", ");
  const order = labOrder.order;

  if (status === "SHIPPED" && labOrder.status !== "SHIPPED" && !order.atCost) {
    const brand = order.user.businessName || order.user.name;
    const fresh = await db.labOrder.findUnique({ where: { id: labOrderId }, select: { trackingUrl: true } });
    const mail = await sendMail({
      userId: order.userId,
      to: order.customerEmail,
      subject: order.pickup ? `Your order ${order.number} is on its way to the studio` : `Your order ${order.number} has shipped`,
      text: order.pickup
        ? `Hi ${order.customerName || "there"},\n\nYour prints have left the lab and are on their way to ${brand}. We will email you again as soon as they are ready to collect.\n\n${brand}`
        : `Hi ${order.customerName || "there"},\n\nGood news, your prints from ${order.collection?.name ? `"${order.collection.name}"` : "your gallery"} are on the way.${tracking ? `\n\nTracking: ${carrier ? `${carrier} ` : ""}${tracking}${fresh?.trackingUrl ? `\n${fresh.trackingUrl}` : ""}` : ""}\n\n${brand}`,
    });
    note = [note, `client email: ${deliveryNote(mail)}`].filter(Boolean).join(", ");
  }
  if ((status === "REJECTED" || status === "CANCELLED") && labOrder.status !== status) {
    const { notify } = await import("./notify");
    await notify(order.userId, "ORDER", status === "REJECTED" ? `The lab needs a fix on order ${order.number}` : `The lab cancelled order ${order.number}`, note || "Open the order to see what the lab said.", `/store/orders/${order.id}`).catch(() => undefined);
  }
  await recordLabEvent(labOrderId, status, note, opts.source);
  await syncOrderFromLab(labOrder.orderId);
  return { ok: true };
}

/** Roll lab progress up into the store order status. Mixed orders complete only when the photographer ships their own part. */
export async function syncOrderFromLab(orderId: string) {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { labOrders: true } });
  if (!order || order.status === "CANCELLED" || order.labOrders.length === 0) return;
  const live = order.labOrders.filter((l) => !(l.isReprint && l.status === "REPRINT_REQUESTED") && l.status !== "CANCELLED");
  const all = (s: string[]) => live.length > 0 && live.every((l) => s.includes(l.status));
  let next = order.status;
  if (all(["DELIVERED"]) && order.fulfillment === "LAB" && !order.pickup) next = "COMPLETED";
  else if (all(["SHIPPED", "DELIVERED"]) && order.fulfillment === "LAB" && !order.pickup) next = order.status === "COMPLETED" ? "COMPLETED" : "SHIPPED";
  else if (live.some((l) => ["SENT", "IN_PRODUCTION", "SHIPPED", "DELIVERED"].includes(l.status)) && order.status === "NEW") next = "PROCESSING";
  if (next !== order.status) await db.order.update({ where: { id: orderId }, data: { status: next } });
}

/** Find the lab order a WHCC message is about: by its confirmation id, else by asking WHCC about orders still waiting for one. */
export async function labOrderForWhcc(confirmationId: string) {
  const direct = await db.labOrder.findFirst({ where: { provider: "whcc", OR: [{ labReference: confirmationId }, { response: { contains: `confirmation:${confirmationId}` } }] } });
  if (direct) return direct;
  const waiting = await db.labOrder.findMany({ where: { provider: "whcc", status: { in: ["SENT", "IN_PRODUCTION"] }, labReference: { not: "" } }, orderBy: { createdAt: "desc" }, take: 25 });
  const whcc = labProvider("whcc");
  for (const lo of waiting) {
    if (lo.response.includes("confirmation:")) continue;
    const u = await whcc?.refresh?.(lo.labReference).catch(() => null);
    if (u?.reference) {
      await db.labOrder.update({ where: { id: lo.id }, data: { response: `${lo.response}\nconfirmation:${u.reference}`.slice(0, 4000) } });
      if (u.reference.split(", ").includes(confirmationId)) return lo;
    }
  }
  return null;
}

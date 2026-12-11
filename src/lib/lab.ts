import { db } from "./db";
import { absoluteUrl, deliveryNote, sendMail } from "./mailer";
import { formatDateTime } from "./utils";
import { readLabAccounts } from "./labs/accounts";
import { labIdFrom, labInfo } from "./labs/catalog";
import { labFileToken } from "./labs/files";
import { getAdapter } from "./labs/index";
import { buildLabSheet, holdUntilFor, readLabSheet, retryDelayMinutes, splitOrderItems } from "./labs/plan";
import type { LabDeps, LabId, LabJob, LabSheet, ShipTo } from "./labs/types";

// Lab fulfilment pipeline.
//
// Phase 5A built the payload, timeline and Prodigi call. Store build (labs
// builder), Dec 11 makes it a working feature:
//   - each lab-fulfilled item goes to the lab of its price sheet through that
//     lab's connector (src/lib/labs/*): WHCC and Prodigi by their published
//     APIs, the other labs by emailing the order sheet to the order address
//     the photographer typed in (S09, S10, S53);
//   - the photographer's own lab sign-ins come sealed from
//     StoreProfile.labAccounts;
//   - mixed orders send the lab only its items, and the photographer's half
//     keeps its own status (S13);
//   - colour correction from the price sheet is carried on each item (S24);
//   - the store's order delay holds a paid lab order until paid time + delay,
//     a cron sweep sends it when due, and the photographer can send it now
//     or edit it first (S27);
//   - white label packaging is mapped to each connector's real option (S28).

export const LAB_STATUSES = [
  "QUEUED",
  "SENT",
  "IN_PRODUCTION",
  "SHIPPED",
  "DELIVERED",
  "REPRINT_REQUESTED",
] as const;

export const LAB_STATUS_LABELS: Record<string, string> = {
  QUEUED: "Queued",
  SENT: "Sent to lab",
  IN_PRODUCTION: "In production",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
  REPRINT_REQUESTED: "Reprint requested",
  CANCELLED: "Cancelled",
};

/** The photographer's own half of a mixed order. */
export const SELF_STATUSES = ["NOT_STARTED", "IN_PRODUCTION", "SHIPPED", "DELIVERED"] as const;
export const SELF_STATUS_LABELS: Record<string, string> = {
  NOT_STARTED: "To do",
  IN_PRODUCTION: "Making it",
  SHIPPED: "Shipped or handed over",
  DELIVERED: "Delivered",
};
/** LabOrderEvent rows for the photographer's half use this key in labOrderId (no lab order row exists for it). */
export function selfHalfKey(orderId: string): string {
  return `self_${orderId}`;
}

type OrderForLab = NonNullable<Awaited<ReturnType<typeof loadOrderForLab>>>;

function loadOrderForLab(orderId: string) {
  return db.order.findUnique({
    where: { id: orderId },
    include: { items: { include: { product: { include: { priceSheet: true } } } }, user: true, labOrders: true },
  });
}

function splitFor(order: OrderForLab, defaultLab: string) {
  return splitOrderItems(
    order.items.map((i) => ({
      ...i,
      selfFulfilled: i.product ? i.product.selfFulfilled : null,
      lab: i.product?.priceSheet?.fulfillment === "LAB" ? i.product.priceSheet.lab : "",
    })),
    defaultLab
  );
}

function sheetFor(order: OrderForLab, lab: LabId, items: OrderForLab["items"], whiteLabel: boolean, reprint: boolean, shipTo?: ShipTo): LabSheet {
  return buildLabSheet({
    lab,
    order,
    items: items.map((i) => ({
      id: i.id,
      productName: i.productName,
      variantName: i.variantName,
      category: i.category,
      frameName: i.frameName,
      qty: i.qty,
      photoName: i.photoName,
      renderUrl: i.renderUrl,
      colorCorrect: i.colorCorrect,
      labSku: i.product?.labSku ?? "",
    })),
    studioName: order.user.businessName || order.user.name,
    studioEmail: order.user.email,
    whiteLabel,
    reprint,
    shipTo,
  });
}

/**
 * Create the lab order(s) for an order's lab-fulfilled items: one per lab,
 * each holding only that lab's items (QUEUED, or REPRINT_REQUESTED for a
 * reprint). Colour correction from the item's price sheet is carried onto
 * the order item. Returns the first lab order, or null when the order has no
 * lab items.
 */
export async function createLabOrder(orderId: string, opts: { reprint?: boolean; shipTo?: ShipTo } = {}) {
  const order = await loadOrderForLab(orderId);
  if (!order) return null;
  const profile = await db.storeProfile.findUnique({ where: { userId: order.userId } });
  const split = splitFor(order, profile?.labName ?? "WHCC");
  if (split.lab.length === 0) return null;

  const toCorrect = split.lab.filter((i) => !i.colorCorrect && i.product?.priceSheet?.colorCorrection);
  if (toCorrect.length) {
    await db.orderItem.updateMany({ where: { id: { in: toCorrect.map((i) => i.id) } }, data: { colorCorrect: true } });
    for (const i of order.items) if (toCorrect.some((t) => t.id === i.id)) i.colorCorrect = true;
  }

  let first: Awaited<ReturnType<typeof db.labOrder.create>> | null = null;
  for (const [labId, group] of Array.from(split.byLab.entries())) {
    const items = order.items.filter((i) => group.some((g) => g.id === i.id));
    const sheet = sheetFor(order, labId, items, Boolean(profile?.whiteLabelPackaging), Boolean(opts.reprint), opts.shipTo);
    const labOrder = await db.labOrder.create({
      data: {
        orderId,
        lab: labInfo(labId).name,
        payload: JSON.stringify(sheet, null, 2),
        isReprint: Boolean(opts.reprint),
        status: opts.reprint ? "REPRINT_REQUESTED" : "QUEUED",
      },
    });
    const self = split.self.length;
    await recordLabEvent(
      labOrder.id,
      labOrder.status,
      `${opts.reprint ? "Reprint order sheet" : "Lab order sheet"} made for ${labInfo(labId).name}: ${items.length} item${items.length === 1 ? "" : "s"}${self ? `, ${self} item${self === 1 ? "" : "s"} you fulfil yourself stay with you` : ""}`,
      "SYSTEM"
    );
    first ??= labOrder;
  }
  return first;
}

/** Kept for callers that read a lab order's payload: the stored order sheet. */
export async function buildLabPayload(orderId: string, opts: { reprint?: boolean } = {}): Promise<Record<string, unknown> | null> {
  const order = await loadOrderForLab(orderId);
  if (!order) return null;
  const profile = await db.storeProfile.findUnique({ where: { userId: order.userId } });
  const split = splitFor(order, profile?.labName ?? "WHCC");
  const [entry] = Array.from(split.byLab.entries());
  if (!entry) return null;
  const items = order.items.filter((i) => entry[1].some((g) => g.id === i.id));
  return sheetFor(order, entry[0], items, Boolean(profile?.whiteLabelPackaging), Boolean(opts.reprint)) as unknown as Record<string, unknown>;
}

function defaultDeps(userId: string): LabDeps {
  return {
    fetch: (...a: Parameters<typeof fetch>) => fetch(...a),
    sendMail,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    userId,
  };
}

const RETRY_PREFIX = "Will try again";

/**
 * Send one lab order through its lab's connector. Honest either way: when it
 * can't go (unpaid, held by the order delay, no lab account, address
 * missing, lab refused) it stays queued and the reason is stored and returned.
 *   now:  skip the order delay ("Send now" on the order page).
 */
export async function sendLabOrder(
  labOrderId: string,
  opts: { now?: boolean; deps?: Partial<LabDeps>; siblings?: boolean } = {}
): Promise<{ sent: boolean; detail: string }> {
  const labOrder = await db.labOrder.findUnique({ where: { id: labOrderId }, include: { order: true } });
  if (!labOrder) return { sent: false, detail: "Lab order not found" };
  const order = labOrder.order;
  const result = await sendOne(labOrder, opts);

  // An order that mixes labs has one lab order per lab; the checkout sends
  // the first one, so its untouched siblings go with it.
  if (opts.siblings !== false && !labOrder.isReprint) {
    const siblings = await db.labOrder.findMany({
      where: { orderId: order.id, id: { not: labOrder.id }, isReprint: false, status: "QUEUED", holdUntil: null, response: "" },
    });
    const more: string[] = [];
    for (const s of siblings) more.push(`${s.lab}: ${(await sendOne(s, opts)).detail}`);
    if (more.length) return { sent: result.sent, detail: [`${labOrder.lab}: ${result.detail}`, ...more].join("; ") };
  }
  return result;
}

async function sendOne(
  labOrder: { id: string; orderId: string; status: string; isReprint: boolean; lab: string; payload: string; holdUntil: Date | null },
  opts: { now?: boolean; deps?: Partial<LabDeps> }
): Promise<{ sent: boolean; detail: string }> {
  const order = await loadOrderForLab(labOrder.orderId);
  if (!order) return { sent: false, detail: "Order not found" };
  const sendable = labOrder.status === "QUEUED" || (labOrder.isReprint && labOrder.status === "REPRINT_REQUESTED");
  if (!sendable) return { sent: false, detail: `Already ${(LAB_STATUS_LABELS[labOrder.status] ?? labOrder.status).toLowerCase()}` };
  if (order.status === "CANCELLED") return { sent: false, detail: "The order is cancelled" };
  if (order.paymentStatus === "AWAITING_PAYMENT" && !order.atCost) return { sent: false, detail: "Held until the payment is received" };

  const profile = await db.storeProfile.findUnique({ where: { userId: order.userId } });
  const now = new Date();
  if (!opts.now) {
    let hold = labOrder.holdUntil;
    if (!hold && !labOrder.isReprint && !order.atCost) {
      hold = holdUntilFor(order.paidAt ?? now, profile?.orderDelayHours ?? 0);
      if (hold && hold > now) {
        await db.labOrder.update({ where: { id: labOrder.id }, data: { holdUntil: hold, response: `Held for your ${profile?.orderDelayHours}-hour order delay` } });
        await recordLabEvent(labOrder.id, "QUEUED", `Held for your order delay. Goes to the lab at ${formatDateTime(hold)} unless you send it now.`, "SYSTEM");
        return { sent: false, detail: `Goes to the lab at ${formatDateTime(hold)} (order delay)` };
      }
    } else if (hold && hold > now) {
      return { sent: false, detail: `Goes to the lab at ${formatDateTime(hold)}` };
    }
  }

  const labId = labIdFrom(labOrder.lab);
  const info = labInfo(labId);
  const adapter = getAdapter(labId);
  const account = readLabAccounts(profile?.labAccounts)[labId];
  const ready = adapter.ready(account);
  if (!ready.ok) {
    const note = `${info.name}: ${ready.note}. Connect it in Store settings, Lab connections; the order stays queued.`;
    await db.labOrder.update({ where: { id: labOrder.id }, data: { response: note, holdUntil: null } });
    return { sent: false, detail: note };
  }

  let sheet = readLabSheet(labOrder.payload);
  if (!sheet) {
    // A lab order made before lab connections: rebuild its sheet from the order.
    const split = splitFor(order, profile?.labName ?? "WHCC");
    const items = order.items.filter((i) => split.lab.some((g) => g.id === i.id));
    sheet = sheetFor(order, labId, items, Boolean(profile?.whiteLabelPackaging), labOrder.isReprint);
    await db.labOrder.update({ where: { id: labOrder.id }, data: { payload: JSON.stringify(sheet, null, 2) } });
  }
  if (sheet.items.length === 0) return { sent: false, detail: "Nothing is left on this lab order to send" };
  const job: LabJob = {
    ...sheet,
    whiteLabel: Boolean(profile?.whiteLabelPackaging),
    labOrderId: labOrder.id,
    items: sheet.items.map((i) => ({ ...i, fileUrl: absoluteUrl(`/api/store/lab-file/${labFileToken(i.itemId)}`) })),
  };

  const deps = { ...defaultDeps(order.userId), ...(opts.deps ?? {}) };
  const out = await adapter.submit(job, account ?? {}, deps);
  if (out.sent) {
    await db.labOrder.update({
      where: { id: labOrder.id },
      data: { status: "SENT", sentAt: new Date(), response: (out.response || out.detail).slice(0, 2000), labReference: out.labReference ?? "", holdUntil: null },
    });
    await recordLabEvent(labOrder.id, "SENT", out.detail, "SYSTEM");
    await syncOrderFromLab(order.id);
    return { sent: true, detail: out.detail };
  }

  if (out.retryable) {
    const tries = await db.labOrderEvent.count({ where: { labOrderId: labOrder.id, note: { startsWith: RETRY_PREFIX } } });
    const wait = retryDelayMinutes(tries + 1);
    if (wait) {
      const at = new Date(now.getTime() + wait * 60_000);
      await db.labOrder.update({ where: { id: labOrder.id }, data: { response: out.detail.slice(0, 2000), holdUntil: at } });
      await recordLabEvent(labOrder.id, "QUEUED", `${RETRY_PREFIX} at ${formatDateTime(at)}: ${out.detail}`, "SYSTEM");
      return { sent: false, detail: `${out.detail} Trying again at ${formatDateTime(at)}.` };
    }
  }
  await db.labOrder.update({ where: { id: labOrder.id }, data: { response: out.detail.slice(0, 2000), holdUntil: null } });
  await recordLabEvent(labOrder.id, labOrder.status, `Not sent: ${out.detail}`, "SYSTEM");
  return { sent: false, detail: out.detail };
}

/**
 * Cron sweep: send every held lab order whose time has come (order delay
 * over, or a retry due). Paid orders only. With userId it sweeps one
 * photographer's orders (run when they open their orders, so the delay works
 * even before CRON_SECRET is set).
 */
export async function sweepHeldLabOrders(now = new Date(), limit = 50, userId?: string) {
  const due = await db.labOrder.findMany({
    where: {
      status: "QUEUED",
      holdUntil: { lte: now },
      order: { ...(userId ? { userId } : {}), status: { not: "CANCELLED" }, OR: [{ paymentStatus: { not: "AWAITING_PAYMENT" } }, { atCost: true }] },
    },
    orderBy: { holdUntil: "asc" },
    take: limit,
  });
  const results: { labOrderId: string; sent: boolean; detail: string }[] = [];
  for (const lo of due) {
    const r = await sendLabOrder(lo.id, { siblings: false }).catch((e) => ({ sent: false, detail: e instanceof Error ? e.message : String(e) }));
    results.push({ labOrderId: lo.id, ...r });
  }
  return results;
}

/** Edit a lab order before it goes: ship-to, note, quantities, removed items. */
export async function editLabOrder(
  labOrderId: string,
  change: { shipTo?: Partial<ShipTo>; note?: string; items?: { itemId: string; quantity?: number; remove?: boolean }[] }
): Promise<{ ok: boolean; error?: string }> {
  const lo = await db.labOrder.findUnique({ where: { id: labOrderId }, include: { order: true } });
  if (!lo) return { ok: false, error: "Lab order not found" };
  if (!(lo.status === "QUEUED" || lo.status === "REPRINT_REQUESTED")) return { ok: false, error: "This lab order has already gone to the lab" };
  let sheet = readLabSheet(lo.payload);
  if (!sheet) {
    const order = await loadOrderForLab(lo.orderId);
    if (!order) return { ok: false, error: "Order not found" };
    const profile = await db.storeProfile.findUnique({ where: { userId: order.userId } });
    const split = splitFor(order, profile?.labName ?? "WHCC");
    sheet = sheetFor(order, labIdFrom(lo.lab), order.items.filter((i) => split.lab.some((g) => g.id === i.id)), Boolean(profile?.whiteLabelPackaging), lo.isReprint);
  }
  const clean = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
  if (change.shipTo) {
    const s = change.shipTo;
    const next = { ...sheet.shipTo };
    for (const k of ["name", "line1", "line2", "city", "state", "zip", "country", "email", "phone"] as const) {
      const v = clean(s[k]);
      if (v !== undefined) next[k] = k === "country" ? v.toUpperCase().slice(0, 2) : v;
    }
    sheet.shipTo = next;
  }
  if (typeof change.note === "string") sheet.note = change.note.trim().slice(0, 1000);
  if (Array.isArray(change.items)) {
    for (const c of change.items) {
      const item = sheet.items.find((i) => i.itemId === c.itemId);
      if (!item) continue;
      if (c.remove) sheet.items = sheet.items.filter((i) => i.itemId !== c.itemId);
      else if (c.quantity !== undefined) item.quantity = Math.min(500, Math.max(1, Math.round(Number(c.quantity) || 1)));
    }
    if (sheet.items.length === 0) return { ok: false, error: "Keep at least one item, or cancel the order instead" };
  }
  await db.labOrder.update({ where: { id: lo.id }, data: { payload: JSON.stringify(sheet, null, 2) } });
  await recordLabEvent(lo.id, lo.status, "You edited the lab order before it was sent", "PHOTOGRAPHER");
  return { ok: true };
}

// ---------------------------------------------------------------- Phase 5B timeline

export async function recordLabEvent(labOrderId: string, status: string, note: string, source: "SYSTEM" | "PHOTOGRAPHER" | "LAB") {
  return db.labOrderEvent.create({ data: { labOrderId, status, note, source } });
}

/** Normalise a lab's status word (webhooks send e.g. "in_production", "Shipped"). */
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
  };
  const s = aliases[v] ?? v;
  return (LAB_STATUSES as readonly string[]).includes(s) ? s : null;
}

/**
 * Move a lab order to a new status, write the timeline event, store tracking,
 * sync the store order status, and email the client when it ships.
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
  if (status !== "QUEUED") data.holdUntil = null;
  await db.labOrder.update({ where: { id: labOrderId }, data });
  const tracking = opts.trackingNumber?.trim() || labOrder.trackingNumber;
  const carrier = opts.carrier?.trim() || labOrder.carrier;
  let note = opts.note?.trim() || "";
  if (status === "SHIPPED" && tracking) note = [note, `${carrier ? `${carrier} ` : ""}tracking ${tracking}`].filter(Boolean).join(", ");

  // The photographer's own at-cost order ships to them: no client email.
  if (status === "SHIPPED" && labOrder.status !== "SHIPPED" && !labOrder.order.atCost) {
    const order = labOrder.order;
    const brand = order.user.businessName || order.user.name;
    const mail = await sendMail({
      userId: order.userId,
      to: order.customerEmail,
      subject: `Your order ${order.number} has shipped`,
      text: `Hi ${order.customerName || "there"},\n\nGood news, your prints from ${order.collection?.name ? `"${order.collection.name}"` : "your gallery"} are on the way.${tracking ? `\n\nTracking: ${carrier ? `${carrier} ` : ""}${tracking}` : ""}\n\n${brand}`,
    });
    note = [note, `client shipping email: ${deliveryNote(mail)}`].filter(Boolean).join(", ");
  }
  await recordLabEvent(labOrderId, status, note, opts.source);
  await syncOrderFromLab(labOrder.orderId);
  return { ok: true };
}

/** The photographer's half of a mixed order: its current status (latest event). */
export async function selfHalfStatus(orderId: string): Promise<string> {
  const last = await db.labOrderEvent.findFirst({ where: { labOrderId: selfHalfKey(orderId) }, orderBy: { createdAt: "desc" } });
  return last?.status ?? "NOT_STARTED";
}

export async function setSelfHalfStatus(orderId: string, status: string, note = "") {
  if (!(SELF_STATUSES as readonly string[]).includes(status)) return { ok: false as const, error: "Unknown status" };
  await recordLabEvent(selfHalfKey(orderId), status, note.trim().slice(0, 500), "PHOTOGRAPHER");
  await syncOrderFromLab(orderId);
  return { ok: true as const };
}

/** Roll lab progress (and, on a mixed order, the photographer's half) up into the store order status. */
export async function syncOrderFromLab(orderId: string) {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { labOrders: true } });
  if (!order || order.status === "CANCELLED" || order.labOrders.length === 0) return;
  const live = order.labOrders
    .filter((l) => l.status !== "CANCELLED" && !(l.isReprint && l.status === "REPRINT_REQUESTED"))
    .map((l) => l.status);
  if (order.fulfillment === "MIXED") {
    const self = await selfHalfStatus(orderId);
    live.push(self === "NOT_STARTED" ? "QUEUED" : self);
  }
  const all = (s: string[]) => live.length > 0 && live.every((x) => s.includes(x));
  let next = order.status;
  if (all(["DELIVERED"]) && (order.fulfillment === "LAB" || order.fulfillment === "MIXED")) next = "COMPLETED";
  else if (all(["SHIPPED", "DELIVERED"])) next = order.status === "COMPLETED" ? "COMPLETED" : "SHIPPED";
  else if (live.some((x) => ["SENT", "IN_PRODUCTION", "SHIPPED", "DELIVERED"].includes(x)) && order.status === "NEW") next = "PROCESSING";
  if (next !== order.status) await db.order.update({ where: { id: orderId }, data: { status: next } });
}

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import {
  LAB_STATUSES,
  applyLabStatus,
  createLabOrder,
  editLabOrder,
  recordLabEvent,
  sendLabOrder,
  setSelfHalfStatus,
  syncOrderFromLab,
} from "@/lib/lab";

// Lab order actions on a store order (Store build, labs builder, Dec 11;
// parked behind "coming soon" since Nov 19, now back):
//   create     make the lab order(s) for the order's lab items
//   send       send a lab order now (skips the order delay)
//   reprint    make a reprint lab order from the order's lab items
//   setStatus  move a lab order along its timeline by hand (tracking too)
//   edit       change ship-to, note or quantities before it goes
//   cancel     cancel a lab order that has not gone yet
//   selfStatus the photographer's own half of a mixed order
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("manage_store");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const order = await db.order.findFirst({ where: { id: params.id, userId: user.id }, include: { labOrders: true } });
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action ?? "");
  const labOrder = typeof body.labOrderId === "string" ? order.labOrders.find((l) => l.id === body.labOrderId) : undefined;
  const needLabOrder = ["send", "setStatus", "edit", "cancel"].includes(action);
  if (needLabOrder && !labOrder) return NextResponse.json({ error: "Lab order not found on this order" }, { status: 404 });

  if (action === "create") {
    if (order.status === "CANCELLED") return NextResponse.json({ error: "This order is cancelled" }, { status: 400 });
    if (order.labOrders.some((l) => !l.isReprint && l.status !== "CANCELLED")) {
      return NextResponse.json({ error: "This order already has a lab order" }, { status: 400 });
    }
    const created = await createLabOrder(order.id);
    if (!created) return NextResponse.json({ error: "This order has no lab-fulfilled items" }, { status: 400 });
    const sent = order.paymentStatus === "AWAITING_PAYMENT" && !order.atCost ? null : await sendLabOrder(created.id);
    return NextResponse.json({ ok: true, detail: sent ? sent.detail : "Made. It goes to the lab once the payment is received." });
  }

  if (action === "reprint") {
    const created = await createLabOrder(order.id, { reprint: true });
    if (!created) return NextResponse.json({ error: "This order has no lab-fulfilled items" }, { status: 400 });
    return NextResponse.json({ ok: true, detail: "Reprint lab order made. Check it, then send it." });
  }

  if (action === "send") {
    const r = await sendLabOrder(labOrder!.id, { now: true, siblings: false });
    return NextResponse.json({ ok: r.sent, sent: r.sent, detail: r.detail });
  }

  if (action === "setStatus") {
    const status = String(body.status ?? "");
    if (!(LAB_STATUSES as readonly string[]).includes(status)) return NextResponse.json({ error: "Unknown status" }, { status: 400 });
    await applyLabStatus(labOrder!.id, status, {
      source: "PHOTOGRAPHER",
      note: typeof body.note === "string" ? body.note.slice(0, 500) : "",
      trackingNumber: typeof body.trackingNumber === "string" ? body.trackingNumber.slice(0, 120) : undefined,
      carrier: typeof body.carrier === "string" ? body.carrier.slice(0, 60) : undefined,
    });
    return NextResponse.json({ ok: true });
  }

  if (action === "edit") {
    const r = await editLabOrder(labOrder!.id, {
      shipTo: body.shipTo && typeof body.shipTo === "object" ? (body.shipTo as Record<string, string>) : undefined,
      note: typeof body.note === "string" ? body.note : undefined,
      items: Array.isArray(body.items) ? (body.items as { itemId: string; quantity?: number; remove?: boolean }[]) : undefined,
    });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (action === "cancel") {
    if (!(labOrder!.status === "QUEUED" || labOrder!.status === "REPRINT_REQUESTED")) {
      return NextResponse.json({ error: "This lab order has already gone to the lab. Contact the lab to stop it." }, { status: 400 });
    }
    await db.labOrder.update({ where: { id: labOrder!.id }, data: { status: "CANCELLED", holdUntil: null } });
    await recordLabEvent(labOrder!.id, "CANCELLED", "You cancelled this lab order before it was sent", "PHOTOGRAPHER");
    await syncOrderFromLab(order.id);
    return NextResponse.json({ ok: true });
  }

  if (action === "selfStatus") {
    const r = await setSelfHalfStatus(order.id, String(body.status ?? ""), typeof body.note === "string" ? body.note : "");
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}

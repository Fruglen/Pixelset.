import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { HOLD_CHOICES, LAB_STATUSES, applyLabStatus, buildLabJob, createLabOrder, recordLabEvent, refreshLabOrder, sendLabOrder } from "@/lib/lab";
import { labProvider } from "@/lib/labs";
import { absoluteUrl, deliveryNote, sendMail } from "@/lib/mailer";

// Store build 2026-12-11: lab actions on a store order. Nothing here can
// pretend an order was printed: sending only happens through a connected lab,
// and every refusal comes back in plain words.
//
// POST { action }
//   create | send | hold {hours} | reprint {note} | refresh {labOrderId}
//   setStatus {labOrderId,status,trackingNumber,carrier,note}
//   options {colorCorrection: ""|"on"|"off", packaging}
//   swapPhoto {itemId, photoId} | crop {itemId, mode: "fill"|"fit"}
//   pickupReady
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("manage_store");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const order = await db.order.findFirst({ where: { id: params.id, userId: user.id }, include: { labOrders: { orderBy: { createdAt: "asc" } }, items: true, user: true } });
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const action = String(body.action ?? "");
  const waiting = order.labOrders.filter((l) => ["QUEUED", "REPRINT_REQUESTED", "REJECTED"].includes(l.status));
  const pick = (id: unknown) => order.labOrders.find((l) => l.id === String(id ?? "")) ?? null;
  const refreshPayload = async () => {
    for (const lo of waiting) {
      const built = await buildLabJob(order.id, lo.id, { reprint: lo.isReprint });
      if (built) await db.labOrder.update({ where: { id: lo.id }, data: { payload: JSON.stringify(built.job, null, 2) } });
    }
  };
  const editable = waiting.length > 0 || order.labOrders.length === 0;

  if (action === "create") {
    if (order.labOrders.some((l) => !l.isReprint)) return NextResponse.json({ error: "This order already has a lab order." }, { status: 400 });
    const lo = await createLabOrder(order.id);
    if (!lo) return NextResponse.json({ error: "This order has no lab-printed items." }, { status: 400 });
    return NextResponse.json({ ok: true, detail: "Lab order prepared." });
  }

  if (action === "send") {
    const target = pick(body.labOrderId) ?? waiting[0];
    if (!target) return NextResponse.json({ error: "Nothing is waiting to be sent." }, { status: 400 });
    const r = await sendLabOrder(target.id, { force: true });
    if (r.sent) await db.order.update({ where: { id: order.id }, data: { labHoldUntil: null } });
    return NextResponse.json({ ok: r.sent, detail: r.detail }, { status: r.sent ? 200 : 409 });
  }

  if (action === "hold") {
    const hours = Number(body.hours);
    if (!(HOLD_CHOICES as readonly number[]).includes(hours)) return NextResponse.json({ error: "Choose one of the listed hold times." }, { status: 400 });
    if (waiting.length === 0) return NextResponse.json({ error: "This order has already gone to the lab." }, { status: 400 });
    const until = hours === 0 ? null : new Date(Date.now() + hours * 3600 * 1000);
    await db.order.update({ where: { id: order.id }, data: { labHoldUntil: until } });
    for (const lo of waiting) await recordLabEvent(lo.id, lo.status, until ? `Held for review until ${until.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}` : "Hold removed", "PHOTOGRAPHER");
    let detail = until ? "The lab order waits until then." : "Hold removed.";
    if (!until) {
      const r = await sendLabOrder(waiting[0].id);
      detail = r.detail;
    }
    return NextResponse.json({ ok: true, detail });
  }

  if (action === "options") {
    if (!editable) return NextResponse.json({ error: "This order has already gone to the lab, so its options can no longer change." }, { status: 400 });
    const data: Record<string, unknown> = {};
    if (["", "on", "off"].includes(body.colorCorrection)) data.labColorCorrection = body.colorCorrection;
    if (typeof body.packaging === "string") data.labPackaging = body.packaging.slice(0, 40);
    await db.order.update({ where: { id: order.id }, data });
    await refreshPayload();
    return NextResponse.json({ ok: true, detail: "Saved for this order." });
  }

  if (action === "swapPhoto" || action === "crop") {
    if (!editable) return NextResponse.json({ error: "This order has already gone to the lab. Ask for a reprint to change it." }, { status: 400 });
    const item = order.items.find((i) => i.id === String(body.itemId ?? ""));
    if (!item || item.category === "DIGITAL") return NextResponse.json({ error: "Choose a printed item." }, { status: 400 });
    if (action === "crop") {
      const mode = body.mode === "fit" ? "fit" : "fill";
      await db.orderItem.update({ where: { id: item.id }, data: { cropMode: mode } });
      await refreshPayload();
      return NextResponse.json({ ok: true, detail: mode === "fit" ? "The whole photo will be printed, with white edges where it does not fill the paper." : "The photo will fill the paper." });
    }
    // Swap in a retouched version: must be a photo in the same gallery.
    const photo = await db.photo.findFirst({ where: { id: String(body.photoId ?? ""), collectionId: order.collectionId ?? "__none__" } });
    if (!photo) return NextResponse.json({ error: "Pick a photo from this order's gallery." }, { status: 400 });
    if (item.designId) return NextResponse.json({ error: "This item is a design made by the client. Its photos cannot be swapped here." }, { status: 400 });
    await db.orderItem.update({ where: { id: item.id }, data: { photoId: photo.id, photoUrl: photo.url, photoName: photo.filename, printFileUrl: "" } });
    for (const lo of waiting) await recordLabEvent(lo.id, lo.status, `Photo swapped to ${photo.filename} for ${item.productName}`, "PHOTOGRAPHER");
    await refreshPayload();
    return NextResponse.json({ ok: true, detail: `The lab will print ${photo.filename}.` });
  }

  if (action === "reprint") {
    if (!order.labOrders.some((l) => ["SENT", "IN_PRODUCTION", "SHIPPED", "DELIVERED"].includes(l.status))) return NextResponse.json({ error: "A reprint is for an order the lab has already received." }, { status: 400 });
    const lo = await createLabOrder(order.id, { reprint: true });
    if (!lo) return NextResponse.json({ error: "This order has no lab-printed items." }, { status: 400 });
    if (typeof body.note === "string" && body.note.trim()) await recordLabEvent(lo.id, "REPRINT_REQUESTED", body.note.trim().slice(0, 500), "PHOTOGRAPHER");
    const r = await sendLabOrder(lo.id, { force: true });
    return NextResponse.json({ ok: true, sent: r.sent, detail: r.sent ? `Reprint sent. ${r.detail}` : `Reprint prepared. ${r.detail}` });
  }

  if (action === "refresh") {
    const target = pick(body.labOrderId) ?? order.labOrders.find((l) => l.labReference);
    if (!target) return NextResponse.json({ error: "No lab order has been sent yet." }, { status: 400 });
    const r = await refreshLabOrder(target.id);
    return NextResponse.json({ ok: r.ok, detail: r.detail }, { status: r.ok ? 200 : 409 });
  }

  if (action === "setStatus") {
    const target = pick(body.labOrderId);
    const status = String(body.status ?? "");
    if (!target || !(LAB_STATUSES as readonly string[]).includes(status)) return NextResponse.json({ error: "Choose a lab order and a status." }, { status: 400 });
    // A lab that reports by itself keeps its own record; manual updates are for labs that do not.
    const provider = labProvider(target.provider);
    if (status === "SENT" && target.status === "QUEUED" && provider && provider.id !== "email") {
      return NextResponse.json({ error: `Use Send now, so ${provider.name} really receives the order.` }, { status: 400 });
    }
    await applyLabStatus(target.id, status, {
      source: "PHOTOGRAPHER",
      note: typeof body.note === "string" ? body.note.slice(0, 500) : "",
      trackingNumber: typeof body.trackingNumber === "string" ? body.trackingNumber.slice(0, 120) : undefined,
      carrier: typeof body.carrier === "string" ? body.carrier.slice(0, 60) : undefined,
    });
    return NextResponse.json({ ok: true, detail: "Status updated." });
  }

  if (action === "pickupReady") {
    if (!order.pickup) return NextResponse.json({ error: "This order is being delivered, not collected." }, { status: 400 });
    if (order.paymentStatus === "AWAITING_PAYMENT") return NextResponse.json({ error: "This order has not been paid yet." }, { status: 400 });
    const brand = order.user.businessName || order.user.name;
    await db.order.update({ where: { id: order.id }, data: { pickupReadyAt: new Date(), status: order.status === "NEW" || order.status === "PROCESSING" ? "SHIPPED" : order.status } });
    const mail = await sendMail({
      userId: order.userId,
      to: order.customerEmail,
      subject: `Your order ${order.number} is ready to collect`,
      text: `Hi ${order.customerName || "there"},\n\nYour order ${order.number} is ready to collect.\n\n${order.shippingAddress.replace(/^Pickup:?\s*/, "Where: ")}${order.shippingMethod ? `\n${order.shippingMethod}` : ""}\n\nYour receipt: ${absoluteUrl(`/pay/order/${order.id}`)}\n\n${brand}`,
    });
    return NextResponse.json({ ok: true, detail: `Marked ready. Client email: ${deliveryNote(mail)}.` });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}

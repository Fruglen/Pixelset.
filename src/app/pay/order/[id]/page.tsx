import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { brandFor } from "@/lib/brand";
import { BrandMark } from "@/components/brand-mark";
import { getStoreProfile } from "@/lib/store";
import { formatStoreMoney } from "@/lib/store-rates";
import { confirmOrderCheckout, orderPayOptions } from "@/lib/order-checkout";
import { NOT_CONNECTED_CLIENT_TEXT } from "@/lib/processors";
import { formatDate } from "@/lib/utils";
import { OrderPayClient } from "./order-pay-client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your order", robots: { index: false } };

// The client's order page: pay for an order that is still waiting, or see
// the receipt and download links once it is paid. Reached from the checkout
// and from the confirmation and receipt emails.
export default async function OrderReceiptPage(
  props: {
    params: Promise<{ id: string }>;
    searchParams?: Promise<{ session_id?: string; cancelled?: string; failed?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  let order = await db.order.findUnique({ where: { id: params.id }, include: { items: true } });
  if (!order) notFound();
  // Back from Stripe: ask Stripe whether the payment went through, so the page
  // is right even if the webhook has not arrived yet.
  if (order.paymentStatus === "AWAITING_PAYMENT" && order.status !== "CANCELLED" && order.stripeSessionId && searchParams?.session_id) {
    const settled = await confirmOrderCheckout(order.id, searchParams.session_id).catch(() => false);
    if (settled) order = (await db.order.findUnique({ where: { id: params.id }, include: { items: true } })) ?? order;
  }
  const [store, brand, pay] = await Promise.all([getStoreProfile(order.userId), brandFor(order.userId), orderPayOptions(order.userId)]);
  const money = (c: number) => formatStoreMoney(c, store.currency);
  const cancelled = order.status === "CANCELLED";
  const awaiting = !cancelled && order.paymentStatus === "AWAITING_PAYMENT";
  const refunded = order.paymentStatus === "REFUNDED";
  const partRefund = order.paymentStatus === "PARTIALLY_REFUNDED";
  const paid = !cancelled && !awaiting;
  const downloads = paid && !refunded ? order.items.filter((i) => i.downloadToken && i.downloadExpires && i.downloadExpires.getTime() > Date.now()) : [];
  const badge = cancelled
    ? { text: "Cancelled", cls: "bg-neutral-200 text-neutral-700" }
    : awaiting
      ? { text: "Waiting for payment", cls: "bg-amber-100 text-amber-800" }
      : refunded
        ? { text: "Refunded", cls: "bg-neutral-200 text-neutral-700" }
        : partRefund
          ? { text: "Paid, part refunded", cls: "bg-ok-100 text-ok-700" }
          : { text: "Paid", cls: "bg-ok-100 text-ok-700" };

  return (
    <div className="min-h-screen bg-neutral-50 text-ink py-10 px-4 branded">
      <div className="max-w-xl mx-auto">
        <div className="mb-4"><BrandMark brand={brand} align="center" /></div>
        <h1 className="font-display text-2xl text-center">{paid ? "Receipt" : "Order"} {order.number}</h1>
        <p className="text-center text-sm mt-2 mb-6">
          <span className={`inline-block px-2.5 py-0.5 rounded text-xs font-medium ${badge.cls}`}>{badge.text}</span>
          <span className="text-neutral-500 ml-2">{formatDate(order.createdAt)}</span>
        </p>

        {searchParams?.cancelled && awaiting ? (
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2 mb-4">
            The payment was not finished, so you have not been charged. You can try again below.
          </p>
        ) : null}
        {searchParams?.failed && awaiting ? (
          <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2 mb-4">
            That payment did not go through and you have not been charged. Please try again.
          </p>
        ) : null}

        <div className="bg-white border border-neutral-200 rounded-xl p-5">
          <ul className="divide-y divide-neutral-100">
            {order.items.map((i) => (
              <li key={i.id} className="py-3 flex items-start justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{i.qty} × {i.productName}{i.variantName ? `, ${i.variantName}` : ""}</p>
                  {i.photoName ? <p className="text-neutral-500 truncate">{i.photoName}</p> : null}
                </div>
                <p className="shrink-0">{i.unitCents > 0 ? money(i.unitCents * i.qty) : "Included"}</p>
              </li>
            ))}
          </ul>
          <dl className="mt-3 pt-3 border-t border-neutral-200 text-sm space-y-1.5">
            <Row k="Subtotal" v={money(order.subtotalCents)} />
            {order.discountCents > 0 ? <Row k={`Discount${order.couponCode ? ` (${order.couponCode})` : ""}`} v={`−${money(order.discountCents)}`} /> : null}
            {order.shippingCents > 0 ? <Row k="Shipping" v={money(order.shippingCents)} /> : null}
            {order.taxCents > 0 ? <Row k={order.taxLabel || "Tax"} v={money(order.taxCents)} /> : null}
            {order.giftCardCents > 0 ? <Row k="Gift card or credit" v={`−${money(order.giftCardCents)}`} /> : null}
            <div className="flex justify-between font-semibold text-base pt-1.5">
              <dt>{awaiting ? "Total due" : "Total paid"}</dt>
              <dd>{money(order.totalCents)}</dd>
            </div>
            {order.refundedCents > 0 ? <Row k="Refunded" v={`−${money(order.refundedCents)}`} /> : null}
          </dl>
        </div>

        {awaiting ? (
          <div className="mt-5 bg-white border border-neutral-200 rounded-xl p-5">
            <OrderPayClient
              orderId={order.id}
              total={money(order.totalCents)}
              card={pay.card && order.totalCents >= 50}
              paypal={pay.paypal}
              offline={pay.offline}
              offlineInstructions={pay.offlineInstructions}
              notConnectedText={NOT_CONNECTED_CLIENT_TEXT}
              testMode={pay.mode === "test"}
              justPaid={Boolean(searchParams?.session_id)}
            />
          </div>
        ) : null}

        {paid && order.paidAt ? (
          <p className="text-sm text-neutral-600 text-center mt-4">
            Paid {formatDate(order.paidAt)}{order.paymentMethod ? ` by ${order.paymentMethod}` : ""}. A receipt was emailed to {order.customerEmail}.
          </p>
        ) : null}

        {downloads.length ? (
          <div className="mt-5 bg-white border border-neutral-200 rounded-xl p-5">
            <h2 className="font-medium mb-1">Your downloads</h2>
            <p className="text-xs text-neutral-500 mb-3">These links work for 7 days from your purchase.</p>
            <ul className="space-y-2">
              {downloads.map((d) => (
                <li key={d.id}>
                  <a
                    href={`/api/store/download/${d.downloadToken}`}
                    className="flex items-center justify-between gap-3 min-h-[44px] px-3 rounded-lg border border-neutral-200 hover:bg-neutral-50 text-sm"
                  >
                    <span className="truncate">{d.photoName || d.productName}</span>
                    <span className="shrink-0 font-medium">Download</span>
                  </a>
                </li>
              ))}
            </ul>
            {downloads.length > 1 ? (
              <a
                href={`/api/store/download/${downloads[0].downloadToken}/bundle`}
                className="mt-3 flex items-center justify-center min-h-[44px] rounded-lg bg-ink text-white text-sm font-medium"
              >
                Download everything as a ZIP
              </a>
            ) : null}
          </div>
        ) : null}

        {cancelled ? <p className="text-sm text-neutral-600 text-center mt-4">This order was cancelled. Nothing more is due.</p> : null}
        <p className="text-xs text-neutral-400 text-center mt-8">Questions about this order? Reply to your confirmation email and {brand.name} will help.</p>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between text-neutral-600">
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}

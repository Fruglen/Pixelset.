import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/utils";
import { categoryLabel, getStoreProfile } from "@/lib/store";
import { selfHalfKey, selfHalfStatus, sweepHeldLabOrders } from "@/lib/lab";
import { readLabAccounts } from "@/lib/labs/accounts";
import { labIdFrom, labInfo } from "@/lib/labs/catalog";
import { getAdapter } from "@/lib/labs/index";
import { readLabSheet, splitOrderItems } from "@/lib/labs/plan";
import OrderActions from "./order-actions";
import LabPanel, { SelfHalfCard } from "./lab-panel";
import ResendDownloads from "./resend-downloads";
import { resendConnected } from "@/lib/mailer";
import MarkPaid from "./mark-paid";
import OrderMoney from "./order-money";
import { orderRefundable } from "@/lib/store-orders";
import { isStripeTag, processorName } from "@/lib/processors";
import { SupportActions } from "./support-actions";
import { formatStoreMoney, regionName } from "@/lib/store-rates";

export const dynamic = "force-dynamic";

export default async function OrderDetailPage({ params }: { params: { id: string } }) {
  const user = (await requirePageUser());
  // Lab orders held for the order delay go out when due, even before the cron is set up.
  await sweepHeldLabOrders(new Date(), 10, user.id).catch(() => []);
  const order = await db.order.findFirst({
    where: { id: params.id, userId: user.id },
    include: {
      collection: true,
      items: { include: { product: { include: { priceSheet: true } } } },
      labOrders: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!order) notFound();
  const [payout, events] = await Promise.all([
    db.storePayout.findUnique({ where: { orderId: order.id } }),
    db.labOrderEvent.findMany({ where: { labOrderId: { in: order.labOrders.map((l) => l.id) } }, orderBy: { createdAt: "asc" } }),
  ]);
  const awaiting = order.paymentStatus === "AWAITING_PAYMENT";

  const storeProfile = await getStoreProfile(user.id);
  const fmtMoney = (c: number) => formatStoreMoney(c, storeProfile.currency);
  // Store build (labs builder), Dec 11: the two halves of the order (S13).
  const split = splitOrderItems(
    order.items.map((i) => ({
      ...i,
      selfFulfilled: i.product ? i.product.selfFulfilled : null,
      lab: i.product?.priceSheet?.fulfillment === "LAB" ? i.product.priceSheet.lab : "",
    })),
    storeProfile.labName
  );
  const selfItems = split.self;
  const copyList = Array.from(new Set(selfItems.map((i) => i.photoName).filter(Boolean)));
  const hasLabItems = split.lab.length > 0;
  const madeBy = (id: string) => {
    const lab = split.lab.find((x) => x.id === id);
    if (lab) return `Lab · ${labInfo(labIdFrom(lab.lab || storeProfile.labName)).name}`;
    if (split.self.some((x) => x.id === id)) return "Made by you";
    return "";
  };
  const labAccounts = readLabAccounts(storeProfile.labAccounts);
  const selfKey = selfHalfKey(order.id);
  const [selfStatus, selfEvents] = order.fulfillment === "MIXED" || (split.self.length > 0 && hasLabItems)
    ? await Promise.all([selfHalfStatus(order.id), db.labOrderEvent.findMany({ where: { labOrderId: selfKey }, orderBy: { createdAt: "asc" } })])
    : ["NOT_STARTED", []];

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <Link href="/store/orders" className="text-xs text-neutral-400 hover:underline">
            ← Orders
          </Link>
          <h2 className="text-xl font-display mt-1">{order.number}</h2>
          <p className="text-sm text-neutral-500">
            {formatDateTime(order.createdAt)} · {order.collection ? (
              <>from <Link className="underline" href={`/g/${order.collection.slug}`}>{order.collection.name}</Link></>
            ) : "gallery removed"}
          </p>
        </div>
        <OrderActions id={order.id} status={order.status} />
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="card p-4">
          <p className="label">Customer</p>
          <p className="text-sm font-medium">{order.customerName}</p>
          <p className="text-sm text-neutral-600">{order.customerEmail}</p>
          {order.shippingAddress && (
            <>
              <p className="label mt-3">Ship to</p>
              <p className="text-sm text-neutral-600 whitespace-pre-line">{order.shippingAddress}</p>
            </>
          )}
          {order.shippingCountry && (
            <p className="text-xs text-neutral-400 mt-1">
              {order.shippingRegion ? `${regionName(order.shippingCountry, order.shippingRegion)}, ` : ""}
              {order.shippingCountry}
            </p>
          )}
          {order.shippingMethod && <p className="text-xs text-neutral-500 mt-2">Shipping: {order.shippingMethod}</p>}
        </div>
        <div className="card p-4">
          <p className="label">Payment & fulfillment</p>
          {awaiting ? (
            <div className="space-y-2">
              <p className="text-sm">
                <span className="text-xs px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 mr-1">Awaiting payment</span>
                {order.paymentMethod === "offline" ? "Offline payment" : order.paymentMethod === "paypal" ? "PayPal payment" : "Card payment"} of {fmtMoney(order.totalCents)}
              </p>
              <p className="text-xs text-neutral-500">
                {order.paymentMethod === "offline"
                  ? "Downloads and lab orders are held until you mark it received."
                  : "The client has not finished paying yet. Downloads and lab orders are sent the moment the payment lands. If they pay you another way, mark it received."}
              </p>
              {order.status !== "CANCELLED" && <MarkPaid orderId={order.id} />}
            </div>
          ) : (
            <p className="text-sm">
              {order.paymentStatus === "REFUNDED" ? (
                <span className="text-xs px-2 py-0.5 rounded-full bg-neutral-100 text-neutral-700 mr-1">Refunded</span>
              ) : order.paymentStatus === "PARTIALLY_REFUNDED" ? (
                <span className="text-xs px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 mr-1">Part refunded</span>
              ) : (
                <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 mr-1">Paid</span>
              )}
              Paid by <span className="font-medium">{order.paymentMethod}</span>
              {order.processor ? <span className="text-neutral-500"> through {processorName(order.processor)}</span> : null}
              {order.paidAt ? <span className="text-neutral-500"> on {formatDateTime(order.paidAt)}</span> : null}
            </p>
          )}
          {payout && (
            <p className="text-xs text-neutral-500 mt-1">
              Paid to you directly: {fmtMoney(payout.amountCents)},{" "}
              {payout.status === "PAID" ? "settled" : payout.status === "AWAITING_PAYMENT" ? "collect from the client" : "cancelled"}
              {order.fulfillment === "MIXED" ? " (self fulfilled and digital share)" : ""}
            </p>
          )}
          {order.couponCode && <p className="text-sm text-neutral-600">Coupon: {order.couponCode}</p>}
          {order.giftCardCode && (
            <p className="text-sm text-neutral-600">
              Gift card {order.giftCardCode}: {fmtMoney(order.giftCardCents)}
            </p>
          )}
          <p className="text-sm text-neutral-600 mt-1">
            Fulfillment: <span className="font-medium">{order.fulfillment}</span>
            {order.atCost ? " · your own order at lab cost, billed to your lab account" : ""}
            {hasLabItems && split.self.length > 0 ? ` · ${split.lab.length} lab item${split.lab.length === 1 ? "" : "s"}, ${split.self.length} made by you` : ""}
          </p>
        </div>
      </div>

      <OrderMoney
        orderId={order.id}
        currencySymbol={fmtMoney(0).replace(/[\d.,\s]/g, "")}
        refundableCents={order.status === "CANCELLED" && awaiting ? 0 : orderRefundable(order)}
        refundableLabel={fmtMoney(orderRefundable(order))}
        refundedLabel={order.refundedCents > 0 ? fmtMoney(order.refundedCents) : ""}
        viaStripe={isStripeTag(order.processor) && order.paymentRef.startsWith("pi_")}
        awaiting={awaiting}
        cancelled={order.status === "CANCELLED"}
        customerName={order.customerName}
        customerEmail={order.customerEmail}
        shippingAddress={order.shippingAddress}
        items={order.items.map((i) => ({ id: i.id, label: `${i.productName}${i.variantName ? `, ${i.variantName}` : ""}${i.photoName ? ` (${i.photoName})` : ""}`, qty: i.qty, unit: fmtMoney(i.unitCents) }))}
      />

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-neutral-400 border-b border-neutral-100">
              <th className="px-4 py-2 font-medium">Item</th>
              <th className="px-4 py-2 font-medium">Photo</th>
              <th className="px-4 py-2 font-medium text-right">Qty</th>
              <th className="px-4 py-2 font-medium text-right">Price</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {order.items.map((i) => (
              <tr key={i.id}>
                <td className="px-4 py-2">
                  <p className="font-medium">
                    {i.productName}
                    {i.variantName ? `, ${i.variantName}` : ""}
                    {i.frameName ? `, ${i.frameName}` : ""}
                  </p>
                  <p className="text-xs text-neutral-400">
                    {madeBy(i.id) ? <span className="text-neutral-600">{madeBy(i.id)} · </span> : null}
                    {i.colorCorrect ? <span className="text-neutral-600">colour correction · </span> : null}
                    {categoryLabel(i.category)}
                    {i.downloadToken
                      ? ` · download link ${i.downloadExpires && i.downloadExpires.getTime() > Date.now() ? `expires ${formatDateTime(i.downloadExpires)}` : "expired"}`
                      : ""}
                  </p>
                </td>
                <td className="px-4 py-2">
                  <div className="flex items-center gap-2">
                    {i.photoUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={i.photoUrl} alt="" className="h-10 w-10 object-cover rounded" />
                    )}
                    <span className="text-xs text-neutral-500">{i.photoName}</span>
                  </div>
                </td>
                <td className="px-4 py-2 text-right">{i.qty}</td>
                <td className="px-4 py-2 text-right">{fmtMoney(i.unitCents * i.qty)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {order.items.some((i) => i.downloadToken || i.category === "DIGITAL") && order.status !== "CANCELLED" && !awaiting && (
          <div className="border-t border-neutral-100 px-4 py-3 space-y-2">
            <ResendDownloads orderId={order.id} email={order.customerEmail} mailConnected={resendConnected()} />
            {order.items.find((i) => i.downloadToken) ? (
              <p className="text-xs text-neutral-500">
                Client bundle:{" "}
                <a className="underline" href={`/api/store/download/${order.items.find((i) => i.downloadToken)!.downloadToken}/bundle`}>
                  download all digital files as ZIP
                </a>{" "}
                (large orders split into parts automatically)
              </p>
            ) : null}
          </div>
        )}
        <div className="border-t border-neutral-100 px-4 py-3 text-sm space-y-1">
          <Row label="Subtotal" value={fmtMoney(order.subtotalCents)} />
          {order.discountCents > 0 && <Row label={`Discount${order.couponCode ? ` (${order.couponCode})` : ""}`} value={`−${fmtMoney(order.discountCents)}`} />}
          {order.shippingCents > 0 && <Row label="Shipping" value={fmtMoney(order.shippingCents)} />}
          {order.taxCents > 0 && <Row label={order.taxLabel || "Tax"} value={fmtMoney(order.taxCents)} />}
          {order.giftCardCents > 0 && <Row label="Gift card" value={`−${fmtMoney(order.giftCardCents)}`} />}
          <div className="flex justify-between font-medium pt-1 border-t border-neutral-100">
            <span>{awaiting ? "Due" : "Charged"}</span>
            <span>{fmtMoney(order.totalCents)}</span>
          </div>
          {storeProfile.whiteLabelPackaging && hasLabItems ? (
            <p className="text-xs text-neutral-500 pt-1">
              White label packaging is on for this store. What each lab does with it is shown on the lab order
              below.
            </p>
          ) : null}
          {(order.commissionCents > 0 || order.labCostCents > 0 || order.feeCents > 0 || order.payoutCents > 0) && (
            <div className="pt-2 mt-1 border-t border-neutral-100 space-y-1 text-neutral-600">
              {order.labCostCents > 0 && <Row label="Lab costs" value={`−${fmtMoney(order.labCostCents)}`} />}
              {order.feeCents > 0 && <Row label="Estimated processor fee" value={`−${fmtMoney(order.feeCents)}`} />}
              {order.commissionCents > 0 && (
                <Row label="Pixora commission (Free plan, on the pre-discount subtotal)" value={`−${fmtMoney(order.commissionCents)}`} />
              )}
              <div className="flex justify-between font-medium text-neutral-900">
                <span>Your payout</span>
                <span>{fmtMoney(order.payoutCents)}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {split.self.length > 0 && hasLabItems && (
        <SelfHalfCard
          orderId={order.id}
          status={selfStatus}
          items={split.self.map((i) => ({ id: i.id, label: `${i.productName}${i.variantName ? `, ${i.variantName}` : ""}${i.frameName ? `, ${i.frameName}` : ""}`, qty: i.qty, filename: i.photoName }))}
          events={selfEvents.map((e) => ({ id: e.id, status: e.status, note: e.note, at: formatDateTime(e.createdAt) }))}
        />
      )}

      <LabPanel
        orderId={order.id}
        hasLabItems={hasLabItems}
        labCount={split.lab.reduce((s, i) => s + i.qty, 0)}
        atCost={order.atCost}
        canCreate={hasLabItems && order.status !== "CANCELLED" && !order.labOrders.some((l) => !l.isReprint && l.status !== "CANCELLED")}
        labOrders={order.labOrders.map((lo) => {
          const labId = labIdFrom(lo.lab);
          const info = labInfo(labId);
          const sheet = readLabSheet(lo.payload);
          return {
            id: lo.id,
            status: lo.status,
            lab: lo.lab,
            kind: info.kind,
            isReprint: lo.isReprint,
            sentAt: lo.sentAt ? formatDateTime(lo.sentAt) : "",
            response: lo.response,
            createdAt: formatDateTime(lo.createdAt),
            trackingNumber: lo.trackingNumber,
            carrier: lo.carrier,
            labReference: lo.labReference,
            holdUntil: lo.holdUntil && lo.status === "QUEUED" ? formatDateTime(lo.holdUntil) : "",
            ready: getAdapter(labId).ready(labAccounts[labId]),
            colorCorrection: info.colorCorrection,
            packaging: info.packaging,
            whiteLabel: storeProfile.whiteLabelPackaging,
            sheet: sheet ? { shipTo: sheet.shipTo, note: sheet.note, items: sheet.items } : null,
            events: events
              .filter((e) => e.labOrderId === lo.id)
              .map((e) => ({ id: e.id, status: e.status, note: e.note, source: e.source, at: formatDateTime(e.createdAt) })),
          };
        })}
        held={awaiting && !order.atCost}
      />

      <SupportActions orderId={order.id} />

      {copyList.length > 0 && (
        <div className="card p-4">
          <p className="label">Lightroom copy list (self-fulfilled files)</p>
          <p className="text-xs text-neutral-400 mb-2">
            Paste into Lightroom&rsquo;s Library filter to locate the ordered files.
          </p>
          <pre className="text-xs bg-neutral-50 rounded p-3 overflow-x-auto">{copyList.join("\n")}</pre>
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-neutral-600">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

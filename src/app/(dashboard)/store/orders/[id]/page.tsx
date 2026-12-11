import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/utils";
import { categoryLabel, getStoreProfile } from "@/lib/store";
import { labConnected, parseAddress, releaseDueLabOrders } from "@/lib/lab";
import { labConnection } from "@/lib/labs";
import OrderActions from "./order-actions";
import LabPanel from "./lab-panel";
import ResendDownloads from "./resend-downloads";
import { resendConnected } from "@/lib/mailer";
import MarkPaid from "./mark-paid";
import OrderMoney from "./order-money";
import { orderRefundable } from "@/lib/store-orders";
import { isStripeTag, processorName } from "@/lib/processors";
import { SupportActions } from "./support-actions";
import { formatStoreMoney, regionName } from "@/lib/store-rates";

export const dynamic = "force-dynamic";

export default async function OrderDetailPage(
  props: { params: Promise<{ id: string }>; searchParams?: Promise<{ session_id?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const user = (await requirePageUser());
  // Store build (S25): back from paying for an at-cost order. Confirm with Stripe, then it goes to the lab.
  if (searchParams?.session_id) {
    await import("@/lib/store-at-cost").then((m) => m.confirmAtCostOrder(user.id, params.id, searchParams.session_id)).catch(() => false);
  }
  // Send any lab order whose review hold has ended (also done by the timed job).
  await releaseDueLabOrders(user.id).catch(() => []);
  const order = await db.order.findFirst({
    where: { id: params.id, userId: user.id },
    include: {
      collection: true,
      items: { include: { product: true } },
      labOrders: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!order) notFound();
  const [payout, events] = await Promise.all([
    db.storePayout.findUnique({ where: { orderId: order.id } }),
    db.labOrderEvent.findMany({ where: { labOrderId: { in: order.labOrders.map((l) => l.id) } }, orderBy: { createdAt: "asc" } }),
  ]);
  const awaiting = order.paymentStatus === "AWAITING_PAYMENT";

  const selfItems = order.items.filter(
    (i) => i.category !== "DIGITAL" && (i.product ? i.product.selfFulfilled : true)
  );
  const copyList = Array.from(new Set(selfItems.map((i) => i.photoName).filter(Boolean)));
  const hasLabItems = order.items.some(
    (i) => i.category !== "DIGITAL" && i.product && !i.product.selfFulfilled
  );
  const storeProfile = await getStoreProfile(user.id);
  const fmtMoney = (c: number) => formatStoreMoney(c, storeProfile.currency);
  // Store build: which lab prints this order (by where it is going), and photos that can be swapped in.
  const conn = labConnection(
    { userId: user.id, labEnabled: storeProfile.labEnabled, labProvider: storeProfile.labProvider, labEndpoint: storeProfile.labEndpoint, labEmail: storeProfile.labEmail },
    order.pickup || order.atCost ? parseAddress(storeProfile.studioAddress).country || order.shippingCountry || "US" : order.shippingCountry || "US"
  );
  const swapPhotos = hasLabItems && order.collectionId
    ? await db.photo.findMany({ where: { collectionId: order.collectionId, mediaType: { not: "VIDEO" } }, orderBy: { createdAt: "desc" }, take: 400, select: { id: true, filename: true } })
    : [];
  const labSettings = {
    labEnabled: storeProfile.labEnabled,
    labName: storeProfile.labName,
    labEmail: storeProfile.labEmail,
    labEndpoint: storeProfile.labEndpoint,
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <Link href="/store/orders" className="text-xs text-neutral-400 hover:underline">
            ← Orders
          </Link>
          <h2 className="text-xl font-display mt-1">
            {order.number}
            {order.atCost ? <span className="ml-2 align-middle text-xs font-sans px-2 py-1 rounded bg-neutral-100 text-neutral-700">Your order, at lab cost</span> : null}
          </h2>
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
                <span className="text-xs px-2 py-0.5 rounded bg-amber-50 text-amber-700 mr-1">Awaiting payment</span>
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
                <span className="text-xs px-2 py-0.5 rounded bg-neutral-100 text-neutral-700 mr-1">Refunded</span>
              ) : order.paymentStatus === "PARTIALLY_REFUNDED" ? (
                <span className="text-xs px-2 py-0.5 rounded bg-amber-50 text-amber-700 mr-1">Part refunded</span>
              ) : (
                <span className="text-xs px-2 py-0.5 rounded bg-ok-50 text-ok-700 mr-1">Paid</span>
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
            {hasLabItems &&
              (labConnected(labSettings)
                ? ` · lab orders go to ${conn.provider?.name ?? labSettings.labName}`
                : " · lab items queued, no lab connected")}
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
              White label packaging is on for this store: lab shipments carry no Pixora or lab branding, only
              your studio name.
            </p>
          ) : null}
          {(order.commissionCents > 0 || order.labCostCents > 0 || order.feeCents > 0 || order.payoutCents > 0) && (
            <div className="pt-2 mt-1 border-t border-neutral-100 space-y-1 text-neutral-600">
              {order.labCostCents > 0 && <Row label="Lab costs" value={`−${fmtMoney(order.labCostCents)}`} />}
              {order.feeCents > 0 && <Row label="Estimated processor fee" value={`−${fmtMoney(order.feeCents)}`} />}
              {order.commissionCents > 0 && (
                <Row label="Pixora commission (Free plan, on what the client paid for products)" value={`−${fmtMoney(order.commissionCents)}`} />
              )}
              {order.commissionCents > 0 && order.paymentStatus === "PAID" && (
                <p className="text-xs text-neutral-500">
                  {order.platformFeeCents >= order.commissionCents
                    ? "Taken out of the card payment automatically. Nothing for you to send."
                    : order.platformFeeCents > 0
                      ? `${fmtMoney(order.platformFeeCents)} was taken out of the card payment. ${fmtMoney(order.commissionCents - order.platformFeeCents)} is still owed.`
                      : "This order was not paid by card through your connected Stripe account, so the commission is still owed."}
                </p>
              )}
              <div className="flex justify-between font-medium text-neutral-900">
                <span>Your payout</span>
                <span>{fmtMoney(order.payoutCents)}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      <LabPanel
        orderId={order.id}
        hasLabItems={hasLabItems}
        connected={conn.connected}
        connectionLabel={conn.label}
        connectionNote={conn.note}
        labOrders={order.labOrders.map((lo) => ({
          id: lo.id,
          status: lo.status,
          lab: lo.lab,
          provider: lo.provider,
          payload: lo.payload,
          isReprint: lo.isReprint,
          sentAt: lo.sentAt ? formatDateTime(lo.sentAt) : "",
          response: lo.response,
          createdAt: formatDateTime(lo.createdAt),
          trackingNumber: lo.trackingNumber,
          trackingUrl: lo.trackingUrl,
          carrier: lo.carrier,
          labReference: lo.labReference,
          costLabel: lo.costCents ? fmtMoney(lo.costCents) : "",
          events: events
            .filter((e) => e.labOrderId === lo.id)
            .map((e) => ({ id: e.id, status: e.status, note: e.note, source: e.source, at: formatDateTime(e.createdAt) })),
        }))}
        held={awaiting}
        holdUntil={order.labHoldUntil && order.labHoldUntil.getTime() > Date.now() ? formatDateTime(order.labHoldUntil) : ""}
        items={order.items
          .filter((i) => i.category !== "DIGITAL" && i.product && !i.product.selfFulfilled)
          .map((i) => ({ id: i.id, label: `${i.productName}, ${i.variantName} x ${i.qty}`, photoName: i.photoName, photoUrl: i.printFileUrl || i.photoUrl, cropMode: i.cropMode, isDesign: !!i.designId }))}
        photos={swapPhotos}
        colorCorrection={order.labColorCorrection}
        colorDefault={storeProfile.labColorCorrection}
        colorSupport={conn.provider?.colorCorrection ?? "no"}
        packaging={order.labPackaging}
        packagingDefault={storeProfile.labPackaging}
        packagingOptions={conn.provider?.packaging ?? []}
        pickup={order.pickup}
        pickupReadyAt={order.pickupReadyAt ? formatDateTime(order.pickupReadyAt) : ""}
        atCost={order.atCost}
        fulfillment={order.fulfillment}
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

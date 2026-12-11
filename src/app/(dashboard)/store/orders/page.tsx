import Link from "next/link";
import { requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getStoreProfile } from "@/lib/store";
import { formatStoreMoney } from "@/lib/store-rates";
import { formatDateTime } from "@/lib/utils";
import { StoreIcon } from "@/components/icons";

export const dynamic = "force-dynamic";

const STATUS_STYLES: Record<string, string> = {
  NEW: "bg-neutral-900 text-white",
  PROCESSING: "bg-amber-100 text-amber-800",
  SHIPPED: "bg-blue-100 text-blue-800",
  COMPLETED: "bg-green-100 text-green-800",
  CANCELLED: "bg-neutral-100 text-neutral-400",
};

export default async function OrdersPage(
  props: { searchParams: Promise<{ status?: string; q?: string; email?: string }> }
) {
  const searchParams = await props.searchParams;
  const user = (await requirePageUser());
  const filter = searchParams.status;
  const q = (searchParams.q ?? "").trim();
  const email = (searchParams.email ?? "").trim();
  const profile = await getStoreProfile(user.id);
  const fmtMoney = (c: number) => formatStoreMoney(c, profile.currency);
  const orders = await db.order.findMany({
    where: {
      userId: user.id,
      ...(filter ? { status: filter } : {}),
      ...(email ? { customerEmail: { equals: email, mode: "insensitive" as const } } : {}),
      ...(q
        ? {
            OR: [
              { number: { contains: q, mode: "insensitive" as const } },
              { customerName: { contains: q, mode: "insensitive" as const } },
              { customerEmail: { contains: q, mode: "insensitive" as const } },
            ],
          }
        : {}),
    },
    include: { collection: true, items: true },
    orderBy: { createdAt: "desc" },
  });

  const statuses = ["NEW", "PROCESSING", "SHIPPED", "COMPLETED", "CANCELLED"];

  // Store commission (Free plan only): what was already taken out of card
  // payments, and what is still owed on orders paid another way.
  const paidWithCommission = await db.order.findMany({
    where: { userId: user.id, paymentStatus: "PAID", status: { not: "CANCELLED" }, commissionCents: { gt: 0 } },
    select: { commissionCents: true, platformFeeCents: true },
  });
  const commissionKept = paidWithCommission.reduce((s, o) => s + o.platformFeeCents, 0);
  const commissionOwed = paidWithCommission.reduce((s, o) => s + Math.max(0, o.commissionCents - o.platformFeeCents), 0);

  return (
    <div>
      {paidWithCommission.length > 0 && (
        <div className="card p-4 mb-4 text-sm">
          <p className="font-medium text-neutral-900">Store commission on the Free plan</p>
          <p className="text-neutral-600 mt-1">
            {fmtMoney(commissionKept)} was taken out of card payments automatically, so there is nothing for you to send.
            {commissionOwed > 0 ? ` ${fmtMoney(commissionOwed)} is still owed on orders your clients paid another way.` : ""} Each order shows its own
            amount.
          </p>
          <Link href="/settings/plan" className="inline-flex items-center min-h-[44px] text-sm font-medium underline">
            Keep 100% of your sales on a paid plan
          </Link>
        </div>
      )}
      <div className="mb-3">
        <Link href="/store/at-cost" className="btn-secondary inline-flex items-center min-h-[44px]">
          Order prints for yourself at cost
        </Link>
      </div>
      <form action="/store/orders" method="get" className="mb-3 max-w-sm">
        {filter && <input type="hidden" name="status" value={filter} />}
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Search orders"
          aria-label="Search orders"
          className="input"
        />
      </form>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Link href={q ? `/store/orders?q=${encodeURIComponent(q)}` : "/store/orders"} className={`text-xs px-3 py-1.5 rounded border ${!filter ? "bg-neutral-900 text-white border-neutral-900" : "border-neutral-300 text-neutral-600"}`}>
          All Orders
        </Link>
        {statuses.map((s) => (
          <Link
            key={s}
            href={`/store/orders?status=${s}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
            className={`text-xs px-3 py-1.5 rounded border ${filter === s ? "bg-neutral-900 text-white border-neutral-900" : "border-neutral-300 text-neutral-600"}`}
          >
            {s.charAt(0) + s.slice(1).toLowerCase()}
          </Link>
        ))}
        <span className="flex-1" />
        <a href="/api/export?what=orders&format=csv" className="text-xs underline text-neutral-500">
          Export
        </a>
      </div>

      {orders.length === 0 ? (
        filter || q || email ? (
          <p className="text-sm text-neutral-400 py-8 text-center">No orders match your search or filter.</p>
        ) : (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-neutral-300 bg-white/60 px-6 py-12 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-600">
              <StoreIcon className="h-6 w-6" />
            </span>
            <h3 className="mt-4 text-lg font-medium text-neutral-900">Your orders will show here</h3>
            <p className="mt-2 max-w-md text-sm text-neutral-500">
              This is where you can view all the orders placed from your collections. You can search by order #, customer name or filter by order status.
            </p>
          </div>
        )
      ) : (
        <div className="card divide-y divide-neutral-100">
          {orders.map((o) => (
            <Link key={o.id} href={`/store/orders/${o.id}`} className="flex items-center gap-x-4 gap-y-1 flex-wrap sm:flex-nowrap px-4 py-3 hover:bg-neutral-50">
              <div className="w-20 shrink-0">
                <p className="text-sm font-medium">
                  {o.number}
                  {o.atCost ? <span className="ml-2 text-[11px] font-normal px-1.5 py-0.5 rounded-full bg-neutral-100 text-neutral-700">At cost</span> : null}
                </p>
              </div>
              <div className="flex-1 min-w-[12rem]">
                <p className="text-sm truncate">
                  {o.customerName} <span className="text-neutral-400">· {o.customerEmail}</span>
                </p>
                <p className="text-xs text-neutral-400 truncate">
                  {o.collection?.name ?? "-"} · {o.items.reduce((s, i) => s + i.qty, 0)} item(s) · {formatDateTime(o.createdAt)}
                </p>
              </div>
              {o.paymentStatus === "AWAITING_PAYMENT" && (
                <span className="text-[11px] uppercase tracking-wide px-2 py-0.5 rounded bg-amber-50 text-amber-700 shrink-0">Awaiting payment</span>
              )}
              <span className="text-[11px] uppercase tracking-wide px-2 py-0.5 rounded border border-neutral-200 text-neutral-500 shrink-0">
                {o.fulfillment}
              </span>
              <span className={`text-[11px] uppercase tracking-wide px-2 py-1 rounded shrink-0 ${STATUS_STYLES[o.status] ?? ""}`}>
                {o.status}
              </span>
              <p className="text-sm font-medium w-20 text-right shrink-0">{fmtMoney(o.totalCents + o.giftCardCents)}</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

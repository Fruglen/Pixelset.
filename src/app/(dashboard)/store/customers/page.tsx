import Link from "next/link";
import { requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getStoreProfile } from "@/lib/store";
import { formatStoreMoney } from "@/lib/store-rates";
import { formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

// GLE-207: Store Customers page
// Shows buyers from real orders data.

export default async function StoreCustomersPage(props: { searchParams: Promise<{ q?: string }> }) {
  const searchParams = await props.searchParams;
  const q = (searchParams.q ?? "").trim().toLowerCase();
  const user = (await requirePageUser());
  const profile = await getStoreProfile(user.id);
  const fmtMoney = (c: number) => formatStoreMoney(c, profile.currency);

  // Get all orders and extract unique customers
  const orders = await db.order.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      number: true,
      customerName: true,
      customerEmail: true,
      totalCents: true,
      giftCardCents: true,
      status: true,
      createdAt: true,
    },
  });

  // Group by customer email
  const customerMap = new Map<string, {
    email: string;
    name: string;
    orderCount: number;
    totalSpent: number;
    lastOrder: Date;
    orders: typeof orders;
  }>();

  for (const order of orders) {
    const email = order.customerEmail.toLowerCase();
    const existing = customerMap.get(email);
    if (existing) {
      existing.orderCount++;
      existing.totalSpent += order.totalCents + order.giftCardCents;
      existing.orders.push(order);
      if (order.createdAt > existing.lastOrder) {
        existing.lastOrder = order.createdAt;
        existing.name = order.customerName; // Use most recent name
      }
    } else {
      customerMap.set(email, {
        email: order.customerEmail,
        name: order.customerName,
        orderCount: 1,
        totalSpent: order.totalCents + order.giftCardCents,
        lastOrder: order.createdAt,
        orders: [order],
      });
    }
  }

  const allCustomers = Array.from(customerMap.values()).sort(
    (a, b) => b.lastOrder.getTime() - a.lastOrder.getTime()
  );
  const customers = q
    ? allCustomers.filter((c) => c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q))
    : allCustomers;

  // Export: CSV of the customers currently shown, built server-side.
  const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const csv = [
    ["Name", "Email", "Orders", "Total Spent", "Last Order"].map(cell).join(","),
    ...customers.map((c) =>
      [c.name, c.email, c.orderCount, (c.totalSpent / 100).toFixed(2), c.lastOrder.toISOString().slice(0, 10)].map(cell).join(",")
    ),
  ].join("\n");
  const exportHref = `data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`;

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-sans font-medium text-neutral-900">Customers</h1>
        <p className="text-neutral-500 mt-1">
          {allCustomers.length} customer{allCustomers.length === 1 ? "" : "s"} who have made purchases
        </p>
      </div>

      <div className="flex items-center gap-3 mb-4">
        <form action="/store/customers" method="get" className="flex-1 max-w-sm">
          <input
            type="search"
            name="q"
            defaultValue={searchParams.q ?? ""}
            placeholder="Search customers"
            aria-label="Search customers"
            className="input"
          />
        </form>
        <span className="flex-1" />
        <a href={exportHref} download="customers.csv" className="text-xs underline text-neutral-500">
          Export
        </a>
      </div>

      {customers.length === 0 && q ? (
        <p className="text-sm text-neutral-400 py-8 text-center">No customers match your search.</p>
      ) : customers.length === 0 ? (
        <div className="text-center py-16 bg-neutral-50 rounded-xl">
          <div className="mx-auto h-12 w-12 text-neutral-300 mb-4">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}>
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
          </div>
          <h3 className="text-lg font-medium text-neutral-900">No customers yet</h3>
          <p className="text-sm text-neutral-500 mt-2">
            Customers who place orders in your store will appear here.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-neutral-200 rounded-xl overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-neutral-100 bg-neutral-50">
                <th className="text-left text-xs font-medium uppercase tracking-wide text-neutral-500 px-5 py-3">
                  Customer
                </th>
                <th className="text-left text-xs font-medium uppercase tracking-wide text-neutral-500 px-5 py-3">
                  Email
                </th>
                <th className="text-right text-xs font-medium uppercase tracking-wide text-neutral-500 px-5 py-3">
                  Orders
                </th>
                <th className="text-right text-xs font-medium uppercase tracking-wide text-neutral-500 px-5 py-3">
                  Total Spent
                </th>
                <th className="text-right text-xs font-medium uppercase tracking-wide text-neutral-500 px-5 py-3">
                  Last Order
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {customers.map((customer) => (
                <tr key={customer.email} className="hover:bg-neutral-50 transition-colors">
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <div className="h-9 w-9 rounded-full bg-neutral-100 text-neutral-500 text-sm font-medium flex items-center justify-center">
                        {customer.name.charAt(0).toUpperCase()}
                      </div>
                      <span className="font-medium text-neutral-900">{customer.name}</span>
                    </div>
                  </td>
                  <td className="px-5 py-4 text-neutral-600">
                    <a href={`mailto:${customer.email}`} className="hover:text-brand-600 hover:underline">
                      {customer.email}
                    </a>
                  </td>
                  <td className="px-5 py-4 text-right text-neutral-600">
                    <Link
                      href={`/store/orders?email=${encodeURIComponent(customer.email)}`}
                      className="hover:text-brand-600 hover:underline"
                    >
                      {customer.orderCount}
                    </Link>
                  </td>
                  <td className="px-5 py-4 text-right font-medium text-neutral-900">
                    {fmtMoney(customer.totalSpent)}
                  </td>
                  <td className="px-5 py-4 text-right text-neutral-500 text-sm">
                    {formatDateTime(customer.lastOrder)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

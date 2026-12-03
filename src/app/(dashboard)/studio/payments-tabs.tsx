"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// GLE-216: Pixieset Payments sub-nav (inventory §6e).
// Invoices / Payment Links / Transactions / Payouts / Reports.
export const PAYMENTS_TABS = [
  { href: "/studio/invoices", label: "Invoices" },
  { href: "/studio/reports/links", label: "Payment Links" },
  { href: "/studio/reports/transactions", label: "Transactions" },
  { href: "/studio/reports/payouts", label: "Payouts" },
  { href: "/studio/reports", label: "Reports", exact: true },
];

export function PaymentsTabs() {
  const pathname = usePathname();
  return (
    <div className="border-b border-neutral-200 flex gap-6 overflow-x-auto mb-6">
      {PAYMENTS_TABS.map((tab) => {
        const active = tab.exact ? pathname === tab.href : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`pb-2.5 text-sm whitespace-nowrap ${active ? "tab-active" : "tab-inactive"}`}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}

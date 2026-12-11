import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { paymentRows } from "@/lib/studio-payments";
import { PaymentsTabs } from "../../payments-tabs";
import { PayoutPanel } from "./payout-panel";

export const dynamic = "force-dynamic";

function money(cents: number) {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// GLE-216: Payments > Payouts (inventory §6e), manual rails only.
// Pixora never holds client money: clients pay the photographer directly
// (Zelle, Cash App, Venmo, check, cash). A "payout" here is simply the day's
// photographer-confirmed receipts, grouped by date. No bank connect.
export default async function StudioPayoutsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const [rows, profile] = await Promise.all([
    paymentRows(user.id),
    db.studioProfile.findUnique({ where: { userId: user.id }, select: { manualEnabled: true, manualInstructions: true } }),
  ]);

  const byDay = new Map<string, { cents: number; count: number; methods: Set<string> }>();
  for (const r of rows) {
    const v = r.amountCents + r.tipCents;
    if (v <= 0) continue;
    const d = r.date.slice(0, 10);
    const g = byDay.get(d) ?? { cents: 0, count: 0, methods: new Set<string>() };
    g.cents += v;
    g.count += 1;
    g.methods.add(r.method || "other");
    byDay.set(d, g);
  }
  const payouts = Array.from(byDay.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  const manualOn = !!profile?.manualEnabled;

  return (
    <>
      <PaymentsTabs />
      <div className="space-y-6">
        <h1 className="font-display text-2xl">Payouts</h1>

        <PayoutPanel />

        <div className="grid md:grid-cols-2 gap-3">
          <div className="card p-4">
            <p className="text-xs text-neutral-500">Payout Schedule</p>
            <p className="text-lg font-medium mt-1">Daily</p>
            <p className="text-xs text-neutral-500 mt-1">
              Payments clients send you directly (cash, transfer) land in your own account the day they send them. Card payments are paid out by Stripe.
            </p>
          </div>
          <div className="card p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs text-neutral-500">Payout Method</p>
                <p className="text-lg font-medium mt-1">{manualOn ? "Manual payments" : "Not set up"}</p>
              </div>
              <Link href="/studio/settings" className="text-xs underline text-neutral-600">
                {manualOn ? "Edit" : "Set up"}
              </Link>
            </div>
            {manualOn ? (
              profile?.manualInstructions.trim() ? (
                <p className="text-xs text-neutral-600 mt-2 whitespace-pre-line line-clamp-4">{profile.manualInstructions}</p>
              ) : (
                <p className="text-xs text-neutral-500 mt-2">Add your Zelle, Cash App, Venmo or check details in Studio Settings so clients know where to pay.</p>
              )
            ) : (
              <p className="text-xs text-neutral-500 mt-2">Turn on manual payments (Zelle, Cash App, Venmo, check) in Studio Settings to start accepting payments.</p>
            )}
          </div>
        </div>

        {payouts.length === 0 ? (
          <div className="card p-10 text-center">
            <p className="font-medium">No payouts yet</p>
            <p className="text-sm text-neutral-500 mt-1">Payouts will appear here once you start accepting payments.</p>
          </div>
        ) : (
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide text-neutral-400 border-b border-neutral-200">
                  <th className="text-left px-4 py-2 font-medium">Date</th>
                  <th className="text-left px-4 py-2 font-medium">Status</th>
                  <th className="text-left px-4 py-2 font-medium">Payments</th>
                  <th className="text-left px-4 py-2 font-medium">Method</th>
                  <th className="text-right px-4 py-2 font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {payouts.map(([d, g]) => (
                  <tr key={d} className="border-b border-neutral-100">
                    <td className="px-4 py-2 whitespace-nowrap">
                      {new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                    </td>
                    <td className="px-4 py-2">
                      <span className="text-[11px] uppercase tracking-wide rounded px-1.5 py-0.5 bg-emerald-50 text-emerald-700">Received</span>
                    </td>
                    <td className="px-4 py-2">{g.count}</td>
                    <td className="px-4 py-2 capitalize">{Array.from(g.methods).join(", ")}</td>
                    <td className="px-4 py-2 text-right">{money(g.cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

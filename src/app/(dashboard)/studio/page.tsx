import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  applyScheduledSends,
  fmtMoney,
  invoiceEffectiveStatus,
} from "@/lib/studio";
import { contractDisplayStatus } from "@/lib/contract-docs";
import { formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

// GLE-208: Studio Manager Home
// Payments summary list, recent projects, upcoming sessions, recent invoices, recent documents.
// NO setup checklist on home (moved to Settings).

export default async function StudioHomePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  await applyScheduledSends(user.id);

  const now = new Date();

  // Fetch all data in parallel
  const [
    invoices,
    contracts,
    questionnaires,
    projects,
    upcomingSessions,
  ] = await Promise.all([
    db.invoice.findMany({
      where: { userId: user.id },
      include: { installments: true, contact: true },
      orderBy: { createdAt: "desc" },
    }),
    db.contract.findMany({
      where: { userId: user.id },
      include: { contact: true },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    db.questionnaire.findMany({
      where: { userId: user.id },
      include: { responses: { take: 1 } },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    db.project.findMany({
      where: { userId: user.id },
      include: { contact: true },
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
    db.booking.findMany({
      where: { userId: user.id, startsAt: { gte: now }, status: { in: ["CONFIRMED", "PENDING"] } },
      include: { contact: true, sessionType: true },
      orderBy: { startsAt: "asc" },
      take: 5,
    }),
  ]);

  // Calculate payments summary
  let totalReceived = 0;
  let totalPending = 0;
  let overdueCount = 0;

  for (const inv of invoices) {
    const status = invoiceEffectiveStatus(inv.status, inv.installments);
    for (const inst of inv.installments) {
      if (inst.paidAt) {
        totalReceived += inst.amountCents;
      } else if (status !== "DRAFT") {
        totalPending += inst.amountCents;
      }
    }
    if (status === "OVERDUE") overdueCount++;
  }

  // Recent documents (contracts + questionnaires combined)
  const recentDocs = [
    ...contracts.map((c) => ({
      id: c.id,
      type: "Contract" as const,
      name: c.title,
      contact: c.contact?.name ?? "No contact",
      status: contractDisplayStatus(c),
      href: `/studio/contracts/${c.id}`,
      date: c.createdAt,
    })),
    ...questionnaires.map((q) => ({
      id: q.id,
      type: "Questionnaire" as const,
      name: q.name,
      contact: q.responses.length > 0 ? `${q.responses.length} response${q.responses.length === 1 ? "" : "s"}` : "No responses",
      status: q.responses.length > 0 ? "HAS_RESPONSES" : "DRAFT",
      href: `/studio/questionnaires/${q.id}`,
      date: q.createdAt,
    })),
  ].sort((a, b) => b.date.getTime() - a.date.getTime()).slice(0, 5);

  // Recent invoices
  const recentInvoices = invoices.slice(0, 5).map((inv) => ({
    id: inv.id,
    number: inv.number,
    contact: inv.contact?.name ?? "No contact",
    total: inv.installments.reduce((s, i) => s + i.amountCents, 0),
    status: invoiceEffectiveStatus(inv.status, inv.installments),
    date: inv.createdAt,
  }));

  return (
    <div className="space-y-8">
      {/* Page title */}
      <div>
        <h1 className="text-2xl font-sans font-medium text-neutral-900">Home</h1>
      </div>

      {/* Payments summary */}
      <section className="bg-neutral-50 rounded-xl p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-medium uppercase tracking-wide text-neutral-500">Payments</h2>
          <Link href="/studio/reports" className="text-sm text-brand-600 hover:underline">
            View all
          </Link>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6">
          <div>
            <p className="text-2xl font-medium text-neutral-900">{fmtMoney(totalReceived)}</p>
            <p className="text-sm text-neutral-500 mt-1">Received</p>
          </div>
          <div>
            <p className="text-2xl font-medium text-neutral-900">{fmtMoney(totalPending)}</p>
            <p className="text-sm text-neutral-500 mt-1">Pending</p>
          </div>
          <div>
            <p className={`text-2xl font-medium ${overdueCount > 0 ? "text-red-600" : "text-neutral-900"}`}>
              {overdueCount}
            </p>
            <p className="text-sm text-neutral-500 mt-1">Overdue invoices</p>
          </div>
        </div>
      </section>

      {/* Two column layout */}
      <div className="grid lg:grid-cols-2 gap-6">
        {/* Recent Projects */}
        <section className="bg-white border border-neutral-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-medium uppercase tracking-wide text-neutral-500">Recent Projects</h2>
            <Link href="/studio/projects" className="text-sm text-brand-600 hover:underline">
              View all
            </Link>
          </div>
          {projects.length === 0 ? (
            <p className="text-sm text-neutral-400">No projects yet.</p>
          ) : (
            <ul className="divide-y divide-neutral-100">
              {projects.map((p) => (
                <li key={p.id} className="py-3 flex items-center justify-between">
                  <div>
                    <Link href={`/studio/projects/${p.id}`} className="font-medium text-neutral-900 hover:underline">
                      {p.name}
                    </Link>
                    <p className="text-sm text-neutral-500">{p.contact?.name ?? "No contact"}</p>
                  </div>
                  <span className={`text-xs px-2 py-1 rounded-full ${
                    p.stage === "COMPLETE" ? "bg-emerald-100 text-emerald-700" :
                    p.stage === "BOOKED" ? "bg-blue-100 text-blue-700" :
                    p.stage === "IN_PROGRESS" ? "bg-amber-100 text-amber-700" :
                    "bg-neutral-100 text-neutral-600"
                  }`}>
                    {p.stage.replace("_", " ")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Upcoming Sessions */}
        <section className="bg-white border border-neutral-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-medium uppercase tracking-wide text-neutral-500">Upcoming Sessions</h2>
            <Link href="/studio/calendar" className="text-sm text-brand-600 hover:underline">
              Calendar
            </Link>
          </div>
          {upcomingSessions.length === 0 ? (
            <p className="text-sm text-neutral-400">No upcoming sessions.</p>
          ) : (
            <ul className="divide-y divide-neutral-100">
              {upcomingSessions.map((b) => (
                <li key={b.id} className="py-3 flex items-center justify-between">
                  <div>
                    <p className="font-medium text-neutral-900">{b.title}</p>
                    <p className="text-sm text-neutral-500">
                      {formatDateTime(b.startsAt)}
                      {b.contact ? ` · ${b.contact.name}` : ""}
                    </p>
                  </div>
                  <span className={`text-xs px-2 py-1 rounded-full ${
                    b.paymentStatus === "PAID" ? "bg-emerald-100 text-emerald-700" :
                    b.paymentStatus === "RETAINER_PAID" ? "bg-amber-100 text-amber-700" :
                    "bg-neutral-100 text-neutral-600"
                  }`}>
                    {b.paymentStatus === "PAID" ? "Paid" :
                     b.paymentStatus === "RETAINER_PAID" ? "Retainer" : "Unpaid"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Recent Invoices */}
        <section className="bg-white border border-neutral-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-medium uppercase tracking-wide text-neutral-500">Recent Invoices</h2>
            <Link href="/studio/invoices" className="text-sm text-brand-600 hover:underline">
              View all
            </Link>
          </div>
          {recentInvoices.length === 0 ? (
            <p className="text-sm text-neutral-400">No invoices yet.</p>
          ) : (
            <ul className="divide-y divide-neutral-100">
              {recentInvoices.map((inv) => (
                <li key={inv.id} className="py-3 flex items-center justify-between">
                  <div>
                    <Link href={`/studio/invoices/${inv.id}`} className="font-medium text-neutral-900 hover:underline">
                      #{inv.number}
                    </Link>
                    <p className="text-sm text-neutral-500">{inv.contact}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-medium text-neutral-900">{fmtMoney(inv.total)}</p>
                    <span className={`text-xs ${
                      inv.status === "PAID" ? "text-emerald-600" :
                      inv.status === "OVERDUE" ? "text-red-600" :
                      "text-neutral-500"
                    }`}>
                      {inv.status}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Recent Documents */}
        <section className="bg-white border border-neutral-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-medium uppercase tracking-wide text-neutral-500">Recent Documents</h2>
            <Link href="/studio/contracts" className="text-sm text-brand-600 hover:underline">
              View all
            </Link>
          </div>
          {recentDocs.length === 0 ? (
            <p className="text-sm text-neutral-400">No documents yet.</p>
          ) : (
            <ul className="divide-y divide-neutral-100">
              {recentDocs.map((doc) => (
                <li key={doc.id} className="py-3 flex items-center justify-between">
                  <div>
                    <Link href={doc.href} className="font-medium text-neutral-900 hover:underline">
                      {doc.name}
                    </Link>
                    <p className="text-sm text-neutral-500">
                      {doc.type} · {doc.contact}
                    </p>
                  </div>
                  <span className={`text-xs px-2 py-1 rounded-full ${
                    doc.status === "SIGNED" || doc.status === "COMPLETED" || doc.status === "HAS_RESPONSES" ? "bg-emerald-100 text-emerald-700" :
                    doc.status === "AWAITING_BUSINESS" ? "bg-amber-100 text-amber-800" :
                    doc.status === "SENT" || doc.status === "AWAITING_SECOND" ? "bg-blue-100 text-blue-700" :
                    "bg-neutral-100 text-neutral-600"
                  }`}>
                    {doc.status === "HAS_RESPONSES" ? "Active" : doc.status === "AWAITING_BUSINESS" ? "Needs your signature" : doc.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

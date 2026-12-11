import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { calcTotals, invoiceEffectiveStatus, parseItems } from "@/lib/studio";
import { parseQuantities, parseSelection, quoteTotals } from "@/lib/quote-qty";
import { PaymentsTabs } from "../payments-tabs";
import { InvoicesClient } from "./invoices-client";

export const dynamic = "force-dynamic";

export default async function InvoicesPage(props: { searchParams: Promise<{ new?: string; kind?: string }> }) {
  const searchParams = await props.searchParams;
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const [invoices, quotes, contacts] = await Promise.all([
    db.invoice.findMany({
      where: { userId: user.id },
      include: { contact: true, installments: true },
      orderBy: { createdAt: "desc" },
    }),
    db.quote.findMany({
      where: { userId: user.id },
      include: { contact: true, invoice: { select: { id: true, number: true } } },
      orderBy: { createdAt: "desc" },
    }),
    db.contact.findMany({ where: { userId: user.id }, orderBy: { name: "asc" } }),
  ]);

  return (
    <>
    <PaymentsTabs />
    <InvoicesClient
      openNew={searchParams.new === "1"}
      openKind={searchParams.kind === "quote" ? "quote" : "invoice"}
      invoices={invoices.map((i) => {
        const totals = calcTotals(parseItems(i.items), i.taxRate, i.discountType, i.discountValue, i.tipCents);
        const paid = i.installments.filter((x) => x.paidAt).reduce((n, x) => n + x.amountCents, 0);
        return {
          id: i.id,
          number: i.number,
          title: i.title,
          contactName: i.contact?.name ?? "",
          status: invoiceEffectiveStatus(i.status, i.installments, i.dueDate),
          totalCents: totals.total,
          paidCents: i.status === "PAID" && i.installments.length === 0 ? totals.total : paid,
          installments: i.installments.length,
          dueDate: i.dueDate?.toISOString() ?? "",
          currency: i.currency,
          scheduled: i.status === "DRAFT" && !!i.scheduledSendAt,
        };
      })}
      quotes={quotes.map((q) => {
        // M50: the client's selection and chosen quantities once answered, the default selection before.
        const totals = quoteTotals(q.items, parseSelection(q.selection), parseQuantities(q.quantities), q.taxRate, q.discountType, q.discountValue);
        return {
          id: q.id,
          number: q.number,
          title: q.title,
          contactName: q.contact?.name ?? "",
          status: q.status,
          totalCents: totals.total,
          invoiceId: q.invoice?.id ?? "",
          invoiceNumber: q.invoice?.number ?? "",
        };
      })}
      contacts={contacts.map((c) => ({ id: c.id, name: c.name }))}
    />
    </>
  );
}

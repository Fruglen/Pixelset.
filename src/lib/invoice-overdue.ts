import { db } from "./db";
import { notify } from "./notify";
import { invoiceEffectiveStatus } from "./studio";

// P17: "An invoice is overdue" (email and push toggles). Each invoice raises
// one alert the first time it turns overdue; the bell entry is the record.
export function overdueTitle(number: string) {
  return `Invoice ${number} is overdue`;
}

export async function alertOverdueInvoices(userId: string): Promise<number> {
  const open = await db.invoice.findMany({
    where: { userId, status: { notIn: ["DRAFT", "PAID", "CANCELLED"] } },
    select: { id: true, number: true, title: true, status: true, dueDate: true, installments: { select: { dueDate: true, paidAt: true, amountCents: true } } },
    take: 500,
  });
  let n = 0;
  for (const inv of open) {
    if (invoiceEffectiveStatus(inv.status, inv.installments, inv.dueDate) !== "OVERDUE") continue;
    const title = overdueTitle(inv.number);
    const seen = await db.notification.findFirst({ where: { userId, title }, select: { id: true } });
    if (seen) continue;
    await notify(userId, "INVOICE_OVERDUE", title, inv.title || "", `/studio/invoices/${inv.id}`);
    n++;
  }
  return n;
}

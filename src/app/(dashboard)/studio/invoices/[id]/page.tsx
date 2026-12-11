import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { invoiceEffectiveStatus, parseItems } from "@/lib/studio";
import { InvoiceEditor } from "./invoice-editor";
import { parseSchedule } from "@/lib/studio-flow";

export const dynamic = "force-dynamic";

export default async function InvoiceEditPage({ params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const invoice = await db.invoice.findFirst({
    where: { id: params.id, userId: user.id },
    include: { contact: true, installments: { orderBy: { order: "asc" } }, booking: true, quote: true },
  });
  if (!invoice) notFound();

  const contacts = await db.contact.findMany({ where: { userId: user.id }, orderBy: { name: "asc" } });
  // Photos the photographer can pick as the invoice's featured photo.
  const photos = await db.photo.findMany({
    where: { collection: { userId: user.id } },
    orderBy: { createdAt: "desc" },
    take: 24,
    select: { id: true, url: true, filename: true, mediaType: true, posterUrl: true },
  });

  return (
    <InvoiceEditor
      invoice={{
        id: invoice.id,
        number: invoice.number,
        title: invoice.title,
        status: invoice.status,
        effectiveStatus: invoiceEffectiveStatus(invoice.status, invoice.installments),
        token: invoice.token,
        contactId: invoice.contactId ?? "",
        dueDate: invoice.dueDate ? invoice.dueDate.toISOString().slice(0, 10) : "",
        items: parseItems(invoice.items),
        taxRate: invoice.taxRate,
        discountType: invoice.discountType,
        discountValue: invoice.discountValue,
        tipCents: invoice.tipCents,
        notes: invoice.notes,
        bookingTitle: invoice.booking?.title ?? "",
        quoteNumber: invoice.quote?.number ?? "",
        template: invoice.template,
        featuredPhotoUrl: invoice.featuredPhotoUrl,
        paymentMethods: invoice.paymentMethods.split(",").map((m) => m.trim()).filter(Boolean),
        reminderSchedule: parseSchedule(invoice.reminderSchedule),
        remindersSent: parseSchedule(invoice.remindersSent),
        installments: invoice.installments.map((i) => ({
          label: i.label,
          dueDate: i.dueDate.toISOString().slice(0, 10),
          amount: (i.amountCents / 100).toFixed(2),
          paid: !!i.paidAt,
        })),
      }}
      contacts={contacts.map((c) => ({ id: c.id, name: c.name }))}
      photos={photos.map((p) => ({
        id: p.id,
        url: p.url,
        filename: p.filename,
        // Picker thumbnails must be small JPEG renditions, never the
        // original file: originals are multi-MB and RAW (.ARW/.NEF) files
        // cannot render in a browser at all, which broke this picker.
        thumbUrl:
          p.mediaType === "IMAGE"
            ? `/api/preview/${p.id}?w=320`
            : p.posterUrl || `/api/preview/${p.id}?w=320`,
        // What gets stored as the featured photo when this photo is
        // picked: the original for images, a renderable rendition for RAW.
        pickUrl: p.mediaType === "RAW" ? p.posterUrl || `/api/preview/${p.id}?w=1600` : p.url,
      }))}
    />
  );
}

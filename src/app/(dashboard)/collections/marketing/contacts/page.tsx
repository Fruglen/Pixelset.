import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/auth";
import ContactsListClient from "./contacts-list-client";

export const dynamic = "force-dynamic";

// GLE-210: Marketing > Contacts, from the studio contacts (the same records
// campaigns send to).
export default async function MarketingContactsPage() {
  const user = (await requirePageUser());
  const contacts = await db.contact.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, email: true, createdAt: true, source: true, unsubscribedAt: true },
  });
  return (
    <ContactsListClient
      contacts={contacts.map((c) => ({ id: c.id, name: c.name, email: c.email, source: c.source, createdAt: c.createdAt.toISOString(), unsubscribedAt: c.unsubscribedAt ? c.unsubscribedAt.toISOString() : null }))}
    />
  );
}

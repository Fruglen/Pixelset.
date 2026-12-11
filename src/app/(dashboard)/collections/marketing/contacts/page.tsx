import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/auth";
import ContactsListClient from "./contacts-list-client";
import { SOURCE_LABELS } from "@/lib/subscribers";

export const dynamic = "force-dynamic";

// Marketing > Contacts. One row per email address: the marketing list
// (people who joined from a gallery, the pop-up or the sign-up page) merged
// with the studio contacts, each with its status (subscribed, unsubscribed or
// cleaned), where it came from and which collections it joined in.
export default async function MarketingContactsPage() {
  const user = (await requirePageUser());
  const [contacts, subscribers, collections] = await Promise.all([
    db.contact.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, email: true, createdAt: true, source: true, unsubscribedAt: true, collections: { select: { name: true } } },
    }),
    db.subscriber.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }),
    db.collection.findMany({ where: { userId: user.id }, select: { id: true, name: true } }),
  ]);
  const colName = new Map(collections.map((c) => [c.id, c.name]));
  const CONTACT_SOURCES: Record<string, string> = { MANUAL: "Added by you", GALLERY: "Gallery", WEBSITE_FORM: "Website form", LEAD_FORM: "Lead form", BOOKING: "Booking", IMPORT: "Imported" };
  type Row = { key: string; contactId: string | null; name: string; email: string; source: string; status: "SUBSCRIBED" | "UNSUBSCRIBED" | "CLEANED" | "NO_EMAIL"; collections: string[]; createdAt: string };
  const rows = new Map<string, Row>();
  for (const s of subscribers) {
    rows.set(s.email, {
      key: `s-${s.id}`,
      contactId: null,
      name: s.name,
      email: s.email,
      source: SOURCE_LABELS[s.source] ?? s.source,
      status: s.status === "CLEANED" ? "CLEANED" : s.status === "UNSUBSCRIBED" ? "UNSUBSCRIBED" : "SUBSCRIBED",
      collections: s.collectionIds.split(",").filter(Boolean).map((id) => colName.get(id)).filter((n): n is string => !!n),
      createdAt: s.createdAt.toISOString(),
    });
  }
  let n = 0;
  for (const c of contacts) {
    const email = c.email.toLowerCase().trim();
    const existing = email ? rows.get(email) : undefined;
    if (existing) {
      existing.contactId = c.id;
      if (!existing.name) existing.name = c.name;
      for (const col of c.collections) if (!existing.collections.includes(col.name)) existing.collections.push(col.name);
      if (c.unsubscribedAt && existing.status === "SUBSCRIBED") existing.status = "UNSUBSCRIBED";
      continue;
    }
    rows.set(email || `none-${n++}`, {
      key: `c-${c.id}`,
      contactId: c.id,
      name: c.name,
      email,
      source: CONTACT_SOURCES[c.source] ?? (c.source || "Added by you"),
      status: !email ? "NO_EMAIL" : c.unsubscribedAt ? "UNSUBSCRIBED" : "SUBSCRIBED",
      collections: c.collections.map((x) => x.name),
      createdAt: c.createdAt.toISOString(),
    });
  }
  const list = Array.from(rows.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return <ContactsListClient contacts={list} />;
}

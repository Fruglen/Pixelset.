import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ProjectsBoard } from "./projects-board";
import { syncWebsiteLeads } from "@/lib/studio-flow";
import { calcTotals, parseItems } from "@/lib/studio";
import { getProjectTypes, getStages } from "@/lib/project-stages-server";

export const dynamic = "force-dynamic";

export default async function ProjectsPage(props: { searchParams: Promise<{ view?: string }> }) {
  const searchParams = await props.searchParams;
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  // Night build: website form submissions open Inquiry cards here too.
  await syncWebsiteLeads(user.id).catch(() => 0);

  const [projects, contacts, stages, types] = await Promise.all([
    db.project.findMany({
      where: { userId: user.id },
      include: { contact: true, booking: true, type: true },
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    }),
    db.contact.findMany({ where: { userId: user.id }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    getStages(user.id),
    getProjectTypes(user.id),
  ]);

  // M74: value (the session total, else what has been invoiced to the client)
  // and last activity (card edits, the session booking, emails with the client).
  const contactIds = Array.from(new Set(projects.map((p) => p.contactId).filter(Boolean))) as string[];
  const emails = Array.from(new Set(projects.map((p) => p.contact?.email).filter(Boolean))) as string[];
  const [invoices, messages] = await Promise.all([
    contactIds.length
      ? db.invoice.findMany({
          where: { userId: user.id, contactId: { in: contactIds }, status: { not: "CANCELLED" } },
          select: { contactId: true, items: true, taxRate: true, discountType: true, discountValue: true, tipCents: true },
        })
      : Promise.resolve([]),
    emails.length
      ? db.studioMessage.groupBy({ by: ["email"], where: { userId: user.id, email: { in: emails } }, _max: { createdAt: true } })
      : Promise.resolve([]),
  ]);
  const billed = new Map<string, number>();
  for (const i of invoices) {
    if (!i.contactId) continue;
    const t = calcTotals(parseItems(i.items), i.taxRate, i.discountType, i.discountValue, i.tipCents);
    billed.set(i.contactId, (billed.get(i.contactId) ?? 0) + t.total);
  }
  const lastMail = new Map(messages.map((m) => [m.email, m._max.createdAt]));

  return (
    <ProjectsBoard
      initialView={searchParams.view === "archived" ? "archived" : undefined}
      stages={stages}
      types={types}
      projects={projects.map((p) => {
        const times = [p.updatedAt, p.booking?.createdAt, p.contact?.email ? lastMail.get(p.contact.email) : null]
          .filter((d): d is Date => d instanceof Date)
          .map((d) => d.getTime());
        const value = p.booking && p.booking.totalCents > 0 ? p.booking.totalCents : p.contactId ? billed.get(p.contactId) ?? null : null;
        return {
          id: p.id,
          name: p.name,
          stage: p.stage,
          notes: p.notes,
          typeId: p.typeId ?? "",
          typeName: p.type?.name ?? "",
          typeColor: p.type?.color ?? "",
          contactName: p.contact?.name ?? "",
          sessionDate: p.booking?.startsAt.toISOString() ?? "",
          valueCents: value,
          lastActivity: new Date(Math.max(...times)).toISOString(),
          createdAt: p.createdAt.toISOString(),
          archivedAt: p.archivedAt?.toISOString() ?? "",
        };
      })}
      contacts={contacts}
    />
  );
}

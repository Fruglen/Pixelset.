import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { DEFAULT_TEMPLATES } from "@/lib/emails";
import { SMART_FIELDS } from "@/lib/studio";
import { addressLine, parseCustomVariables } from "@/lib/contract-vars";
import { TemplatesClient, type TemplateTab } from "./templates-client";

export const dynamic = "force-dynamic";

const TABS: TemplateTab[] = ["contracts", "invoices", "questionnaires", "quotes", "emails"];

// GLE-216: Studio Manager > Templates (inventory §6h). A unified index over the
// existing template data; every row opens the existing editor and
// "+ New Template" opens the existing create flow for the active tab.
// Invoices and quotes have no template model yet, so they show the empty states.
export default async function StudioTemplatesPage(props: { searchParams: Promise<{ tab?: string }> }) {
  const searchParams = await props.searchParams;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const tab = (TABS as string[]).includes(searchParams.tab ?? "") ? (searchParams.tab as TemplateTab) : "contracts";

  const [contracts, questionnaires, emails, saved, profile] = await Promise.all([
    db.contractTemplate.findMany({
      where: { userId: user.id },
      include: { _count: { select: { contracts: true, sessionTypes: true } } },
      orderBy: { createdAt: "asc" },
    }),
    db.questionnaire.findMany({
      where: { userId: user.id },
      select: { id: true, name: true, fields: true, kind: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    db.emailTemplate.findMany({ where: { userId: user.id }, orderBy: { updatedAt: "desc" } }),
    // M72: free-form saved email templates
    db.studioEmailTemplate.findMany({ where: { userId: user.id }, orderBy: [{ category: "asc" }, { name: "asc" }] }),
    db.studioProfile.findUnique({ where: { userId: user.id }, select: { businessEmail: true, businessPhone: true, businessAddress: true, customVariablesJson: true } }),
  ]);

  const emailName = new Map(DEFAULT_TEMPLATES.map((t) => [t.key, t.name]));

  return (
    <TemplatesClient
      initialTab={tab}
      contracts={contracts.map((t) => ({
        id: t.id,
        name: t.name,
        href: `/studio/contracts/templates/${t.id}`,
        date: t.createdAt.toISOString(),
        detail: `Used by ${t._count.contracts} contract${t._count.contracts === 1 ? "" : "s"}${t._count.sessionTypes ? `, ${t._count.sessionTypes} session type${t._count.sessionTypes === 1 ? "" : "s"}` : ""}`,
      }))}
      questionnaires={questionnaires.map((q) => {
        let count = 0;
        try {
          count = (JSON.parse(q.fields || "[]") as unknown[]).length;
        } catch {
          count = 0;
        }
        return {
          id: q.id,
          name: q.name,
          href: `/studio/questionnaires/${q.id}`,
          date: q.createdAt.toISOString(),
          detail: `${count} question${count === 1 ? "" : "s"}${q.kind === "FEEDBACK" ? " · Feedback" : ""}`,
        };
      })}
      savedEmails={saved.map((t) => ({ id: t.id, name: t.name, subject: t.subject, body: t.body, category: t.category, updatedAt: t.updatedAt.toISOString() }))}
      smartFields={[...SMART_FIELDS.slice(0, 1), { token: "{{client_first_name}}", label: "Client first name" }, ...SMART_FIELDS.slice(1)]}
      customVariables={parseCustomVariables(profile?.customVariablesJson)}
      business={{
        business_name: user.businessName || user.name,
        photographer_name: user.name,
        business_email: profile?.businessEmail ?? "",
        business_phone: profile?.businessPhone ?? "",
        business_address: addressLine(profile?.businessAddress),
      }}
      emails={emails.map((e) => ({
        id: e.id,
        name: emailName.get(e.key) ?? e.key,
        href: "/settings/emails",
        date: e.updatedAt.toISOString(),
        detail: e.subject,
      }))}
    />
  );
}

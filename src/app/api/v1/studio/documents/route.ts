import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { absoluteUrl } from "@/lib/mailer";
import { apiUnauthorized, invoiceOut, studioApiContext } from "@/lib/studio-api";

// Studio build 2026-12-11 (D09): contracts, quotes, questionnaires and invoices in
// one list, newest first, each with the client's link to open it.
// GET /api/v1/studio/documents?type=contract|quote|questionnaire|invoice&contactId=&limit=
const TYPES = ["contract", "quote", "questionnaire", "invoice"] as const;
type DocType = (typeof TYPES)[number];

interface DocRow {
  id: string;
  type: DocType;
  title: string;
  status: string;
  contact: { id: string; name: string; email: string } | null;
  updatedAt: string;
  clientUrl: string;
}

export async function GET(req: NextRequest) {
  const ctx = await studioApiContext();
  if (!ctx) return apiUnauthorized();
  const sp = req.nextUrl.searchParams;
  const typeRaw = (sp.get("type") || "").toLowerCase();
  if (typeRaw && !TYPES.includes(typeRaw as DocType)) return NextResponse.json({ error: `type must be one of ${TYPES.join(", ")}` }, { status: 400 });
  const want = (t: DocType) => !typeRaw || typeRaw === t;
  const contactId = sp.get("contactId") || undefined;
  const limit = Math.min(Math.max(Number(sp.get("limit")) || 50, 1), 200);
  const userId = ctx.user.id;
  const byContact = contactId ? { contactId } : {};
  const take = limit;

  const [contracts, quotes, questionnaires, invoices] = await Promise.all([
    want("contract") ? db.contract.findMany({ where: { userId, ...byContact }, include: { contact: true }, orderBy: { updatedAt: "desc" }, take }) : [],
    want("quote") ? db.quote.findMany({ where: { userId, ...byContact }, include: { contact: true }, orderBy: { updatedAt: "desc" }, take }) : [],
    want("questionnaire") ? db.questionnaireRequest.findMany({ where: { userId, ...byContact }, orderBy: { createdAt: "desc" }, take }) : [],
    want("invoice") ? db.invoice.findMany({ where: { userId, ...byContact }, include: { contact: true, installments: true }, orderBy: { updatedAt: "desc" }, take }) : [],
  ]);
  const contact = (c: { id: string; name: string; email: string } | null) => (c ? { id: c.id, name: c.name, email: c.email } : null);
  const qNames = questionnaires.length
    ? new Map((await db.questionnaire.findMany({ where: { id: { in: questionnaires.map((q) => q.questionnaireId) } }, select: { id: true, name: true } })).map((q) => [q.id, q.name]))
    : new Map<string, string>();

  const rows: DocRow[] = [
    ...contracts.map((c) => ({
      id: c.id,
      type: "contract" as const,
      title: c.title,
      status: c.signedAt ? "SIGNED" : c.status,
      contact: contact(c.contact),
      updatedAt: c.updatedAt.toISOString(),
      clientUrl: c.status === "DRAFT" ? "" : absoluteUrl(`/sign/${c.token}`),
    })),
    ...quotes.map((q) => ({
      id: q.id,
      type: "quote" as const,
      title: q.title || `Quote ${q.number}`,
      status: q.status,
      contact: contact(q.contact),
      updatedAt: q.updatedAt.toISOString(),
      clientUrl: q.status === "DRAFT" ? "" : absoluteUrl(`/quote/${q.token}`),
    })),
    ...questionnaires.map((q) => ({
      id: q.id,
      type: "questionnaire" as const,
      title: qNames.get(q.questionnaireId) || "Questionnaire",
      status: q.completedAt ? "COMPLETED" : "SENT",
      contact: q.contactId ? { id: q.contactId, name: q.name, email: q.email } : null,
      updatedAt: (q.completedAt ?? q.sentAt).toISOString(),
      clientUrl: absoluteUrl(`/questionnaire/${q.token}`),
    })),
    ...invoices.map((i) => {
      const out = invoiceOut(i);
      return {
        id: i.id,
        type: "invoice" as const,
        title: i.title || `Invoice ${i.number}`,
        status: out.status,
        contact: out.contact ? { id: out.contact.id, name: out.contact.name, email: out.contact.email } : null,
        updatedAt: i.updatedAt.toISOString(),
        clientUrl: out.payUrl,
      };
    }),
  ];
  rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return NextResponse.json({ documents: rows.slice(0, limit) });
}

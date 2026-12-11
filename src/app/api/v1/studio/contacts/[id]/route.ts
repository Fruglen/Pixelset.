import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { absoluteUrl } from "@/lib/mailer";
import { apiUnauthorized, bookingOut, invoiceOut, studioApiContext } from "@/lib/studio-api";

// Studio build 2026-12-11 (D11): one client with their bookings, invoices,
// projects, documents and notes.
// GET /api/v1/studio/contacts/{id}
// Add a note with POST /api/studio/contacts/{id}/notes { body }.
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await studioApiContext();
  if (!ctx) return apiUnauthorized();
  const c = await db.contact.findFirst({
    where: { id: params.id, userId: ctx.user.id },
    include: {
      notes: { orderBy: { createdAt: "desc" } },
      bookings: { include: { sessionType: true }, orderBy: { startsAt: "desc" }, take: 50 },
      invoices: { include: { installments: true }, orderBy: { issueDate: "desc" }, take: 50 },
      projects: { orderBy: { updatedAt: "desc" }, take: 50 },
      contracts: { orderBy: { updatedAt: "desc" }, take: 50 },
      quotes: { orderBy: { updatedAt: "desc" }, take: 50 },
    },
  });
  if (!c) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const questionnaires = await db.questionnaireRequest.findMany({ where: { userId: ctx.user.id, contactId: c.id }, orderBy: { createdAt: "desc" }, take: 50 });
  const lite = { id: c.id, name: c.name, email: c.email, phone: c.phone };
  return NextResponse.json({
    contact: {
      id: c.id,
      name: c.name,
      email: c.email,
      phone: c.phone,
      address: c.address,
      company: c.company,
      state: c.state,
      source: c.source,
      tags: c.tags ? c.tags.split(",").map((t) => t.trim()).filter(Boolean) : [],
      createdAt: c.createdAt.toISOString(),
      webUrl: absoluteUrl(`/studio/contacts/${c.id}`),
      notes: c.notes.map((n) => ({ id: n.id, body: n.body, createdAt: n.createdAt.toISOString() })),
      bookings: c.bookings.map((b) => bookingOut({ ...b, contact: lite })),
      invoices: c.invoices.map((i) => invoiceOut({ ...i, contact: lite })),
      projects: c.projects.map((p) => ({ id: p.id, name: p.name, stage: p.stage, archived: !!p.archivedAt, updatedAt: p.updatedAt.toISOString() })),
      contracts: c.contracts.map((k) => ({ id: k.id, title: k.title, status: k.signedAt ? "SIGNED" : k.status, url: k.status === "DRAFT" ? "" : absoluteUrl(`/sign/${k.token}`) })),
      quotes: c.quotes.map((q) => ({ id: q.id, title: q.title || `Quote ${q.number}`, status: q.status, url: q.status === "DRAFT" ? "" : absoluteUrl(`/quote/${q.token}`) })),
      questionnaires: questionnaires.map((q) => ({ id: q.id, status: q.completedAt ? "COMPLETED" : "SENT", url: absoluteUrl(`/questionnaire/${q.token}`) })),
    },
  });
}

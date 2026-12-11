import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getStages } from "@/lib/project-stages-server";
import { apiUnauthorized, studioApiContext } from "@/lib/studio-api";

// Studio build 2026-12-11 (D11): the project board for the phone app.
// GET /api/v1/studio/projects?stage=&archived=1
// Returns the studio's own stages (in board order) and the projects in each.
// Move a project with PATCH /api/studio/projects/{id} { stage, order }.
export async function GET(req: NextRequest) {
  const ctx = await studioApiContext();
  if (!ctx) return apiUnauthorized();
  const sp = req.nextUrl.searchParams;
  const stages = (await getStages(ctx.user.id)).sort((a, b) => a.order - b.order);
  const stage = sp.get("stage") || "";
  if (stage && !stages.some((s) => s.key === stage)) return NextResponse.json({ error: "Unknown stage." }, { status: 400 });
  const projects = await db.project.findMany({
    where: { userId: ctx.user.id, ...(stage ? { stage } : {}), ...(sp.get("archived") === "1" ? {} : { archivedAt: null }) },
    include: { contact: true, booking: { select: { id: true, title: true, startsAt: true } }, type: true },
    orderBy: [{ order: "asc" }, { updatedAt: "desc" }],
  });
  return NextResponse.json({
    stages: stages.map((s) => ({ key: s.key, label: s.label, color: s.color, count: projects.filter((p) => p.stage === s.key).length })),
    projects: projects.map((p) => ({
      id: p.id,
      name: p.name,
      stage: p.stage,
      order: p.order,
      type: p.type ? { id: p.type.id, name: p.type.name } : null,
      contact: p.contact ? { id: p.contact.id, name: p.contact.name, email: p.contact.email } : null,
      booking: p.booking ? { id: p.booking.id, title: p.booking.title, startsAt: p.booking.startsAt.toISOString() } : null,
      archived: !!p.archivedAt,
      updatedAt: p.updatedAt.toISOString(),
    })),
  });
}

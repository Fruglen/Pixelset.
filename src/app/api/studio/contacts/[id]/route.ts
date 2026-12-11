import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";

async function own(id: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  return db.contact.findFirst({ where: { id, userId: user.id } });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const contact = await own(params.id);
  if (!contact) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json();
  const data: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim();
  for (const k of ["phone", "address", "company", "tags"] as const) {
    if (typeof body[k] === "string") data[k] = body[k];
  }
  if (typeof body.email === "string") data.email = body.email.trim().toLowerCase();
  if (body.state === "LEAD" || body.state === "CLIENT") data.state = body.state;
  await db.contact.update({ where: { id: contact.id }, data });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const contact = await own(params.id);
  if (!contact) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const denied = await permissionError("delete");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  await db.contact.delete({ where: { id: contact.id } });
  return NextResponse.json({ ok: true });
}

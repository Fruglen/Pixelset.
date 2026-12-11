import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { slugify } from "@/lib/utils";

// Gallery build 2026-12-11 (G113): settings of the photographer's standalone
// sign-up page (/join/<address>).
export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const data: Record<string, unknown> = {};
  if (typeof body.enabled === "boolean") data.signupEnabled = body.enabled;
  if (typeof body.title === "string") data.signupTitle = body.title.trim().slice(0, 120);
  if (typeof body.message === "string") data.signupMessage = body.message.trim().slice(0, 1000);
  if (typeof body.slug === "string" && body.slug.trim()) {
    const slug = slugify(body.slug).slice(0, 50);
    if (slug.length < 3) return NextResponse.json({ error: "The page address needs at least 3 letters or numbers" }, { status: 400 });
    const clash = await db.user.findFirst({ where: { signupSlug: slug, id: { not: user.id } }, select: { id: true } });
    if (clash) return NextResponse.json({ error: "That page address is taken. Try another one." }, { status: 409 });
    data.signupSlug = slug;
  }
  const current = await db.user.findUnique({ where: { id: user.id }, select: { signupSlug: true, businessName: true, name: true } });
  // Turning the page on for the first time gives it an address.
  if (data.signupEnabled === true && !current?.signupSlug && !data.signupSlug) {
    const base = slugify(current?.businessName || current?.name || "studio").slice(0, 40) || "studio";
    let slug = base;
    let i = 1;
    while (await db.user.findFirst({ where: { signupSlug: slug }, select: { id: true } })) slug = `${base}-${++i}`;
    data.signupSlug = slug;
  }
  const u = await db.user.update({ where: { id: user.id }, data, select: { signupEnabled: true, signupSlug: true, signupTitle: true, signupMessage: true } });
  return NextResponse.json({ ok: true, enabled: u.signupEnabled, slug: u.signupSlug ?? "", title: u.signupTitle, message: u.signupMessage });
}

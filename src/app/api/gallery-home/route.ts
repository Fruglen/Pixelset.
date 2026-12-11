import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { sealForOwner, openForOwner } from "@/lib/secret-vault";
import { friendlyPassword } from "@/lib/home-access";

const SORTS = ["newest", "oldest", "name", "event"];
const DETAILS = ["about", "email", "phone", "address", "tags", "folders"];

// Gallery build 2026-12-11 (G98, G99): homepage password, sort order, which
// profile details show, and which shared folders appear.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const u = await db.user.findUnique({ where: { id: user.id }, select: { galleryHomePassword: true } });
  return NextResponse.json({ password: openForOwner(u?.galleryHomePassword || "") });
}

export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const data: Record<string, unknown> = {};
  let password: string | undefined;
  if (body.clearPassword === true) {
    data.galleryHomePassword = "";
    password = "";
  } else if (body.generatePassword === true) {
    password = friendlyPassword(randomBytes(8));
    data.galleryHomePassword = sealForOwner(password);
  } else if (typeof body.password === "string" && body.password.trim()) {
    const typed: string = body.password.trim().slice(0, 80);
    if (typed.length < 4) return NextResponse.json({ error: "Use at least 4 characters for the password" }, { status: 400 });
    password = typed;
    data.galleryHomePassword = sealForOwner(typed);
  }
  if (typeof body.sort === "string") {
    if (!SORTS.includes(body.sort)) return NextResponse.json({ error: "Unknown sort order" }, { status: 400 });
    data.galleryHomeSort = body.sort;
  }
  if (typeof body.show === "string") data.galleryHomeShow = body.show.split(",").filter((x: string) => DETAILS.includes(x)).join(",");
  if (Object.keys(data).length) await db.user.update({ where: { id: user.id }, data });
  if (body.folders && typeof body.folders === "object") {
    for (const [id, on] of Object.entries(body.folders as Record<string, unknown>)) {
      if (typeof on === "boolean") await db.folder.updateMany({ where: { id, userId: user.id }, data: { showOnHomepage: on } });
    }
  }
  return NextResponse.json({ ok: true, ...(password !== undefined ? { password } : {}) });
}

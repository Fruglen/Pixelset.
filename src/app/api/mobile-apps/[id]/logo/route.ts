import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import sharp from "sharp";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { saveStoredBuffer } from "@/lib/storage";

export const runtime = "nodejs";

// A11: a logo just for this app (the studio brand logo can be picked instead,
// see PATCH logoUrl). Same rules and storage as the account brand logo upload:
// PNG, JPEG, GIF, WEBP or a script-free SVG up to 5 MB, stored under uploads/brand/.
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const app = await db.mobileApp.findFirst({ where: { id: params.id, userId: user.id }, select: { id: true } });
  if (!app) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") return NextResponse.json({ error: "Choose a logo file" }, { status: 400 });
  if (file.size > 5 * 1024 * 1024) return NextResponse.json({ error: "Logo must be under 5 MB" }, { status: 400 });
  const buf = Buffer.from(await file.arrayBuffer());
  const isSvg = /svg/.test(file.type) || /\.svg$/i.test(file.name);
  let ext = "png";
  let type = file.type || "image/png";
  if (isSvg) {
    const text = buf.toString("utf8");
    if (!/<svg[\s>]/i.test(text) || /<script|on\w+=|javascript:|<foreignObject/i.test(text)) {
      return NextResponse.json({ error: "That SVG is not allowed" }, { status: 400 });
    }
    ext = "svg";
    type = "image/svg+xml";
  } else {
    try {
      const meta = await sharp(buf).metadata();
      if (!meta.format || !["png", "jpeg", "webp", "gif"].includes(meta.format)) throw new Error("format");
      ext = meta.format === "jpeg" ? "jpg" : meta.format;
      type = `image/${meta.format}`;
    } catch {
      return NextResponse.json({ error: "Logo must be a PNG, JPEG, GIF, WEBP or SVG image" }, { status: 400 });
    }
  }
  const url = await saveStoredBuffer(`uploads/brand/${user.id}-app-${randomBytes(4).toString("hex")}.${ext}`, buf, type);
  await db.mobileApp.update({ where: { id: app.id }, data: { logoUrl: url } });
  return NextResponse.json({ ok: true, url });
}

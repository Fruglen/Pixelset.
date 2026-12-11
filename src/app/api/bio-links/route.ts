import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { BIO_BUTTON_STYLES, BIO_THEMES, bioSlugError, cleanBioSlug, parseBioLinks, parseSocials } from "@/lib/bio-links";
import { safeAssetUrl } from "@/lib/site-options";

// Website batch 2 (W39): the photographer's standalone link page.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const page = await db.bioLinkPage.findUnique({ where: { userId: user.id } });
  return NextResponse.json({ page });
}

// PUT { slug, title, bio, avatarUrl, theme, buttonStyle, links: [{label,url}], socials: {...}, published }
export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const slug = cleanBioSlug(body.slug);
  const slugErr = bioSlugError(slug);
  if (slugErr) return NextResponse.json({ error: slugErr }, { status: 400 });
  const taken = await db.bioLinkPage.findUnique({ where: { slug } });
  if (taken && taken.userId !== user.id) return NextResponse.json({ error: "That address is taken, try another" }, { status: 409 });

  const data = {
    slug,
    title: String(body.title ?? "").trim().slice(0, 80),
    bio: String(body.bio ?? "").trim().slice(0, 300),
    avatarUrl: safeAssetUrl(String(body.avatarUrl ?? "")),
    theme: BIO_THEMES.some((t) => t.id === body.theme) ? String(body.theme) : "light",
    buttonStyle: BIO_BUTTON_STYLES.some((t) => t.id === body.buttonStyle) ? String(body.buttonStyle) : "pill",
    links: JSON.stringify(parseBioLinks(body.links)),
    socials: JSON.stringify(parseSocials(body.socials)),
    published: body.published !== false,
  };
  const page = await db.bioLinkPage.upsert({ where: { userId: user.id }, update: data, create: { ...data, userId: user.id } });
  return NextResponse.json({ page });
}

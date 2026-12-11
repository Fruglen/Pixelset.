import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { slugify } from "@/lib/utils";
import { parseBlocks } from "@/lib/blocks";
import { WEBSITE_LIMITS, capMessage, planFor, tierLabel } from "@/lib/plans";
import { canBeParent, parsePageOptions } from "@/lib/site-options";
import { photoCapExceeded, sitePhotoCount } from "@/lib/site-photo-cap";
import { removedBlocks, trashBlocks, trashPage } from "@/lib/site-trash";

async function ownPage(id: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  const website = await db.website.findUnique({ where: { userId: user.id } });
  if (!website) return null;
  const page = await db.sitePage.findFirst({ where: { id, websiteId: website.id, deletedAt: null } });
  return page ? { page, website } : null;
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const own = await ownPage(params.id);
  if (!own) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { page, website } = own;

  const body = await req.json();
  const data: Record<string, unknown> = {};

  if (typeof body.title === "string" && body.title.trim()) data.title = body.title.trim();
  if (typeof body.visible === "boolean") data.visible = body.visible;
  if (typeof body.password === "string") data.password = body.password.trim().slice(0, 100);
  if (typeof body.seoTitle === "string") data.seoTitle = body.seoTitle.trim();
  if (typeof body.seoDescription === "string") data.seoDescription = body.seoDescription.trim();

  // Website batch 2 (W17/W18): nest under a parent page (dropdown / category).
  if (typeof body.parentId === "string") {
    if (!body.parentId) data.parentId = "";
    else {
      const parent = await db.sitePage.findFirst({ where: { id: body.parentId, websiteId: website.id, deletedAt: null } });
      if (!parent || parent.id === page.id || !canBeParent(parent)) {
        return NextResponse.json({ error: "That page can't hold sub-pages (choose a top level page other than Home or the blog)" }, { status: 400 });
      }
      if (page.type === "HOME" || page.type === "BLOG") {
        return NextResponse.json({ error: "The home page and the blog stay at the top level" }, { status: 400 });
      }
      const kids = await db.sitePage.count({ where: { websiteId: website.id, parentId: page.id, deletedAt: null } });
      if (kids > 0) return NextResponse.json({ error: "This page has its own sub-pages, so it stays at the top level" }, { status: 400 });
      data.parentId = parent.id;
    }
  }

  // Website batch 2 (W21/W50/W52): per page options.
  if (body.options && typeof body.options === "object") {
    const cur = parsePageOptions(page.options);
    const next = parsePageOptions({ ...cur, ...(body.options as Record<string, unknown>) });
    data.options = JSON.stringify(next);
  }

  if (typeof body.slug === "string" && page.type !== "HOME" && page.type !== "BLOG") {
    const slug = slugify(body.slug);
    if (!slug) return NextResponse.json({ error: "Invalid slug" }, { status: 400 });
    if (slug !== page.slug) {
      const taken = await db.sitePage.findUnique({ where: { websiteId_slug: { websiteId: website.id, slug } } });
      if (taken) return NextResponse.json({ error: "A page with that slug already exists" }, { status: 400 });
      data.slug = slug;
    }
  }

  if (typeof body.blocks === "string" || Array.isArray(body.blocks)) {
    // validate it parses into a block array before storing
    const blocks = parseBlocks(typeof body.blocks === "string" ? body.blocks : JSON.stringify(body.blocks));
    // Night build (Pricing lane): custom embed code is a Website Pro unlock.
    if (blocks.some((b) => b.type === "embed")) {
      const plan = await planFor(website.userId);
      if (!WEBSITE_LIMITS[plan.website].customCode) {
        return NextResponse.json(
          { error: `Custom embed code needs the Website Pro plan (your plan is ${tierLabel("website", plan.website)}). Upgrade in Settings > Plan.` },
          { status: 403 },
        );
      }
    }
    // Website batch 2 (W01): Free website plan photo cap.
    const plan = await planFor(website.userId);
    const limit = WEBSITE_LIMITS[plan.website].photos;
    if (Number.isFinite(limit)) {
      const pages = await db.sitePage.findMany({ where: { websiteId: website.id, deletedAt: null }, select: { id: true, blocks: true } });
      const before = sitePhotoCount(pages);
      const after = sitePhotoCount(pages, { pageId: page.id, blocks });
      if (photoCapExceeded(before, after, limit)) {
        return NextResponse.json(
          { error: `${capMessage("website photos", limit, tierLabel("website", plan.website))} This save would place ${after} photos on your site.` },
          { status: 403 }
        );
      }
    }
    data.blocks = JSON.stringify(blocks);
    // Website batch 2 (W65): blocks removed by this save go to the trash.
    const gone = removedBlocks(parseBlocks(page.blocks), blocks);
    if (gone.length) await trashBlocks(website.id, page, gone);
  }

  await db.sitePage.update({ where: { id: page.id }, data });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const own = await ownPage(params.id);
  if (!own) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (own.page.type === "HOME") return NextResponse.json({ error: "The home page can't be deleted" }, { status: 400 });
  // Website batch 2 (W65): deleted pages go to the trash, restorable for 30 days.
  await trashPage(own.website.id, own.page.id);
  return NextResponse.json({ ok: true, trashed: true });
}

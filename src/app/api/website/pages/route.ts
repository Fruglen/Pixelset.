import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { slugify } from "@/lib/utils";
import { makeBlock } from "@/lib/blocks";
import { landingById } from "@/lib/templates";
import { WEBSITE_LIMITS, capMessage, planFor, tierLabel } from "@/lib/plans";
import { canBeParent } from "@/lib/site-options";

async function ownWebsite() {
  const user = await getCurrentUser();
  if (!user) return null;
  return db.website.findUnique({ where: { userId: user.id } });
}

// Create a custom page.
export async function POST(req: NextRequest) {
  const website = await ownWebsite();
  if (!website) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // Night build (Pricing lane): Website Free plan cap, 15 pages.
  {
    const plan = await planFor(website.userId);
    const limit = WEBSITE_LIMITS[plan.website].pages;
    if (Number.isFinite(limit)) {
      const count = await db.sitePage.count({ where: { websiteId: website.id, deletedAt: null } });
      if (count >= limit) {
        return NextResponse.json({ error: capMessage("website pages", limit, tierLabel("website", plan.website)) }, { status: 403 });
      }
    }
  }

  const body = await req.json();
  const landing = typeof body.landing === "string" ? landingById(body.landing) : undefined;
  if (typeof body.landing === "string" && !landing) return NextResponse.json({ error: "Unknown landing page" }, { status: 400 });
  const title = typeof body.title === "string" && body.title.trim() ? body.title.trim() : landing?.title ?? "";
  if (!title) return NextResponse.json({ error: "Title is required" }, { status: 400 });

  let slug = slugify(typeof body.slug === "string" && body.slug.trim() ? body.slug : landing?.slug ?? title);
  if (!slug || slug === "blog") slug = `${slug || "page"}-2`;
  let candidate = slug;
  let i = 1;
  while (await db.sitePage.findUnique({ where: { websiteId_slug: { websiteId: website.id, slug: candidate } } })) {
    candidate = `${slug}-${++i}`;
  }

  // Website batch 2 (W18): a new page can start as a sub-page / category.
  let parentId = "";
  if (typeof body.parentId === "string" && body.parentId) {
    const parent = await db.sitePage.findFirst({ where: { id: body.parentId, websiteId: website.id, deletedAt: null } });
    if (!parent || !canBeParent(parent)) return NextResponse.json({ error: "That page can't hold sub-pages" }, { status: 400 });
    parentId = parent.id;
  }

  const max = await db.sitePage.aggregate({ where: { websiteId: website.id, deletedAt: null }, _max: { order: true } });
  const page = await db.sitePage.create({
    data: {
      websiteId: website.id,
      type: "CUSTOM",
      title,
      slug: candidate,
      parentId,
      // Website batch 2 (W14/W21): landing pages start without header and footer.
      options: JSON.stringify(landing?.hideChrome ? { hideHeader: true, hideFooter: true } : {}),
      order: (max._max.order ?? 0) + 1,
      blocks: JSON.stringify(
        landing
          ? landing.blocks()
          : [makeBlock("heading", { heading: title, align: "center" }), makeBlock("text", { body: "Write something here." })]
      ),
    },
  });
  return NextResponse.json({ id: page.id });
}

// Reorder pages: { order: [pageId, ...] }
export async function PATCH(req: NextRequest) {
  const website = await ownWebsite();
  if (!website) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  if (!Array.isArray(body.order)) return NextResponse.json({ error: "order required" }, { status: 400 });
  const ids = body.order.filter((x: unknown) => typeof x === "string") as string[];
  for (let i = 0; i < ids.length; i++) {
    await db.sitePage.updateMany({ where: { id: ids[i], websiteId: website.id }, data: { order: i } });
  }
  return NextResponse.json({ ok: true });
}

import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parseBlocks } from "@/lib/blocks";
import { geminiConfigured, geminiJson, GeminiNotConnectedError } from "@/lib/gemini";
import { clip, pageText, suggestForPage, suggestForPost } from "@/lib/seo-suggest";

export const runtime = "nodejs";

// Website batch 2 (W46): suggest a search title and meta description for a
// page or blog post. Gemini writes it when connected; otherwise a suggestion
// is taken from the page's own words. Nothing is saved: the editor fills the
// fields for the photographer to review.
// POST { kind: "page" | "post", id }
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const website = await db.website.findUnique({ where: { userId: user.id } });
  if (!website) return NextResponse.json({ error: "No website yet" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const id = String(body.id ?? "");
  const siteName = website.logoText || website.slug;

  let basic: { title: string; description: string };
  let source: string;
  if (body.kind === "post") {
    const post = await db.blogPost.findFirst({ where: { id, websiteId: website.id } });
    if (!post) return NextResponse.json({ error: "Post not found" }, { status: 404 });
    basic = suggestForPost(post, siteName);
    source = `Blog post titled "${post.title}".\n${post.excerpt}\n${post.body}`.slice(0, 6000);
  } else {
    const page = await db.sitePage.findFirst({ where: { id, websiteId: website.id, deletedAt: null } });
    if (!page) return NextResponse.json({ error: "Page not found" }, { status: 404 });
    basic = suggestForPage(page, siteName);
    source = `Page titled "${page.title}".\n${pageText(parseBlocks(page.blocks)).join("\n")}`.slice(0, 6000);
  }

  if (!geminiConfigured()) {
    return NextResponse.json({
      ...basic,
      aiConnected: false,
      basic: true,
      note: "AI is not connected yet, so this suggestion uses your page's own words. Review it, then save.",
    });
  }
  try {
    const out = await geminiJson<{ title?: string; description?: string }>(
      `You write search engine listings for a photographer's website called "${siteName}". From the content below, return JSON {"title": string, "description": string}. The title is at most 60 characters and includes the site name when it fits. The description is 130 to 155 characters, plain and specific, with no invented facts, prices or places, and no quotation marks.\n\nContent:\n${source}`,
      { maxTokens: 300, temperature: 0.4 }
    );
    return NextResponse.json({
      title: clip(String(out.title ?? basic.title), 60),
      description: clip(String(out.description ?? basic.description), 160),
      aiConnected: true,
    });
  } catch (e) {
    if (e instanceof GeminiNotConnectedError) return NextResponse.json({ ...basic, aiConnected: false, basic: true });
    return NextResponse.json({ ...basic, aiConnected: true, basic: true, note: "AI did not answer, so this suggestion uses your page's own words." });
  }
}

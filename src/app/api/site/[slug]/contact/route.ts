import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { parseBlocks, type Block } from "@/lib/blocks";
import { parseSnapshot } from "@/lib/site-publish";
import { parseFormFields, validateAnswers, type FieldAnswer } from "@/lib/contact-fields";
import { addSubscriber } from "@/lib/subscribers";

// Public endpoint: contact / booking / newsletter submissions from a site.
// Website batch 2 (W36/W37): contact forms carry the block's extra questions
// (checked against the block itself, live version first) and an optional
// mailing list opt in that adds the visitor to Marketing subscribers.

async function findBlock(website: { id: string; publishedSnapshot: string }, blockId: string): Promise<Block | null> {
  if (!blockId) return null;
  const live = parseSnapshot(website.publishedSnapshot);
  for (const p of live?.pages ?? []) {
    const b = parseBlocks(p.blocks).find((x) => x.id === blockId);
    if (b) return b;
  }
  const pages = await db.sitePage.findMany({ where: { websiteId: website.id, deletedAt: null }, select: { blocks: true } });
  for (const p of pages) {
    const b = parseBlocks(p.blocks).find((x) => x.id === blockId);
    if (b) return b;
  }
  return null;
}

export async function POST(req: NextRequest, props0: { params: Promise<{ slug: string }> }) {
  const params = await props0.params;
  const website = await db.website.findUnique({ where: { slug: params.slug } });
  if (!website) return NextResponse.json({ error: "Site not found" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const kind = ["CONTACT", "BOOKING", "NEWSLETTER"].includes(body.kind) ? body.kind : "CONTACT";
  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (!email || !email.includes("@")) {
    return NextResponse.json({ error: "A valid email is required" }, { status: 400 });
  }
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
  if (kind !== "NEWSLETTER" && !name) {
    return NextResponse.json({ error: "Name is required" }, { status: 400 });
  }

  let answers: FieldAnswer[] = [];
  let offeredOptIn = kind === "NEWSLETTER";
  if (kind === "CONTACT" && typeof body.blockId === "string" && body.blockId) {
    const block = await findBlock(website, body.blockId);
    if (block && block.type === "contactForm") {
      const checked = validateAnswers(parseFormFields(block.props.fields), body.answers);
      if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
      answers = checked.answers;
      offeredOptIn = block.props.optIn === true;
    }
  }
  const optIn = offeredOptIn && body.optIn === true;

  await db.siteMessage.create({
    data: {
      websiteId: website.id,
      kind,
      name,
      email: email.slice(0, 200),
      phone: typeof body.phone === "string" ? body.phone.trim().slice(0, 60) : "",
      subject: typeof body.subject === "string" ? body.subject.trim().slice(0, 200) : "",
      body: typeof body.body === "string" ? body.body.trim().slice(0, 5000) : "",
      meta: typeof body.meta === "string" ? body.meta.trim().slice(0, 500) : "",
      fields: answers.length ? JSON.stringify(answers) : "",
      optIn,
    },
  });
  if (optIn) {
    await addSubscriber({ userId: website.userId, email, name, source: "WEBSITE" }).catch(() => undefined);
  }
  return NextResponse.json({ ok: true });
}

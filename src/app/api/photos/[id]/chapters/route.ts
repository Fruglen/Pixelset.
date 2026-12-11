import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";

// GLE-172: film chapters. The photographer defines them (manually or via CSV
// import in the editor); the client gallery player renders them as a chapter
// list and seek-bar markers. GET lists, PUT replaces the full set for a film.

async function ownedVideo(id: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  return db.photo.findFirst({ where: { id, collection: { userId: user.id } } });
}

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const photo = await ownedVideo(params.id);
  if (!photo) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const chapters = await db.chapter.findMany({
    where: { photoId: photo.id },
    orderBy: [{ startSeconds: "asc" }, { order: "asc" }],
  });
  return NextResponse.json({
    chapters: chapters.map((c) => ({ id: c.id, title: c.title, startSeconds: c.startSeconds })),
  });
}

export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const photo = await ownedVideo(params.id);
  if (!photo) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (photo.mediaType !== "VIDEO") {
    return NextResponse.json({ error: "Chapters apply to films only" }, { status: 400 });
  }
  const body = await req.json().catch(() => ({}));
  const raw = Array.isArray(body.chapters) ? body.chapters : null;
  if (!raw) return NextResponse.json({ error: "chapters array required" }, { status: 400 });
  if (raw.length > 100) return NextResponse.json({ error: "At most 100 chapters per film" }, { status: 400 });

  const cleaned: { title: string; startSeconds: number }[] = [];
  for (const entry of raw) {
    const title = typeof entry?.title === "string" ? entry.title.trim().slice(0, 120) : "";
    const start = Number(entry?.startSeconds);
    if (!title) return NextResponse.json({ error: "Every chapter needs a title" }, { status: 400 });
    if (!Number.isFinite(start) || start < 0) {
      return NextResponse.json({ error: `"${title}" needs a start time of 0:00 or later` }, { status: 400 });
    }
    if (photo.durationSec && start > photo.durationSec + 1) {
      return NextResponse.json({ error: `"${title}" starts after the film ends` }, { status: 400 });
    }
    cleaned.push({ title, startSeconds: Math.round(start * 10) / 10 });
  }
  cleaned.sort((a, b) => a.startSeconds - b.startSeconds);
  for (let i = 1; i < cleaned.length; i++) {
    if (cleaned[i].startSeconds === cleaned[i - 1].startSeconds) {
      return NextResponse.json(
        { error: `Two chapters start at the same time (${cleaned[i].title})` },
        { status: 400 }
      );
    }
  }

  const chapters = await db.$transaction(async (tx) => {
    await tx.chapter.deleteMany({ where: { photoId: photo.id } });
    if (cleaned.length > 0) {
      await tx.chapter.createMany({
        data: cleaned.map((c, i) => ({ photoId: photo.id, title: c.title, startSeconds: c.startSeconds, order: i })),
      });
    }
    return tx.chapter.findMany({ where: { photoId: photo.id }, orderBy: { order: "asc" } });
  });

  return NextResponse.json({
    ok: true,
    chapters: chapters.map((c) => ({ id: c.id, title: c.title, startSeconds: c.startSeconds })),
  });
}

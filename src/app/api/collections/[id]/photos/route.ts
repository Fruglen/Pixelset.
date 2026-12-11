import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { fileToTemp, ingestFile, precheckUpload, safeName } from "@/lib/uploads";
import { filterPublicUrls } from "@/lib/safe-fetch";
import { parseVideoEmbed } from "@/lib/media";

export const runtime = "nodejs";


export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const collection = await db.collection.findFirst({
    where: { id: params.id, userId: user.id },
  });
  if (!collection) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const contentType = req.headers.get("content-type") || "";

  // --- Add by URL (JSON) ---
  if (contentType.includes("application/json")) {
    const body = await req.json();
    const setId = typeof body.setId === "string" ? body.setId : "";
    const submitted: string[] = Array.isArray(body.urls)
      ? body.urls.filter((u: unknown): u is string => typeof u === "string")
      : [];
    const set = await db.photoSet.findFirst({ where: { id: setId, collectionId: collection.id } });
    if (!set) return NextResponse.json({ error: "Set not found" }, { status: 404 });
    // G15: YouTube and Vimeo links become embedded video items that play inside the gallery.
    const embeds = submitted.map((u) => ({ u, e: parseVideoEmbed(u) })).filter((x) => x.e);
    let embedded = 0;
    if (embeds.length > 0) {
      const max = await db.photo.aggregate({ where: { setId: set.id }, _max: { order: true } });
      let o = (max._max.order ?? -1) + 1;
      for (const { e } of embeds) {
        const title = typeof body.title === "string" && body.title.trim() ? safeName(body.title.trim()) : `${e!.provider === "youtube" ? "YouTube" : "Vimeo"} video`;
        await db.photo.create({
          data: {
            collectionId: collection.id,
            setId: set.id,
            filename: title,
            url: "",
            isExternal: true,
            mediaType: "EMBED",
            embedUrl: e!.embedUrl,
            posterUrl: e!.thumbUrl,
            width: 1280,
            height: 720,
            order: o++,
          },
        });
        embedded++;
      }
    }
    const rest = submitted.filter((u) => !parseVideoEmbed(u));
    if (rest.length === 0 && embedded > 0) return NextResponse.json({ added: embedded, embedded, rejected: 0 });
    // GLE-124: https on a public host only.
    const urls = await filterPublicUrls(rest);
    if (urls.length === 0) return NextResponse.json({ error: "No valid URLs. Links must be public https addresses, or YouTube or Vimeo video links." }, { status: 400 });

    const maxOrder = await db.photo.aggregate({
      where: { setId: set.id },
      _max: { order: true },
    });
    let order = (maxOrder._max.order ?? -1) + 1;
    const created = [];
    for (const url of urls) {
      const filename = decodeURIComponent(url.split("/").pop()?.split("?")[0] || "photo.jpg");
      created.push(
        await db.photo.create({
          data: {
            collectionId: collection.id,
            setId: set.id,
            filename: safeName(filename),
            url,
            isExternal: true,
            order: order++,
          },
        })
      );
    }
    return NextResponse.json({ added: created.length + embedded, embedded, rejected: rest.length - urls.length });
  }

  // --- File upload (multipart), through the shared Phase 5B pipeline ---
  const form = await req.formData();
  const setId = String(form.get("setId") || "");
  const set = await db.photoSet.findFirst({ where: { id: setId, collectionId: collection.id } });
  if (!set) return NextResponse.json({ error: "Set not found" }, { status: 404 });

  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  if (files.length === 0) return NextResponse.json({ error: "No files" }, { status: 400 });

  let added = 0;
  const errors: string[] = [];
  for (const file of files) {
    const pre = await precheckUpload(user.id, file.name || "", file.type || "", file.size);
    if (pre) {
      errors.push(pre);
      continue;
    }
    const tmp = await fileToTemp(file);
    const out = await ingestFile({
      userId: user.id,
      collectionId: collection.id,
      setId: set.id,
      tmpPath: tmp,
      originalName: file.name || "photo.jpg",
      mime: file.type || "",
    });
    if (out.ok) added++;
    else if (out.error) errors.push(out.error);
  }

  return NextResponse.json({ added, skipped: errors.length, errors });
}

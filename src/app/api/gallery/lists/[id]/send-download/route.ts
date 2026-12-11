import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { runDownloadJob } from "@/lib/zip";

// Send as Download from a favorite list: the photographer turns a client's
// favorite list into a download delivery. Reuses the Download All machinery:
// a DownloadJob is created for exactly the list's photos, the ZIP is built in
// the background, and the client is emailed the expiring /d/[token] link
// (runDownloadJob sends it; delivery state lands in Activities).
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const list = await db.favoriteList.findUnique({
    where: { id: params.id },
    include: { collection: true, favorites: true },
  });
  if (!list || list.collection.userId !== user.id) {
    return NextResponse.json({ error: "List not found" }, { status: 404 });
  }
  if (list.favorites.length === 0) {
    return NextResponse.json({ error: "This list is empty, there is nothing to send" }, { status: 400 });
  }
  const body = await req.json().catch(() => ({}));
  // G66: send to the list's client, or to anyone else (an album designer, a print lab, a vendor).
  const custom = typeof body.email === "string" ? body.email.toLowerCase().trim() : "";
  if (custom && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(custom)) return NextResponse.json({ error: "Enter a valid email address" }, { status: 400 });
  const recipient = custom || list.clientEmail;
  if (!recipient || !recipient.includes("@")) {
    return NextResponse.json({ error: "This list has no client email. Type the email address to send the download to." }, { status: 400 });
  }
  const offered = list.collection.downloadSizes.split(",").filter(Boolean);
  const size = typeof body.size === "string" && offered.includes(body.size) ? body.size : offered[0] ?? "original";

  const job = await db.downloadJob.create({
    data: {
      collectionId: list.collectionId,
      token: randomBytes(16).toString("hex"),
      email: recipient,
      size,
      photoIds: list.favorites.map((f) => f.photoId).join(","),
      expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
    },
  });
  await logActivity(
    list.collectionId,
    "DOWNLOAD_ALL",
    `Favorite list "${list.name}" sent as a download to ${recipient} (${list.favorites.length} photos)`,
    recipient
  );
  // Build after responding; the server keeps running the job, and the client
  // email goes out from runDownloadJob when the ZIP is ready.
  setTimeout(() => {
    runDownloadJob(job.id).catch(() => {});
  }, 10);
  return NextResponse.json({ ok: true, link: `/d/${job.token}`, email: recipient, count: list.favorites.length });
}

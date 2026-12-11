import { NextRequest, NextResponse } from "next/server";
import { createReadStream } from "fs";
import { stat } from "fs/promises";
import { Readable } from "stream";
import path from "path";
import { db } from "@/lib/db";
import { jobDir } from "@/lib/zip";

export const runtime = "nodejs";

// Phase 5B: serves one ZIP part of an emailed Download All job.
// GLE-177: served as a stream with HTTP Range support, so a dropped mobile
// connection resumes where it stopped instead of starting the ZIP over.
export async function GET(req: NextRequest, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const job = await db.downloadJob.findUnique({ where: { token: params.token } });
  if (!job) return NextResponse.json({ error: "Unknown download link" }, { status: 404 });
  if (job.expiresAt < new Date()) return NextResponse.json({ error: "This download link has expired. Ask your photographer for a new one." }, { status: 410 });
  if (job.status !== "READY") return NextResponse.json({ error: job.status === "FAILED" ? "This download could not be prepared" : "Still preparing, try again in a moment" }, { status: 409 });
  const parts = JSON.parse(job.parts) as { name: string }[];
  const n = Math.max(1, Math.min(parts.length, Number(req.nextUrl.searchParams.get("part")) || 1));
  const filePath = path.join(jobDir(job.token), `part-${n}.zip`);

  let size: number;
  try {
    size = (await stat(filePath)).size;
  } catch {
    return NextResponse.json({ error: "File missing, ask your photographer for a new link" }, { status: 410 });
  }

  const baseHeaders: Record<string, string> = {
    "Content-Type": "application/zip",
    "Content-Disposition": `attachment; filename="${parts[n - 1].name}"`,
    "Accept-Ranges": "bytes",
  };

  const range = req.headers.get("range");
  const m = range?.match(/^bytes=(\d*)-(\d*)$/);
  if (m && (m[1] || m[2])) {
    // bytes=start-end, bytes=start-, or bytes=-suffixLength
    const start = m[1] ? parseInt(m[1], 10) : Math.max(0, size - parseInt(m[2], 10));
    const end = m[1] && m[2] ? Math.min(parseInt(m[2], 10), size - 1) : size - 1;
    if (!Number.isFinite(start) || start >= size || start > end) {
      return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    const stream = Readable.toWeb(createReadStream(filePath, { start, end })) as ReadableStream;
    return new NextResponse(stream, {
      status: 206,
      headers: {
        ...baseHeaders,
        "Content-Range": `bytes ${start}-${end}/${size}`,
        "Content-Length": String(end - start + 1),
      },
    });
  }

  const stream = Readable.toWeb(createReadStream(filePath)) as ReadableStream;
  return new NextResponse(stream, {
    headers: { ...baseHeaders, "Content-Length": String(size) },
  });
}

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

// Gallery build 2026-12-11 (G108): the 1x1 image at the bottom of every
// campaign email. Loading it marks that copy as opened.
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

export async function GET(_req: NextRequest, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const token = params.token.replace(/\.gif$/, "");
  if (/^[\w-]{10,60}$/.test(token)) {
    const send = await db.campaignSend.findUnique({ where: { token }, select: { id: true, openedAt: true } }).catch(() => null);
    if (send) {
      await db.campaignSend
        .update({ where: { id: send.id }, data: { opens: { increment: 1 }, openedAt: send.openedAt ?? new Date() } })
        .catch(() => undefined);
    }
  }
  return new NextResponse(GIF, { headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, max-age=0", "Content-Length": String(GIF.length) } });
}

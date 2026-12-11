import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { APP_TOKEN_RE, hashSessionToken } from "@/lib/auth";

// Studio build 2026-12-11 (D06): the phone app signs out; the token stops at once.
export async function POST(req: NextRequest) {
  const m = (req.headers.get("authorization") || "").trim().match(APP_TOKEN_RE);
  if (!m) return NextResponse.json({ error: "Send the app token as: Authorization: Bearer pxa_..." }, { status: 401 });
  await db.session.deleteMany({ where: { token: hashSessionToken(m[1]) } });
  return NextResponse.json({ ok: true });
}

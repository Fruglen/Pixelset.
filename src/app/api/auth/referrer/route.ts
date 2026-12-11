import { NextRequest, NextResponse } from "next/server";
import { referrerFor } from "@/lib/referrals";

export const dynamic = "force-dynamic";

// Plans build (P20): the sign-up page shows who invited the visitor.
export async function GET(req: NextRequest) {
  const who = await referrerFor(req.nextUrl.searchParams.get("code") ?? "");
  return NextResponse.json({ valid: !!who, name: who?.name ?? "" });
}

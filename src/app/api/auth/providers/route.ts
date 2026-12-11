import { NextResponse } from "next/server";
import { appleReady } from "@/lib/apple-auth";

export const dynamic = "force-dynamic";

// Which extra ways to sign in are set up on this server.
export async function GET() {
  return NextResponse.json({ apple: appleReady() });
}

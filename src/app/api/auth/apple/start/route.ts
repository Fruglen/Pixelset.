import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { appleAuthorizeUrl, appleReady, makeAppleState } from "@/lib/apple-auth";
import { getCurrentSession } from "@/lib/auth";
import { SECURE_COOKIES } from "@/lib/cookie-flags";

export const dynamic = "force-dynamic";


// Plans build (P15): send the browser to Apple. ?link=1 while signed in adds
// Apple to the current login instead of signing in.
export async function GET(req: NextRequest) {
  const origin = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  if (!appleReady()) return NextResponse.redirect(`${origin}/login?apple=off`, 303);
  const q = req.nextUrl.searchParams;
  let link = "";
  if (q.get("link") === "1") {
    const session = await getCurrentSession();
    if (!session) return NextResponse.redirect(`${origin}/login`, 303);
    link = session.userId;
  }
  const { state, nonce } = makeAppleState({ ref: q.get("ref") ?? "", next: q.get("next") ?? "", link });
  // Apple posts back from its own site, so this cookie must be allowed on a
  // cross-site POST (SameSite=None needs Secure). It ties the answer to this browser.
  if (SECURE_COOKIES) (await cookies()).set("pxl_apple", nonce, { httpOnly: true, secure: true, sameSite: "none", path: "/api/auth/apple", maxAge: 600 });
  return NextResponse.redirect(appleAuthorizeUrl(origin, state, nonce), 303);
}

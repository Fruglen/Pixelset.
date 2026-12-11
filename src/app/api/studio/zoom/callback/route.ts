import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { getStudioProfile } from "@/lib/studio";
import { clearOAuthStateCookie, consumeOAuthState } from "@/lib/oauth-state";
import { exchangeZoomCode, rememberZoomTokens, zoomEmailFor } from "@/lib/zoom";

// M29: Zoom sends the photographer back here. Only a flow this same user
// started here (signed state cookie) may connect an account. The refresh
// token is stored server side; the browser only ever sees ?zoom=<result>.
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login", req.url));
  const back = (note: string) => {
    const res = NextResponse.redirect(new URL(`/studio/availability?zoom=${note}`, req.url));
    clearOAuthStateCookie(res, "zoom");
    return res;
  };
  if (await permissionError("settings")) return back("error");
  if (!consumeOAuthState(req, "zoom", user.id)) return back("error");
  if (req.nextUrl.searchParams.get("error")) return back("denied");
  const code = req.nextUrl.searchParams.get("code") ?? "";
  if (!code) return back("error");

  const out = await exchangeZoomCode(code);
  if ("error" in out || !out.refreshToken) return back("error");
  const email = await zoomEmailFor(out.accessToken);
  const profile = await getStudioProfile(user.id);
  await db.studioProfile.update({
    where: { id: profile.id },
    data: { zoomRefreshToken: out.refreshToken, zoomEmail: email },
  });
  rememberZoomTokens(profile.id, out);
  return back("connected");
}

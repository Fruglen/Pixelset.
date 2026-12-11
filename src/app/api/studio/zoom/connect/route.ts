import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { createOAuthState, setOAuthStateCookie } from "@/lib/oauth-state";
import { zoomConfigured, zoomConnectUrl } from "@/lib/zoom";

const NOT_CONFIGURED =
  "Zoom isn't set up on this server yet. The site owner needs to add ZOOM_CLIENT_ID and ZOOM_CLIENT_SECRET from a Zoom OAuth app, then Connect will work.";

function wantsJson(req: NextRequest) {
  return (req.headers.get("accept") ?? "").includes("application/json");
}

// M29: start the Zoom OAuth flow. The state is random, kept in a signed,
// short-lived httpOnly cookie tied to this signed-in user (same as Google).
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return wantsJson(req) ? NextResponse.json({ error: "Unauthorized" }, { status: 401 }) : NextResponse.redirect(new URL("/login", req.url));
  }
  const denied = await permissionError("settings");
  if (denied) {
    return wantsJson(req) ? NextResponse.json({ error: denied }, { status: 403 }) : NextResponse.redirect(new URL("/studio/availability?zoom=error", req.url));
  }
  const state = createOAuthState();
  const url = zoomConfigured() ? zoomConnectUrl(state) : null;
  if (!url) {
    return wantsJson(req)
      ? NextResponse.json({ error: NOT_CONFIGURED, configured: false }, { status: 503 })
      : NextResponse.redirect(new URL("/studio/availability?zoom=not-configured", req.url));
  }
  const res = NextResponse.redirect(url);
  setOAuthStateCookie(res, "zoom", state, user.id);
  return res;
}

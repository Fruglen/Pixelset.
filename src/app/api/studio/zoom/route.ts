import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { getStudioProfile } from "@/lib/studio";
import { forgetZoomTokens, revokeZoomToken, zoomConfigured, zoomRedirectUri } from "@/lib/zoom";

// M29: Zoom connection status for the Availability page. The refresh token
// never leaves the server; only whether it exists and the account email do.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const profile = await getStudioProfile(user.id);
  const configured = zoomConfigured();
  const connected = configured && !!profile.zoomRefreshToken;
  return NextResponse.json({
    configured,
    connected,
    email: connected ? profile.zoomEmail : "",
    // Zoom dropped the connection (removed in Zoom, or expired): offer Reconnect.
    reconnect: configured && !profile.zoomRefreshToken && !!profile.zoomEmail,
    callbackUrl: zoomRedirectUri(),
  });
}

// Disconnect: forget the token and email and ask Zoom to revoke Pixora's
// access. Meetings already created stay in the photographer's Zoom account
// and their links keep working; new bookings fall back to the next option.
export async function DELETE() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("settings");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const profile = await getStudioProfile(user.id);
  const token = profile.zoomRefreshToken;
  await db.studioProfile.update({ where: { id: profile.id }, data: { zoomRefreshToken: "", zoomEmail: "" } });
  forgetZoomTokens(profile.id);
  if (token) await revokeZoomToken(token);
  return NextResponse.json({ ok: true, configured: zoomConfigured(), connected: false, email: "" });
}

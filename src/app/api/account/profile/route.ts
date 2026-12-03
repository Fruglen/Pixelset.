import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { PROFILE_TEXT_FIELDS, readBusinessProfile } from "@/lib/account-prefs";

// GLE-217: Workspace Profile. Business name and website live on their own User
// columns (shared with the rest of the app); everything else is stored in
// User.businessProfile. Email/phone/address are mirrored to the Studio Manager
// profile when one exists so invoices and contracts stay in step.

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({
    businessName: user.businessName,
    website: user.marketingWebsite,
    profile: readBusinessProfile(user.businessProfile),
  });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("settings");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const body = await req.json().catch(() => ({}));

  const profile = readBusinessProfile(user.businessProfile);
  const incoming = body && typeof body.profile === "object" && body.profile ? body.profile : {};
  for (const k of PROFILE_TEXT_FIELDS) {
    if (typeof incoming[k] === "string") profile[k] = incoming[k].trim().slice(0, k === "about" ? 4000 : 500);
  }
  if (profile.businessEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.businessEmail)) {
    return NextResponse.json({ error: "Business Email looks invalid" }, { status: 400 });
  }

  const data: Prisma.UserUpdateInput = { businessProfile: profile as unknown as Prisma.InputJsonValue };
  if (typeof body.businessName === "string") data.businessName = body.businessName.trim().slice(0, 200);
  if (typeof body.website === "string") data.marketingWebsite = body.website.trim().slice(0, 300);
  await db.user.update({ where: { id: user.id }, data });

  const address = [profile.address1, profile.address2, [profile.city, profile.state, profile.zip].filter(Boolean).join(" "), profile.country]
    .filter(Boolean)
    .join(", ");
  await db.studioProfile.updateMany({
    where: { userId: user.id },
    data: { businessEmail: profile.businessEmail, businessPhone: profile.phone, businessAddress: address },
  });

  return NextResponse.json({ ok: true, profile });
}

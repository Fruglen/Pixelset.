import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { createSession, hashPassword } from "@/lib/auth";
import { createPhotographerAccount } from "@/lib/account-create";

export async function POST(req: NextRequest) {
  const { name, businessName, email, password, referral } = await req.json();
  if (typeof email !== "string" || typeof password !== "string" || typeof name !== "string") {
    return NextResponse.json({ error: "Missing fields" }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json({ error: "Password must be at least 8 characters" }, { status: 400 });
  }
  const normalized = email.toLowerCase().trim();
  const existing = await db.user.findUnique({ where: { email: normalized } });
  if (existing) {
    return NextResponse.json({ error: "An account with this email already exists" }, { status: 409 });
  }
  const { user, subdomain } = await createPhotographerAccount({
    name,
    businessName,
    email: normalized,
    passwordHash: hashPassword(password),
    // Plans build (P20): the friend whose link brought them here.
    referralCode: typeof referral === "string" ? referral : "",
  });

  await createSession(user.id);
  return NextResponse.json({ ok: true, subdomain });
}

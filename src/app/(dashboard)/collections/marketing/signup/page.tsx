import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/auth";
import { absoluteUrl } from "@/lib/mailer";
import SignupPageClient from "./signup-client";

export const dynamic = "force-dynamic";

// Gallery build 2026-12-11 (G113): set up and share the standalone sign-up page.
export default async function SignupSettingsPage() {
  const user = await requirePageUser();
  const u = await db.user.findUnique({ where: { id: user.id }, select: { signupEnabled: true, signupSlug: true, signupTitle: true, signupMessage: true } });
  const joined = await db.subscriber.count({ where: { userId: user.id, source: "SIGNUP_PAGE" } });
  return <SignupPageClient initial={{ enabled: !!u?.signupEnabled, slug: u?.signupSlug ?? "", title: u?.signupTitle ?? "", message: u?.signupMessage ?? "" }} base={absoluteUrl("/join/")} joined={joined} />;
}

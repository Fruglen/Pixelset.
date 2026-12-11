import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import JoinForm from "./join-form";

export const dynamic = "force-dynamic";

// Gallery build 2026-12-11 (G113): a photographer's own sign-up page, not tied
// to any gallery. Shared by link or QR code.
async function load(slug: string) {
  return db.user.findFirst({
    where: { signupSlug: slug, signupEnabled: true },
    select: { businessName: true, name: true, brandLogoUrl: true, signupTitle: true, signupMessage: true },
  });
}

export async function generateMetadata(props: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const params = await props.params;
  const u = await load(params.slug);
  const who = u?.businessName || u?.name || "Sign up";
  return { title: u?.signupTitle || `Join the ${who} email list`, robots: { index: false } };
}

export default async function JoinPage(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const u = await load(params.slug);
  if (!u) notFound();
  const who = u.businessName || u.name;
  return (
    <main className="min-h-screen bg-neutral-50 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-sm border border-neutral-200 p-6 sm:p-8 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {u.brandLogoUrl ? <img src={u.brandLogoUrl} alt={who} className="h-12 mx-auto mb-5 object-contain" /> : <p className="font-display text-xl mb-5">{who}</p>}
        <h1 className="font-display text-2xl text-neutral-900 mb-2">{u.signupTitle || "Stay in touch"}</h1>
        <p className="text-sm text-neutral-600 mb-6 whitespace-pre-line">
          {u.signupMessage || `Be the first to hear about new sessions, offers and news from ${who}.`}
        </p>
        <JoinForm slug={params.slug} who={who} />
      </div>
    </main>
  );
}

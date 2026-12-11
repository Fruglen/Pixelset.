import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { hasPolicies, parsePolicies, policySections } from "@/lib/gallery-policies";
import { galleryT } from "@/lib/gallery-i18n";
import { storeExtraT } from "@/lib/gallery-i18n-extra";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false } };

// Plans build 2026-12-11 (P18): the studio's terms, privacy note and refund
// policy for a gallery. Open without the gallery password, so a client can
// read them before signing in or paying. Shows nothing about the gallery
// itself beyond the studio's name.
export default async function GalleryPoliciesPage(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const collection = await db.collection.findUnique({
    where: { slug: params.slug },
    select: { language: true, user: { select: { businessName: true, name: true, galleryPolicies: true } } },
  });
  if (!collection) notFound();
  const policies = parsePolicies(collection.user.galleryPolicies);
  if (!hasPolicies(policies)) notFound();
  const { lang, tag } = galleryT(collection.language);
  const x = storeExtraT(lang);
  const studio = collection.user.businessName || collection.user.name;
  const titles = { terms: x("policyTerms"), privacy: x("policyPrivacy"), refunds: x("policyRefunds") };
  const sections = policySections(policies);
  return (
    <main lang={tag} className="min-h-screen bg-white text-neutral-900">
      <div className="mx-auto max-w-2xl px-4 py-8 sm:py-12">
        <Link href={`/g/${params.slug}`} className="inline-flex items-center min-h-[44px] text-sm underline">
          ← {x("policyBack")}
        </Link>
        <h1 className="font-display text-2xl sm:text-3xl mt-2">{studio}</h1>
        {sections.length > 1 && (
          <nav className="mt-3 flex flex-wrap gap-x-5 text-sm">
            {sections.map((k) => (
              <a key={k} href={`#${k}`} className="underline min-h-[44px] inline-flex items-center">
                {titles[k]}
              </a>
            ))}
          </nav>
        )}
        {sections.map((k) => (
          <section key={k} id={k} className="mt-8 scroll-mt-4">
            <h2 className="font-display text-xl">{titles[k]}</h2>
            <p className="mt-3 text-[15px] leading-relaxed whitespace-pre-line break-words">{policies[k]}</p>
          </section>
        ))}
      </div>
    </main>
  );
}

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { cleanBioSlug, parseBioLinks, parseSocials } from "@/lib/bio-links";
import { BioLinksEditor } from "./links-client";

export const dynamic = "force-dynamic";

// Website batch 2 (W39): edit the standalone link page. Works without a website.
export default async function BioLinksPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const [page, website] = await Promise.all([
    db.bioLinkPage.findUnique({ where: { userId: user.id } }),
    db.website.findUnique({ where: { userId: user.id }, select: { slug: true, logoText: true } }),
  ]);
  const suggested = cleanBioSlug(website?.slug || user.businessName || user.name || "my-links");
  return (
    <div className="max-w-5xl">
      <h1 className="text-xl font-medium text-neutral-900">Link page</h1>
      <p className="text-sm text-neutral-500 mt-1 mb-6">
        One simple page with all your links, for your Instagram or TikTok bio. It has its own address and works even without a website.
      </p>
      <BioLinksEditor
        initial={{
          slug: page?.slug ?? (suggested.length >= 3 ? suggested : "my-links"),
          title: page?.title ?? (website?.logoText || user.businessName || user.name || ""),
          bio: page?.bio ?? "",
          avatarUrl: page?.avatarUrl ?? "",
          theme: page?.theme ?? "light",
          buttonStyle: page?.buttonStyle ?? "pill",
          links: page ? parseBioLinks(page.links) : website ? [{ label: "My website", url: "" }] : [],
          socials: page ? parseSocials(page.socials) : {},
          published: page?.published ?? true,
        }}
        exists={!!page}
        views={page?.views ?? 0}
        websiteSlug={website?.slug ?? ""}
      />
    </div>
  );
}

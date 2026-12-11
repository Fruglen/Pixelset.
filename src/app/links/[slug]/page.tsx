/* eslint-disable @next/next/no-img-element */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { planFor } from "@/lib/plans";
import { canRemoveBadge } from "@/lib/site-options";
import { bioTheme, parseBioLinks, parseSocials, SOCIAL_KEYS, SOCIAL_LABELS } from "@/lib/bio-links";

export const dynamic = "force-dynamic";

// Website batch 2 (W39): public link page at /links/<slug>.
async function load(slug: string) {
  const page = await db.bioLinkPage.findUnique({ where: { slug: slug.toLowerCase() } });
  return page && page.published ? page : null;
}

export async function generateMetadata(props: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const params = await props.params;
  const page = await load(params.slug);
  if (!page) return { title: "Not found" };
  const title = page.title || "Links";
  return {
    title,
    description: page.bio.slice(0, 160) || undefined,
    openGraph: { title, description: page.bio.slice(0, 160) || undefined, images: page.avatarUrl ? [page.avatarUrl] : undefined },
  };
}

export default async function BioLinksPublic(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const page = await load(params.slug);
  if (!page) notFound();
  await db.bioLinkPage.update({ where: { id: page.id }, data: { views: { increment: 1 } } }).catch(() => undefined);
  const t = bioTheme(page.theme);
  const links = parseBioLinks(page.links);
  const socials = parseSocials(page.socials);
  const radius = page.buttonStyle === "pill" ? "9999px" : "2px";
  const outline = page.buttonStyle === "outline";
  // W66: the Pixora line goes away on paid website plans.
  const showBadge = !canRemoveBadge((await planFor(page.userId)).website);
  return (
    <main style={{ background: t.bg, color: t.text, minHeight: "100vh" }} className="px-5 py-12" data-bio-page={page.slug}>
      <div className="max-w-md mx-auto flex flex-col items-center text-center">
        {page.avatarUrl ? <img src={page.avatarUrl} alt={page.title} className="w-24 h-24 rounded-full object-cover mb-4" /> : null}
        {page.title ? <h1 className="text-2xl font-medium tracking-tight">{page.title}</h1> : null}
        {page.bio ? <p className="mt-2 text-sm leading-relaxed whitespace-pre-line" style={{ color: t.sub }}>{page.bio}</p> : null}
        <ul className="w-full mt-8 space-y-3">
          {links.map((l, i) => (
            <li key={i}>
              <a
                href={l.url}
                rel="noopener noreferrer"
                target={l.url.startsWith("https://") ? "_blank" : undefined}
                className="flex items-center justify-center min-h-[52px] px-5 text-sm font-medium transition-opacity hover:opacity-85"
                style={outline ? { border: `1.5px solid ${t.text}`, color: t.text, borderRadius: radius } : { background: t.btnBg, color: t.btnText, borderRadius: radius }}
              >
                {l.label}
              </a>
            </li>
          ))}
        </ul>
        {Object.keys(socials).length ? (
          <div className="flex flex-wrap justify-center gap-x-5 gap-y-2 mt-8 text-sm">
            {SOCIAL_KEYS.filter((k) => socials[k]).map((k) => (
              <a
                key={k}
                href={k === "email" ? `mailto:${socials[k]}` : socials[k]}
                rel="noopener noreferrer"
                target={k === "email" ? undefined : "_blank"}
                className="underline underline-offset-4 min-h-[44px] inline-flex items-center"
                style={{ color: t.sub }}
              >
                {SOCIAL_LABELS[k]}
              </a>
            ))}
          </div>
        ) : null}
        {showBadge ? <p className="mt-12 text-[11px] tracking-wider uppercase" style={{ color: t.sub, opacity: 0.7 }} data-pixora-badge>Made with Pixora</p> : null}
      </div>
    </main>
  );
}

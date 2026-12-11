/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/utils";
import { collectTaxonomy, postMatches } from "@/lib/blog-taxonomy";

// Website batch 2 (W41): blog filter pages and the category / tag chips.

export async function TaxonomyChips({ websiteId, basePath, active }: { websiteId: string; basePath: string; active?: string }) {
  const posts = await db.blogPost.findMany({ where: { websiteId, status: "PUBLISHED" }, select: { category: true, tags: true } });
  const { categories, tags } = collectTaxonomy(posts);
  if (!categories.length && !tags.length) return null;
  const chip = (href: string, label: string, on: boolean) => (
    <Link
      key={href}
      href={href}
      className={`inline-flex items-center min-h-[44px] md:min-h-[36px] px-4 text-xs tracking-[0.12em] uppercase border ${on ? "site-accent" : "site-subtle"}`}
      style={{ borderColor: on ? "var(--s-accent)" : "color-mix(in srgb, var(--s-text) 18%, transparent)", borderRadius: "var(--s-radius)" }}
    >
      {label}
    </Link>
  );
  return (
    <div className="flex flex-wrap justify-center gap-2" data-blog-filters>
      {chip(`${basePath}/blog`, "All posts", !active)}
      {categories.map((c) => chip(`${basePath}/blog/category/${c.slug}`, `${c.name} (${c.count})`, active === `category:${c.slug}`))}
      {tags.slice(0, 20).map((t) => chip(`${basePath}/blog/tag/${t.slug}`, `#${t.name}`, active === `tag:${t.slug}`))}
    </div>
  );
}

export async function BlogFilterPage({
  websiteId,
  basePath,
  kind,
  slug,
  draftsVisible = false,
}: {
  websiteId: string;
  basePath: string;
  kind: "category" | "tag";
  slug: string;
  draftsVisible?: boolean;
}) {
  const all = await db.blogPost.findMany({
    where: { websiteId, ...(draftsVisible ? {} : { status: "PUBLISHED" }) },
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
  });
  const posts = all.filter((p) => postMatches(p, kind, slug));
  const { categories, tags } = collectTaxonomy(all);
  const name = (kind === "category" ? categories : tags).find((x) => x.slug === slug)?.name ?? slug.replace(/-/g, " ");
  return (
    <section className="site-section px-6">
      <div className="max-w-6xl mx-auto">
        <p className="site-subtle text-xs tracking-[0.25em] uppercase text-center">{kind === "category" ? "Category" : "Tag"}</p>
        <h1 className="site-display text-3xl md:text-5xl text-center mt-2">{kind === "tag" ? `#${name}` : name}</h1>
        <div className="mt-8">
          <TaxonomyChips websiteId={websiteId} basePath={basePath} active={`${kind}:${slug}`} />
        </div>
        {posts.length === 0 ? (
          <p className="site-subtle text-center mt-12">No posts here yet.</p>
        ) : (
          <div className="grid gap-8 md:grid-cols-3 mt-12">
            {posts.map((post) => (
              <Link key={post.id} href={`${basePath}/blog/${post.slug}`} className="group">
                {post.coverUrl ? (
                  <img src={post.coverUrl} alt={post.coverAlt} className="w-full aspect-[4/3] object-cover mb-4" />
                ) : (
                  <div className="w-full aspect-[4/3] site-muted-bg mb-4" />
                )}
                <p className="site-subtle text-xs tracking-[0.2em] uppercase">{formatDate(post.publishedAt ?? post.createdAt)}</p>
                <h2 className="site-display text-xl mt-1 group-hover:underline">{post.title}</h2>
                {post.excerpt ? <p className="site-subtle text-sm mt-2 line-clamp-3">{post.excerpt}</p> : null}
              </Link>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

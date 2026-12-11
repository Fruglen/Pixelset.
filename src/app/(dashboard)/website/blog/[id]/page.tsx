import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { PostEditor } from "./post-editor";
import { collectTaxonomy } from "@/lib/blog-taxonomy";

export const dynamic = "force-dynamic";

export default async function BlogPostEditorPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const website = await db.website.findUnique({ where: { userId: user.id } });
  if (!website) redirect("/website");
  const post = await db.blogPost.findFirst({ where: { id: params.id, websiteId: website.id } });
  if (!post) notFound();
  const all = await db.blogPost.findMany({ where: { websiteId: website.id }, select: { category: true, tags: true } });
  const taxonomy = collectTaxonomy(all);

  return (
    <PostEditor
      siteSlug={website.slug}
      post={{
        id: post.id,
        title: post.title,
        slug: post.slug,
        excerpt: post.excerpt,
        coverUrl: post.coverUrl,
        coverAlt: post.coverAlt,
        body: post.body,
        status: post.status,
        seoTitle: post.seoTitle,
        seoDescription: post.seoDescription,
        category: post.category,
        tags: post.tags,
      }}
      categories={taxonomy.categories.map((c) => c.name)}
      knownTags={taxonomy.tags.map((t) => t.name)}
    />
  );
}

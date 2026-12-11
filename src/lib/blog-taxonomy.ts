// Website batch 2 (W41): blog categories and tags. One category per post,
// any number of tags (stored as a comma separated list). Filter pages live
// at /blog/category/<slug> and /blog/tag/<slug> on the public site.

export function taxonomySlug(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function cleanCategory(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/[,\n\r]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 50) : "";
}

export function parseTags(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw.map(String) : typeof raw === "string" ? raw.split(",") : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of list) {
    const tag = t.replace(/[\n\r]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
    const key = taxonomySlug(tag);
    if (!tag || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= 12) break;
  }
  return out;
}

export function tagsToCsv(tags: string[]): string {
  return tags.join(", ");
}

/** All categories and tags in use, with post counts, sorted by name. */
export function collectTaxonomy(posts: { category: string; tags: string }[]) {
  const cats = new Map<string, { name: string; slug: string; count: number }>();
  const tags = new Map<string, { name: string; slug: string; count: number }>();
  for (const p of posts) {
    const c = cleanCategory(p.category);
    if (c) {
      const slug = taxonomySlug(c);
      const cur = cats.get(slug) ?? { name: c, slug, count: 0 };
      cur.count++;
      cats.set(slug, cur);
    }
    for (const t of parseTags(p.tags)) {
      const slug = taxonomySlug(t);
      const cur = tags.get(slug) ?? { name: t, slug, count: 0 };
      cur.count++;
      tags.set(slug, cur);
    }
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  return { categories: Array.from(cats.values()).sort(byName), tags: Array.from(tags.values()).sort(byName) };
}

export function postMatches(post: { category: string; tags: string }, kind: "category" | "tag", slug: string): boolean {
  if (kind === "category") return taxonomySlug(cleanCategory(post.category)) === slug && !!slug;
  return parseTags(post.tags).some((t) => taxonomySlug(t) === slug);
}

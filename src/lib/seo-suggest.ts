import { parseBlocks, type Block } from "./blocks";

// Website batch 2 (W46): meta title and description suggestions. With Gemini
// connected the API asks the model; without it these extractive versions run,
// taken only from the page's own words.

const TEXT_KEYS = ["heading", "subheading", "intro", "body", "text", "quote", "subtext", "kicker"];

function stripMarkup(s: string): string {
  return s
    .replace(/\[(?:color|b|i|u|link)[^\]]*\]|\[\/(?:color|b|i|u|link)\]/gi, "")
    .replace(/^#+\s*/gm, "")
    .replace(/^>\s*/gm, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function pageText(blocks: Block[]): string[] {
  const out: string[] = [];
  for (const b of blocks) {
    for (const k of TEXT_KEYS) {
      const v = b.props[k];
      if (typeof v === "string" && v.trim()) out.push(stripMarkup(v));
    }
    for (const v of Object.values(b.props)) {
      if (!Array.isArray(v)) continue;
      for (const it of v) {
        if (!it || typeof it !== "object") continue;
        for (const k of ["title", "body", "quote", "a", "caption"]) {
          const x = (it as Record<string, unknown>)[k];
          if (typeof x === "string" && x.trim()) out.push(stripMarkup(x));
        }
      }
    }
  }
  return out.filter((s) => s.length > 2);
}

export function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[,;:\-–]+$/, "")}…`;
}

export function suggestTitle(pageTitle: string, siteName: string, isHome = false): string {
  const p = pageTitle.trim();
  const s = siteName.trim();
  if (isHome) return clip(s ? `${s}${p && p.toLowerCase() !== "home" ? `, ${p}` : ", photography"}` : p, 60);
  if (!s || p.toLowerCase().includes(s.toLowerCase())) return clip(p, 60);
  return clip(`${p} | ${s}`, 60);
}

/** The first few sentences of real copy, clipped to about 155 characters. */
export function suggestDescription(texts: string[], fallback: string): string {
  const joined = texts.filter((t) => t.split(" ").length >= 4).join(" ");
  const source = joined || texts.join(". ") || fallback;
  return clip(source, 155);
}

export function suggestForPage(page: { title: string; type: string; blocks: string | Block[] }, siteName: string) {
  const blocks = typeof page.blocks === "string" ? parseBlocks(page.blocks) : page.blocks;
  return {
    title: suggestTitle(page.title, siteName, page.type === "HOME"),
    description: suggestDescription(pageText(blocks), `${page.title} by ${siteName}`.trim()),
  };
}

export function suggestForPost(post: { title: string; excerpt: string; body: string }, siteName: string) {
  const texts = [post.excerpt, ...post.body.split(/\n\s*\n/)].map(stripMarkup).filter(Boolean);
  return { title: suggestTitle(post.title, siteName), description: suggestDescription(texts, post.title) };
}

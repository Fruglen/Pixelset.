import { db } from "./db";

// Night build (Website): extended website settings. These live in columns
// requested in NIGHT-SCHEMA-NEEDS.md (Builder A section). Until the main
// agent applies them, reads fall back to defaults so the public site keeps
// rendering, and writes surface a clear error instead of corrupting data.
//
// The pure types/constants/parsers live in site-ext-shared.ts (no server
// imports) so client components can use them without bundling Prisma;
// they are re-exported here for existing server-side importers.

export * from "./site-ext-shared";
import type { SiteExt } from "./site-ext-shared";

/** Write extended settings (only the provided keys). Throws until the
 *  schema columns exist; callers turn that into a clear message. */
export async function updateSiteExt(websiteId: string, patch: Partial<SiteExt>): Promise<void> {
  const data: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) {
    data[k] = k === "customFonts" ? JSON.stringify(v) : v;
  }
  if (Object.keys(data).length === 0) return;
  await db.website.update({ where: { id: websiteId }, data: data as never });
}

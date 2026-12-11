import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";

// Gallery build 2026-12-11 (G36, G42, G79, G80): the photographer needs to
// look up a collection's download PIN and gallery password, put them in
// reminder and share emails, and export them for an organiser. The hashed
// columns (gallery-secrets.ts) still do every check; this keeps a second copy
// the OWNER can read back, encrypted with a key that lives only in the
// server environment (GALLERY_SECRET_KEY, falling back to SESSION_SECRET).
// A database leak alone does not reveal them. Secrets set before this build
// have no copy and read as "" until they are set or regenerated again.

function key(): Buffer | null {
  const raw = process.env.GALLERY_SECRET_KEY || process.env.SESSION_SECRET || "";
  if (raw.length < 12) return null;
  return createHash("sha256").update(`pixora-vault:${raw}`).digest();
}

export function sealForOwner(plain: string): string {
  const k = key();
  if (!k || !plain) return "";
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", k, iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${body.toString("base64url")}`;
}

export function openForOwner(sealed: string): string {
  const k = key();
  if (!k || !sealed) return "";
  try {
    const [v, iv, tag, body] = sealed.split(".");
    if (v !== "v1") return "";
    const d = createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
  } catch {
    return "";
  }
}

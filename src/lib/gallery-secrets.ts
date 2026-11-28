import { createHash, randomBytes, scrypt, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { db } from "./db";

// GLE-123 (M2): gallery passwords, download PINs, exclusive-set passwords, and
// access-group codes are stored as salted scrypt hashes in their existing
// columns. Rows written before this change still hold plaintext: they verify
// as before and are replaced by a hash on the first successful match.

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;
const PREFIX = "scrypt1";
const KEY_LENGTH = 32;
const HASHED = /^scrypt1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/;

export function isHashedSecret(stored: string): boolean {
  return HASHED.test(stored);
}

export async function hashSecret(value: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(value, salt, KEY_LENGTH);
  return `${PREFIX}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

function sha256(value: string) {
  return createHash("sha256").update(value).digest();
}

/** `upgrade` is true when the match was against a legacy plaintext value. */
async function verifySecret(presented: string, stored: string): Promise<{ ok: boolean; upgrade: boolean }> {
  if (!presented || !stored) return { ok: false, upgrade: false };
  if (!isHashedSecret(stored)) {
    const ok = timingSafeEqual(sha256(presented), sha256(stored));
    return { ok, upgrade: ok };
  }
  const [, salt, hash] = stored.split("$");
  const expected = Buffer.from(hash, "base64url");
  const candidate = await scryptAsync(presented, Buffer.from(salt, "base64url"), KEY_LENGTH);
  return { ok: candidate.length === expected.length && timingSafeEqual(candidate, expected), upgrade: false };
}

// Upgrades only apply if the row still holds the plaintext that just matched,
// so they can never overwrite a secret the owner changed in the meantime. A
// failed upgrade is harmless: the next successful match tries again.

export async function checkCollectionPassword(c: { id: string; password: string }, presented: string) {
  const { ok, upgrade } = await verifySecret(presented, c.password);
  if (upgrade) {
    const password = await hashSecret(presented);
    await db.collection.updateMany({ where: { id: c.id, password: c.password }, data: { password } }).catch(() => undefined);
  }
  return ok;
}

export async function checkDownloadPin(c: { id: string; downloadPin: string }, presented: string) {
  const { ok, upgrade } = await verifySecret(presented, c.downloadPin);
  if (upgrade) {
    const downloadPin = await hashSecret(presented);
    await db.collection.updateMany({ where: { id: c.id, downloadPin: c.downloadPin }, data: { downloadPin } }).catch(() => undefined);
  }
  return ok;
}

/** The exclusive sets for this email whose password matches. */
export async function matchExclusiveSets<T extends { id: string; clientExclusive: boolean; clientEmail: string; clientPassword: string }>(
  sets: T[],
  email: string,
  presented: string
): Promise<T[]> {
  const matching: T[] = [];
  for (const s of sets) {
    if (!s.clientExclusive || s.clientEmail !== email) continue;
    const { ok, upgrade } = await verifySecret(presented, s.clientPassword);
    if (!ok) continue;
    matching.push(s);
    if (upgrade) {
      const clientPassword = await hashSecret(presented);
      await db.photoSet.updateMany({ where: { id: s.id, clientPassword: s.clientPassword }, data: { clientPassword } }).catch(() => undefined);
    }
  }
  return matching;
}

/** The access group in this collection whose code matches, if any. */
export async function findAccessGroupByCode(collectionId: string, presented: string, exceptId?: string) {
  if (!presented) return null;
  const groups = await db.accessGroup.findMany({
    where: { collectionId, NOT: exceptId ? { id: exceptId } : undefined },
    orderBy: { createdAt: "asc" },
  });
  for (const g of groups) {
    const { ok, upgrade } = await verifySecret(presented, g.code);
    if (!ok) continue;
    if (upgrade) {
      const code = await hashSecret(presented);
      await db.accessGroup.updateMany({ where: { id: g.id, code: g.code }, data: { code } }).catch(() => undefined);
    }
    return g;
  }
  return null;
}

/**
 * Replaces generated preset secrets in `data` with hashes and returns the
 * plaintext values, which the caller shows to the photographer once.
 */
export async function sealGeneratedSecrets(data: Record<string, unknown>): Promise<{ password?: string; pin?: string }> {
  const generated: { password?: string; pin?: string } = {};
  if (typeof data.password === "string" && data.password) {
    generated.password = data.password;
    data.password = await hashSecret(data.password);
  }
  if (typeof data.downloadPin === "string" && data.downloadPin) {
    generated.pin = data.downloadPin;
    data.downloadPin = await hashSecret(data.downloadPin);
  }
  return generated;
}

/** An access group as the dashboard may see it: never the stored code. */
export function publicGroup<T extends { code: string }>(group: T, revealCode = ""): T & { hasCode: boolean } {
  return { ...group, code: revealCode, hasCode: !!group.code };
}

import { mkdir, writeFile, readdir, readFile, appendFile, rm, rename, stat } from "fs/promises";
import path from "path";
import { randomBytes } from "crypto";
import { db } from "./db";
import { mediaTypeFor, uploadLimitBytes } from "./media";
import { chunkDir, ingestFile, precheckUpload } from "./uploads";
import { maybeSweepAbandonedUploads } from "./upload-sweep";

// Phase 5B platform: the server half of chunked, resumable uploads, shared by
// /api/collections/[id]/photos/chunk (and exercised directly by load tests).
// Chunks are written atomically; when every chunk is present the file is
// assembled in order, its size verified, and it goes through the one shared
// upload pipeline (format and size limits, plan caps, Photo row).

export type ChunkAnswer = { status: number; body: Record<string, unknown> };

// GLE-124: must equal CHUNK_SIZE in src/lib/upload-client.ts. Every chunk but
// the last is exactly this long, so the chunks on disk can never add up to
// more than the declared size, which is itself capped by uploadLimitBytes.
const CHUNK_BYTES = 4 * 1024 * 1024;
// Unfinished uploads one account may hold on disk (two maximum-size videos).
const MAX_PENDING_BYTES = 8 * 1024 * 1024 * 1024;
const META_FILE = ".meta";

type ChunkMeta = { userId: string; collectionId: string; size: number };

async function readMeta(dir: string): Promise<ChunkMeta | null> {
  try {
    return JSON.parse(await readFile(path.join(dir, META_FILE), "utf8")) as ChunkMeta;
  } catch {
    return null;
  }
}

async function pendingBytes(userId: string, exceptDir: string): Promise<number> {
  const root = path.dirname(exceptDir);
  let names: string[] = [];
  try {
    names = await readdir(root);
  } catch {}
  let sum = 0;
  for (const name of names) {
    if (!name.startsWith("chunks-") || path.join(root, name) === exceptDir) continue;
    const meta = await readMeta(path.join(root, name));
    if (meta?.userId === userId) sum += meta.size;
  }
  return sum;
}

const sameUpload = (a: ChunkMeta, b: ChunkMeta) =>
  a.userId === b.userId && a.collectionId === b.collectionId && a.size === b.size;

/** Bind an upload id to its owner and size on first use. */
async function claimChunkDir(dir: string, meta: ChunkMeta): Promise<ChunkAnswer | null> {
  const existing = await readMeta(dir);
  if (existing) {
    return sameUpload(existing, meta) ? null : { status: 409, body: { error: "This upload id is already in use", fatal: true } };
  }
  if ((await pendingBytes(meta.userId, dir)) + meta.size > MAX_PENDING_BYTES) {
    return { status: 429, body: { error: "Too many unfinished uploads, let the current ones finish first" } };
  }
  await mkdir(dir, { recursive: true });
  try {
    await writeFile(path.join(dir, META_FILE), JSON.stringify(meta), { flag: "wx" });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    const winner = await readMeta(dir);
    if (winner && !sameUpload(winner, meta)) {
      return { status: 409, body: { error: "This upload id is already in use", fatal: true } };
    }
  }
  maybeSweepAbandonedUploads();
  return null;
}

export async function receivedChunkIndexes(uploadId: string, userId: string): Promise<number[]> {
  try {
    const meta = await readMeta(chunkDir(uploadId));
    if (meta && meta.userId !== userId) return [];
    const files = await readdir(chunkDir(uploadId));
    return files.filter((f) => /^\d+$/.test(f)).map(Number).sort((a, b) => a - b);
  } catch {
    return [];
  }
}

export async function receiveChunk(opts: {
  userId: string;
  collectionId: string;
  setId: string;
  uploadId: string;
  index: number;
  total: number;
  name: string;
  type: string;
  size: number;
  bytes: Buffer;
}): Promise<ChunkAnswer> {
  const { userId, collectionId, setId, uploadId, index, total, name, type, size, bytes } = opts;
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(uploadId) || !Number.isInteger(index) || !Number.isInteger(total) || total < 1 || index < 0 || index >= total) {
    return { status: 400, body: { error: "Bad chunk" } };
  }
  const set = await db.photoSet.findFirst({ where: { id: setId, collectionId } });
  if (!set) return { status: 404, body: { error: "Set not found" } };
  if (!Number.isSafeInteger(size) || size < 0) return { status: 400, body: { error: "Bad chunk", fatal: true } };
  // The size cap runs on every chunk: a resumed upload may never send index 0.
  const mediaType = mediaTypeFor(name, type);
  if (index === 0 || !mediaType || size > uploadLimitBytes(name, mediaType)) {
    const pre = await precheckUpload(userId, name, type, size);
    if (pre) return { status: 422, body: { error: pre, fatal: true } };
  }
  const expectedTotal = Math.max(1, Math.ceil(size / CHUNK_BYTES));
  const expectedLength = index < total - 1 ? CHUNK_BYTES : size - (total - 1) * CHUNK_BYTES;
  if (total !== expectedTotal || bytes.length !== expectedLength) {
    return { status: 400, body: { error: `${name}: chunk does not match the declared file size`, fatal: true } };
  }

  const dir = chunkDir(uploadId);
  const refused = await claimChunkDir(dir, { userId, collectionId, size });
  if (refused) return refused;
  // Write each chunk atomically so a dropped request never leaves a half
  // written chunk that a resume would trust.
  const tmpChunk = path.join(dir, `${index}.${randomBytes(4).toString("hex")}.tmp`);
  await writeFile(tmpChunk, bytes);
  await rename(tmpChunk, path.join(dir, String(index)));

  const have = (await readdir(dir)).filter((f) => /^\d+$/.test(f));
  if (have.length < total) return { status: 200, body: { ok: true, received: have.length, total } };

  // All chunks present: assemble in order, then ingest.
  const assembled = path.join(path.dirname(dir), `${randomBytes(8).toString("hex")}.part`);
  for (let i = 0; i < total; i++) {
    await appendFile(assembled, await readFile(path.join(dir, String(i))));
  }
  await rm(dir, { recursive: true, force: true });
  if ((await stat(assembled)).size !== size) {
    await rm(assembled, { force: true });
    return { status: 422, body: { error: `${name}: the assembled file does not match its size, please upload it again`, fatal: true } };
  }
  const out = await ingestFile({ userId, collectionId, setId: set.id, tmpPath: assembled, originalName: name, mime: type });
  if (!out.ok) return { status: 422, body: { error: out.error, fatal: true } };
  return { status: 200, body: { ok: true, done: true, photoId: out.photoId } };
}

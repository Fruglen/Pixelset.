import { execFile } from "child_process";
import { promisify } from "util";
import os from "os";
import path from "path";
import { randomBytes } from "crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "fs/promises";
import { loadPhotoBytes } from "./watermark";

const execFileAsync = promisify(execFile);

// GLE-175: Mobile-Friendly film downloads. The original can be a multi-GB 4K
// file; phones want a smaller copy. The rendition is a 720p H.264/AAC MP4,
// transcoded once per film and cached on disk, so only the first request pays
// for the ffmpeg run.

const RENDITION_DIR = path.join(process.cwd(), "public", "uploads", "video-renditions");

function renditionPath(photoId: string) {
  return path.join(RENDITION_DIR, `${photoId}-mobile.mp4`);
}

/**
 * The cached Mobile-Friendly MP4 for a film, building it on first use.
 * Returns null when the original cannot be read or ffmpeg fails — callers
 * fall back to the original file.
 */
export async function mobileRendition(photo: {
  id: string;
  url: string;
  isExternal: boolean;
}): Promise<{ bytes: Buffer; name: string } | null> {
  const out = renditionPath(photo.id);
  try {
    const cached = await stat(out);
    if (cached.size > 0) return { bytes: await readFile(out), name: `${photo.id}-mobile.mp4` };
  } catch {
    // not cached yet
  }
  const raw = await loadPhotoBytes(photo.url, photo.isExternal);
  if (!raw) return null;
  const tmpIn = path.join(os.tmpdir(), `pixora-film-${randomBytes(6).toString("hex")}.bin`);
  const tmpOut = `${out}.${randomBytes(4).toString("hex")}.part.mp4`;
  try {
    await mkdir(RENDITION_DIR, { recursive: true });
    await writeFile(tmpIn, raw);
    await execFileAsync(
      "ffmpeg",
      [
        "-v", "error",
        "-i", tmpIn,
        // never upscale: cap the shorter edge at 720, keep even dimensions
        "-vf", "scale='if(gt(iw,ih),-2,min(720,iw))':'if(gt(iw,ih),min(720,ih),-2)'",
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "26",
        "-c:a", "aac",
        "-b:a", "128k",
        "-movflags", "+faststart",
        "-y", tmpOut,
      ],
      { timeout: 20 * 60 * 1000 }
    );
    await rename(tmpOut, out);
    return { bytes: await readFile(out), name: `${photo.id}-mobile.mp4` };
  } catch {
    await rm(tmpOut, { force: true }).catch(() => undefined);
    return null;
  } finally {
    await rm(tmpIn, { force: true }).catch(() => undefined);
  }
}

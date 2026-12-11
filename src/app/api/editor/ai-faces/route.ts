import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { geminiConfigured, geminiVisionJson, GeminiNotConnectedError } from "@/lib/gemini";
import {
  InputError,
  jpegThumb,
  loadPreviewBytes,
  mergePhotoAnalysis,
  ownedPhotos,
  parseIdList,
  sanitizeAiInfo,
  type AiInfo,
} from "@/lib/editor/server";

export const runtime = "nodejs";
export const maxDuration = 800;

// AI faces and scene for culling (Google Gemini, server side only). Photos go
// to the model as 512 px thumbnails, 8 per call, one call after another, so
// memory stays low even for 1000 photos. Each answer is stored in
// EditorPhoto.analysis.ai (other analysis keys are kept). Does not use
// generative credits. Without GEMINI_API_KEY it answers { connected: false }.

const CHUNK = 8;
const MAX_PHOTOS = 1000;

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!geminiConfigured()) return NextResponse.json({ connected: false, results: {} });
  const body = await req.json().catch(() => null);
  let ids: string[];
  try {
    ids = parseIdList(body?.photoIds, MAX_PHOTOS);
  } catch (e) {
    if (e instanceof InputError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
  if (!ids.length) return NextResponse.json({ connected: true, results: {} });
  const owned = await ownedPhotos(user.id, ids);
  const byId: Record<string, (typeof owned)[number]> = {};
  for (const p of owned) byId[p.id] = p;
  const photos = ids.map((id) => byId[id]).filter((p) => !!p && (p.mediaType === "IMAGE" || (p.mediaType === "RAW" && !!p.posterUrl)));
  if (!photos.length) return NextResponse.json({ error: "No photos found" }, { status: 404 });

  const results: Record<string, AiInfo> = {};
  const failed: string[] = [];
  let lastError = "";
  for (let start = 0; start < photos.length; start += CHUNK) {
    const chunk = photos.slice(start, start + CHUNK);
    const images: { mimeType: string; dataBase64: string }[] = [];
    const usable: typeof chunk = [];
    for (const p of chunk) {
      const bytes = await loadPreviewBytes(p).catch(() => null);
      if (!bytes) {
        failed.push(p.id);
        continue;
      }
      try {
        const thumb = await jpegThumb(bytes, 512, 78);
        images.push({ mimeType: "image/jpeg", dataBase64: thumb.toString("base64") });
        usable.push(p);
      } catch {
        failed.push(p.id);
      }
    }
    if (!usable.length) continue;
    try {
      const answer = await geminiVisionJson<{ photos?: Record<string, unknown>[] }>(
        [
          `You are helping a professional photographer cull a shoot. There are ${usable.length} photos, numbered 1 to ${usable.length} in the order given.`,
          "For each photo report:",
          "- faces: every visible human face, as a box with x, y, w, h as fractions 0..1 of the photo width and height (x,y = top left), eyesClosed (true when the eyes are shut or mid-blink), looking (true when looking at the camera), expression (one or two words).",
          "- subject: what the photo is of, a few words. scene: where or what kind of moment, a few words.",
          "- focusOnFace: true when the main face is in sharp focus (false when there is no face or it is soft).",
          "- score: 0..100, how strong the frame is for delivery (sharpness, expression, eyes, light, composition).",
          "- verdict: keep, maybe or reject. reason: one short sentence.",
          'Answer with JSON only: {"photos":[{"index":1,"faces":[{"x":0.4,"y":0.2,"w":0.1,"h":0.15,"eyesClosed":false,"looking":true,"expression":"smiling"}],"subject":"bride and groom","scene":"outdoor ceremony","focusOnFace":true,"score":82,"verdict":"keep","reason":"short reason"}]} with one entry for every photo.',
        ].join("\n"),
        images,
        { maxTokens: 4000, temperature: 0.2 }
      );
      const list = Array.isArray(answer?.photos) ? answer.photos : Array.isArray(answer) ? (answer as unknown as Record<string, unknown>[]) : [];
      const seen: Record<string, true> = {};
      for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        const idx = Number(entry?.index ?? i + 1) - 1;
        const p = usable[idx];
        if (!p || seen[p.id]) continue;
        seen[p.id] = true;
        const info = sanitizeAiInfo(entry);
        results[p.id] = info;
        await mergePhotoAnalysis(user.id, p, { ai: info });
      }
      for (const p of usable) if (!seen[p.id]) failed.push(p.id);
    } catch (e) {
      if (e instanceof GeminiNotConnectedError) return NextResponse.json({ connected: false, results });
      lastError = (e as Error).message || "AI request failed";
      for (const p of usable) failed.push(p.id);
    }
  }
  if (!Object.keys(results).length && lastError) {
    return NextResponse.json({ connected: true, results, failed, error: lastError }, { status: 502 });
  }
  return NextResponse.json({ connected: true, results, failed });
}

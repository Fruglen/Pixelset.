import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { geminiConfigured, geminiSegment, GeminiNotConnectedError } from "@/lib/gemini";
import {
  AI_MASK_KINDS,
  fitInside,
  jpegThumb,
  loadPreviewBytes,
  maskPng,
  orientedSize,
  ownedPhoto,
  saveEditorFile,
  segmentationCanvas,
  type AiMaskKind,
} from "@/lib/editor/server";

export const runtime = "nodejs";
export const maxDuration = 120;

// AI masks (subject, person, sky, background) from Gemini segmentation.
// The model returns one box + probability mask per thing it finds; every mask
// is composited into one grayscale PNG (white = selected) the size of the
// photo preview (long edge at most 2048 px; masks are stored in 0..1 photo
// coordinates, so the browser scales them to any size). Background is the
// inverse of the subject. Saved next to the collection's files and returned
// as a same-origin URL. Does not use generative credits.

const MASK_MAX_EDGE = 2048;
const MODEL_MAX_EDGE = 1024;

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!geminiConfigured()) return NextResponse.json({ error: "AI is not connected", connected: false }, { status: 503 });
  const body = await req.json().catch(() => null);
  const kind = body?.kind as AiMaskKind;
  if (!(AI_MASK_KINDS as readonly string[]).includes(kind)) {
    return NextResponse.json({ error: `kind must be one of ${AI_MASK_KINDS.join(", ")}` }, { status: 400 });
  }
  const photo = await ownedPhoto(user.id, body?.photoId);
  if (!photo) return NextResponse.json({ error: "Photo not found" }, { status: 404 });
  if (photo.mediaType !== "IMAGE" && !(photo.mediaType === "RAW" && photo.posterUrl)) {
    return NextResponse.json({ error: "AI masks work on photos only" }, { status: 400 });
  }
  const bytes = await loadPreviewBytes(photo).catch(() => null);
  if (!bytes) return NextResponse.json({ error: "Could not read this photo" }, { status: 400 });

  try {
    const size = await orientedSize(bytes);
    if (!size) return NextResponse.json({ error: "Could not read this photo" }, { status: 400 });
    const out = fitInside(size.width, size.height, MASK_MAX_EDGE);
    const modelJpeg = await jpegThumb(bytes, MODEL_MAX_EDGE, 85);
    const canvas = await segmentationCanvas(modelJpeg, kind, out.width, out.height, geminiSegment);
    if (!canvas) {
      const what = kind === "sky" ? "No sky found in this photo" : kind === "person" ? "No people found in this photo" : "No clear subject found in this photo";
      return NextResponse.json({ error: what, connected: true }, { status: 422 });
    }
    const png = await maskPng(canvas, out.width, out.height);
    const url = await saveEditorFile(photo.collectionId, "editor-masks", `${photo.id}-${kind}-${Date.now()}.png`, png, "image/png");
    return NextResponse.json({ url, width: out.width, height: out.height, connected: true });
  } catch (e) {
    if (e instanceof GeminiNotConnectedError) return NextResponse.json({ error: "AI is not connected", connected: false }, { status: 503 });
    return NextResponse.json({ error: (e as Error).message || "AI mask failed", connected: true }, { status: 502 });
  }
}

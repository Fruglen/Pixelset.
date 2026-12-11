import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { geminiConfigured, geminiImageEdit, geminiSegment, GeminiNotConnectedError } from "@/lib/gemini";
import {
  InputError,
  blendMasked,
  featherCurve,
  maskCoverage,
  ownedPhoto,
  parseDataUrl,
  refundCredit,
  saveEditorFile,
  segmentationCanvas,
  useCredit,
} from "@/lib/editor/server";

export const runtime = "nodejs";
export const maxDuration = 300;

// Generative retouch (erase, generate, replace sky) with the Gemini image
// model. The browser sends the current base picture (<= 2560 px) and a mask
// (white = area to change). The model's picture is resized to the input size
// and blended back ONLY inside the feathered mask, so every pixel outside it
// is copied from the input unchanged. One generative credit per call; the
// credit is given back when the model fails. The result is saved as a JPEG
// (quality 92) and the client points recipe.retouchUrl at it.

const MODES = ["erase", "generate", "replace-sky"] as const;
type Mode = (typeof MODES)[number];
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_EDGE = 2560;

function promptFor(mode: Mode, prompt: string): string {
  const keep =
    "Keep everything outside the white area of the mask exactly as it is: same framing, size, perspective, colours and light. Return only the edited photo, the same size as the input.";
  if (mode === "erase") {
    return `Remove whatever is inside the white area of the mask from this photo and fill that area with a natural continuation of the surrounding background, matching texture, grain, light and perspective so no trace remains.${prompt ? ` Note: ${prompt}.` : ""} ${keep}`;
  }
  if (mode === "replace-sky") {
    return `Replace the sky (the white area of the mask) with ${prompt || "a natural, pleasant sky that suits the light and time of day of the scene"}. Match the scene's light direction, colour temperature and exposure so it looks photographed, not pasted. ${keep}`;
  }
  return `Edit this photo only inside the white area of the mask: ${prompt}. Make it look real and photographed, matching light, perspective, grain and colour of the rest of the photo. ${keep}`;
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!geminiConfigured()) return NextResponse.json({ error: "AI is not connected", connected: false }, { status: 503 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Send JSON" }, { status: 400 });

  const mode = body.mode as Mode;
  if (!(MODES as readonly string[]).includes(mode)) return NextResponse.json({ error: `mode must be one of ${MODES.join(", ")}` }, { status: 400 });
  const prompt = typeof body.prompt === "string" ? body.prompt.replace(/\s+/g, " ").trim().slice(0, 500) : "";
  if (mode === "generate" && !prompt) return NextResponse.json({ error: "Describe what to generate" }, { status: 400 });
  const photo = await ownedPhoto(user.id, body.photoId);
  if (!photo) return NextResponse.json({ error: "Photo not found" }, { status: 404 });

  const sharp = (await import("sharp")).default;
  sharp.cache(false);

  // ---- the base picture
  let imageBuf: Buffer;
  let maskBuf: Buffer | null = null;
  try {
    imageBuf = parseDataUrl(body.image, ["image/jpeg", "image/png", "image/webp"], MAX_IMAGE_BYTES, "image").buffer;
    if (body.mask !== undefined && body.mask !== null && body.mask !== "") {
      maskBuf = parseDataUrl(body.mask, ["image/png", "image/jpeg", "image/webp"], MAX_IMAGE_BYTES, "mask").buffer;
    }
  } catch (e) {
    if (e instanceof InputError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
  if (!maskBuf && mode !== "replace-sky") return NextResponse.json({ error: "Paint the area to change first" }, { status: 400 });

  let width = 0;
  let height = 0;
  let orig: Buffer;
  try {
    const meta = await sharp(imageBuf).metadata();
    width = meta.width ?? 0;
    height = meta.height ?? 0;
    if (!width || !height) throw new Error("no size");
    if (Math.max(width, height) > MAX_EDGE) {
      return NextResponse.json({ error: `The picture must be at most ${MAX_EDGE} px on its long edge` }, { status: 400 });
    }
    // No .rotate(): the browser already sends upright pixels, and the result
    // must line up with them exactly.
    orig = await sharp(imageBuf).removeAlpha().toColourspace("srgb").raw().toBuffer();
    if (orig.length !== width * height * 3) throw new Error("unexpected pixel layout");
  } catch {
    return NextResponse.json({ error: "Could not read the picture" }, { status: 400 });
  }

  // ---- the mask (white = change), at the picture's size
  let mask: Uint8Array;
  try {
    if (maskBuf) {
      const g = await sharp(maskBuf).flatten({ background: "#000000" }).grayscale().resize(width, height, { fit: "fill" }).raw().toBuffer();
      mask = new Uint8Array(g.buffer, g.byteOffset, g.length);
    } else {
      const thumb = await sharp(imageBuf).resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
      const sky = await segmentationCanvas(thumb, "sky", width, height, geminiSegment);
      if (!sky) return NextResponse.json({ error: "No sky found in this photo" }, { status: 422 });
      mask = sky;
    }
  } catch (e) {
    if (e instanceof GeminiNotConnectedError) return NextResponse.json({ error: "AI is not connected", connected: false }, { status: 503 });
    return NextResponse.json({ error: maskBuf ? "Could not read the mask" : (e as Error).message || "Could not find the sky" }, { status: maskBuf ? 400 : 502 });
  }
  if (maskCoverage(mask) === 0) return NextResponse.json({ error: "The mask is empty. Paint the area to change first." }, { status: 400 });

  // ---- spend one credit
  const credit = await useCredit(user.id);
  if (!credit.ok) {
    return NextResponse.json(
      { error: "You have used all your generative AI credits for this month.", credits: { used: credit.used, limit: credit.limit } },
      { status: 402 }
    );
  }

  try {
    const modelImage = await sharp(orig, { raw: { width, height, channels: 3 } }).jpeg({ quality: 92 }).toBuffer();
    const binary = Buffer.alloc(mask.length);
    for (let i = 0; i < mask.length; i++) binary[i] = mask[i] >= 128 ? 255 : 0;
    const modelMask = await sharp(binary, { raw: { width, height, channels: 1 } }).png().toBuffer();
    const generated = await geminiImageEdit(modelImage, modelMask, promptFor(mode, prompt));
    if (!generated) throw new Error("The AI did not return a picture. Try again or change the prompt.");

    const gen = await sharp(generated).removeAlpha().toColourspace("srgb").resize(width, height, { fit: "fill" }).raw().toBuffer();
    if (gen.length !== width * height * 3) throw new Error("The AI returned a picture that could not be read");

    // Feather: soften the edge, then push it outward so the painted area is
    // fully replaced and the blend falls off just outside it.
    const sigma = Math.max(1.5, Math.max(width, height) * 0.004);
    const blurred = await sharp(Buffer.from(mask.buffer, mask.byteOffset, mask.length), { raw: { width, height, channels: 1 } })
      .blur(sigma)
      .extractChannel(0) // blur hands back 3 channels; keep one byte per pixel
      .raw()
      .toBuffer();
    if (blurred.length !== width * height) throw new Error("Could not prepare the mask");
    const feathered = featherCurve(new Uint8Array(blurred.buffer, blurred.byteOffset, blurred.length));
    const out = blendMasked(
      new Uint8Array(orig.buffer, orig.byteOffset, orig.length),
      new Uint8Array(gen.buffer, gen.byteOffset, gen.length),
      feathered,
      3
    );
    const jpeg = await sharp(Buffer.from(out.buffer, out.byteOffset, out.length), { raw: { width, height, channels: 3 } })
      .jpeg({ quality: 92, chromaSubsampling: "4:4:4" })
      .toBuffer();
    const url = await saveEditorFile(photo.collectionId, "editor-retouch", `${photo.id}-${mode}-${Date.now()}.jpg`, jpeg, "image/jpeg");
    return NextResponse.json({ url, width, height, credits: { used: credit.used, limit: credit.limit }, connected: true });
  } catch (e) {
    await refundCredit(user.id).catch(() => null);
    const credits = { used: Math.max(0, credit.used - 1), limit: credit.limit };
    if (e instanceof GeminiNotConnectedError) return NextResponse.json({ error: "AI is not connected", connected: false, credits }, { status: 503 });
    return NextResponse.json({ error: (e as Error).message || "AI retouch failed", connected: true, credits }, { status: 502 });
  }
}

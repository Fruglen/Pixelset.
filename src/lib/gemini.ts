// Server side Google Gemini helper. Owner's rule (Nov 18, 2026): every AI
// feature in the app goes through this one helper, keyed on GEMINI_API_KEY
// from the environment. The key is never sent to the browser and Gemini is
// never called from client code; API routes call these functions instead.
// When the key is absent the features show an honest "AI is not connected"
// state, exactly like the other env gated integrations (Instagram, Resend).

const API_BASE = "https://generativelanguage.googleapis.com/v1beta";

export function geminiConfigured(): boolean {
  return !!process.env.GEMINI_API_KEY;
}

export function geminiModel(): string {
  return process.env.GEMINI_MODEL || "gemini-3.8-flash";
}

export class GeminiNotConnectedError extends Error {
  constructor() {
    super("AI is not connected. Set GEMINI_API_KEY on the server to enable AI features.");
    this.name = "GeminiNotConnectedError";
  }
}

interface GeminiPart {
  text?: string;
  inline_data?: { mime_type: string; data: string };
}

async function generate(parts: GeminiPart[], opts: { json?: boolean; temperature?: number; maxTokens?: number }): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new GeminiNotConnectedError();
  const model = geminiModel();
  const res = await fetch(`${API_BASE}/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: {
        temperature: opts.temperature ?? 0.4,
        // Thinking-era models spend part of the output budget on reasoning,
        // so JSON calls get a floor of 1500 tokens to keep the document from
        // being truncated mid-object. Non-JSON calls keep the requested size.
        maxOutputTokens: opts.json ? Math.max(opts.maxTokens ?? 1024, 1500) : opts.maxTokens ?? 1024,
        ...(opts.json ? { responseMimeType: "application/json" } : {}),
      },
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Gemini request failed (${res.status})${detail ? `: ${detail.slice(0, 200)}` : ""}`);
  }
  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
  if (!text) throw new Error("Gemini returned an empty response");
  return text;
}

/** Plain text generation (writing assistant, copy help). */
export async function geminiText(prompt: string, opts: { temperature?: number; maxTokens?: number } = {}): Promise<string> {
  return generate([{ text: prompt }], opts);
}

/** JSON generation: asks Gemini for a JSON document and parses it. */
export async function geminiJson<T>(prompt: string, opts: { temperature?: number; maxTokens?: number } = {}): Promise<T> {
  const raw = await generate([{ text: prompt }], { ...opts, json: true });
  try {
    return JSON.parse(raw) as T;
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(raw.slice(start, end + 1)) as T;
    throw new Error("Gemini did not return valid JSON");
  }
}

export interface GeminiImage {
  mimeType: string; // e.g. image/jpeg
  dataBase64: string;
}

/** Vision generation over one or more images plus a text prompt. */
export async function geminiVision(
  prompt: string,
  images: GeminiImage[],
  opts: { temperature?: number; maxTokens?: number } = {}
): Promise<string> {
  const parts: GeminiPart[] = [{ text: prompt }];
  for (const img of images) parts.push({ inline_data: { mime_type: img.mimeType, data: img.dataBase64 } });
  return generate(parts, opts);
}

/** Vision generation that returns parsed JSON. */
export async function geminiVisionJson<T>(
  prompt: string,
  images: GeminiImage[],
  opts: { temperature?: number; maxTokens?: number } = {}
): Promise<T> {
  const parts: GeminiPart[] = [{ text: prompt }];
  for (const img of images) parts.push({ inline_data: { mime_type: img.mimeType, data: img.dataBase64 } });
  const raw = await generate(parts, { ...opts, json: true });
  try {
    return JSON.parse(raw) as T;
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(raw.slice(start, end + 1)) as T;
    const aStart = raw.indexOf("[");
    const aEnd = raw.lastIndexOf("]");
    if (aStart >= 0 && aEnd > aStart) return JSON.parse(raw.slice(aStart, aEnd + 1)) as T;
    throw new Error("Gemini did not return valid JSON");
  }
}

// ---------------------------------------------------------------------------
// Photo editor (Dec 11): segmentation masks and generative image edits.
// Same REST base and x-goog-api-key as above. Segmentation uses a Gemini 2.5
// model with thinking off (Google's recommended setup for box_2d + mask
// output); image edits use the Gemini image model. Both are env overridable.

export function geminiSegmentModel(): string {
  return process.env.GEMINI_SEGMENT_MODEL || "gemini-2.5-flash";
}

export function geminiImageModel(): string {
  return process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";
}

export interface GeminiSegment {
  box_2d: [number, number, number, number]; // y0, x0, y1, x1 on 0..1000
  mask: string; // data:image/png;base64,... probability map for the box
  label: string;
}

async function callModel(model: string, parts: GeminiPart[], generationConfig: Record<string, unknown>, timeoutMs: number) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new GeminiNotConnectedError();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`Gemini request failed (${res.status})${detail ? `: ${detail.slice(0, 200)}` : ""}`);
    }
    return (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string; inlineData?: { mimeType?: string; data?: string }; inline_data?: { mime_type?: string; data?: string } }[] } }[];
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Segmentation masks for what `prompt` describes, on one JPEG. */
export async function geminiSegment(imageJpeg: Buffer, prompt: string): Promise<GeminiSegment[]> {
  const data = await callModel(
    geminiSegmentModel(),
    [
      { inline_data: { mime_type: "image/jpeg", data: imageJpeg.toString("base64") } },
      {
        text:
          `Give the segmentation masks for ${prompt}. ` +
          'Output a JSON list of segmentation masks where each entry contains the 2D bounding box in the key "box_2d", ' +
          'the segmentation mask in key "mask", and the text label in the key "label". Use descriptive labels. ' +
          "If there is nothing like that in the picture, output an empty list.",
      },
    ],
    { temperature: 0.2, responseMimeType: "application/json", thinkingConfig: { thinkingBudget: 0 } },
    90_000
  );
  const raw = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const s = raw.indexOf("[");
    const e = raw.lastIndexOf("]");
    if (s < 0 || e <= s) throw new Error("Gemini did not return valid segmentation JSON");
    parsed = JSON.parse(raw.slice(s, e + 1));
  }
  const list = Array.isArray(parsed) ? parsed : Array.isArray((parsed as { masks?: unknown[] })?.masks) ? (parsed as { masks: unknown[] }).masks : [];
  const out: GeminiSegment[] = [];
  for (const item of list) {
    const o = item as { box_2d?: unknown; mask?: unknown; label?: unknown };
    if (!Array.isArray(o.box_2d) || o.box_2d.length !== 4 || typeof o.mask !== "string") continue;
    out.push({ box_2d: o.box_2d.map(Number) as GeminiSegment["box_2d"], mask: o.mask, label: String(o.label ?? "") });
  }
  return out;
}

/**
 * Generative edit of one picture. The mask (optional) is sent as a second
 * image where white marks the area to change. Returns the model's picture
 * (any size; the caller resizes and composites it), or null when the model
 * answered without a picture.
 */
export async function geminiImageEdit(imageJpeg: Buffer, maskPng: Buffer | null, prompt: string): Promise<Buffer | null> {
  const parts: GeminiPart[] = [{ text: prompt }, { inline_data: { mime_type: "image/jpeg", data: imageJpeg.toString("base64") } }];
  if (maskPng) {
    parts.push({ text: "The next image is a mask the same size as the photo: white marks the only area to change, black must stay exactly as it is." });
    parts.push({ inline_data: { mime_type: "image/png", data: maskPng.toString("base64") } });
  }
  const data = await callModel(geminiImageModel(), parts, { temperature: 0.4, responseModalities: ["TEXT", "IMAGE"] }, 180_000);
  for (const p of data.candidates?.[0]?.content?.parts ?? []) {
    const inline = p.inlineData?.data ?? p.inline_data?.data;
    if (inline) return Buffer.from(inline, "base64");
  }
  return null;
}

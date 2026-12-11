import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { getCurrentUser } from "@/lib/auth";
import { saveStoredBuffer } from "@/lib/storage";
import { attachmentAllowed, attachmentMime, extensionOf, formatBytes, MAX_MESSAGE_ATTACHMENT_BYTES } from "@/lib/inbox-attachments";

// M70: inbox attachments (contracts, PDFs, mood boards, raw files, documents,
// short videos...). Files are stored with the photographer's other uploads;
// the send route attaches them to the email (25 MB per message in total).
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No file received" }, { status: 400 });
  if (!attachmentAllowed(file.name)) {
    return NextResponse.json(
      { error: `Files of type .${extensionOf(file.name) || "?"} can't be attached. PDFs, images, raw files, documents, spreadsheets, audio, video and zip files are fine.` },
      { status: 400 }
    );
  }
  if (file.size > MAX_MESSAGE_ATTACHMENT_BYTES) {
    return NextResponse.json({ error: `That file is ${formatBytes(file.size)}; the limit is 25 MB per message.` }, { status: 400 });
  }
  if (file.size === 0) return NextResponse.json({ error: "That file is empty" }, { status: 400 });
  const ext = extensionOf(file.name);
  const safe = file.name.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 80) || `attachment.${ext}`;
  const stored = `${Date.now()}-${randomBytes(4).toString("hex")}-${safe}`;
  const mime = attachmentMime(file.name);
  const url = await saveStoredBuffer(`uploads/inbox/${user.id}/${stored}`, Buffer.from(await file.arrayBuffer()), mime);
  return NextResponse.json({ name: file.name, url, size: file.size, mime });
}

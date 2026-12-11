import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { sendStudioEmail } from "@/lib/studio-flow";
import { absoluteUrl, resendConnected, type MailAttachment } from "@/lib/mailer";
import { readStoredBytes } from "@/lib/storage";
import { attachmentLine, attachmentMime, checkAttachmentTotal, formatBytes, MAX_ATTACHMENTS_PER_MESSAGE, ownsAttachmentUrl } from "@/lib/inbox-attachments";

// Phase 5B: send an email from the Studio inbox (new message or reply). Goes
// through the shared mailer: delivered via Resend when connected, otherwise
// logged only, and the UI says which.
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("send_documents");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const body = await req.json();
  const to = typeof body.to === "string" ? body.to.trim().toLowerCase() : "";
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (!/.+@.+\..+/.test(to)) return NextResponse.json({ error: "Enter a valid recipient email" }, { status: 400 });
  if (!subject) return NextResponse.json({ error: "Add a subject" }, { status: 400 });
  if (!text) return NextResponse.json({ error: "Write a message" }, { status: 400 });

  // M70: files uploaded via /api/studio/messages/attachments go out as real
  // email attachments (25 MB per message in total) and stay on the inbox copy
  // as download links. Only files in this photographer's own inbox folder.
  const rawAtts: unknown[] = Array.isArray(body.attachments) ? body.attachments : [];
  const refs = rawAtts
    .filter((a): a is { name: string; url: string } => {
      if (!a || typeof a !== "object") return false;
      const o = a as Record<string, unknown>;
      return typeof o.name === "string" && typeof o.url === "string" && ownsAttachmentUrl(o.url, user.id);
    })
    .map((a) => ({ name: a.name.slice(0, 160), url: a.url }));
  if (refs.length > MAX_ATTACHMENTS_PER_MESSAGE) {
    return NextResponse.json({ error: `Attach up to ${MAX_ATTACHMENTS_PER_MESSAGE} files per message.` }, { status: 400 });
  }
  const files: { name: string; url: string; size: number; bytes: Buffer }[] = [];
  for (const r of refs) {
    const bytes = await readStoredBytes(r.url);
    if (!bytes) return NextResponse.json({ error: `"${r.name}" could not be found. Remove it and attach it again.` }, { status: 400 });
    files.push({ ...r, size: bytes.length, bytes });
  }
  const check = checkAttachmentTotal(files.map((f) => f.size));
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });

  const message = text.slice(0, 20000);
  const mailAttachments: MailAttachment[] = files.map((f) => ({ filename: f.name, content: f.bytes, contentType: attachmentMime(f.name) }));
  // The emailed text names the files (they arrive attached); the inbox copy keeps download links.
  const emailText = files.length ? `${message}\n\nAttached: ${files.map((f) => `${f.name} (${formatBytes(f.size)})`).join(", ")}` : message;
  const logBody = files.length ? `${message}\n\nAttachments:\n${files.map((f) => attachmentLine({ name: f.name, url: f.url, size: f.size })).join("\n")}` : message;
  const note = await sendStudioEmail(
    user.id,
    { email: to, name: typeof body.name === "string" ? body.name : "" },
    subject,
    emailText,
    files.length ? `Sent from inbox with ${files.length} attachment${files.length === 1 ? "" : "s"} (${formatBytes(check.total)})` : "Sent from inbox",
    { attachments: mailAttachments, logBody }
  );
  return NextResponse.json({
    ok: true,
    delivered: resendConnected() && note.startsWith("Delivered"),
    note,
    attachments: files.map((f) => ({ name: f.name, url: absoluteUrl(f.url), size: f.size })),
  });
}

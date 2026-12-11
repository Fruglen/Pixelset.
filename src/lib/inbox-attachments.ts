// M70: studio inbox attachments. Pure helpers shared by the upload, send and
// inbound routes and the inbox screen: allowed types, the 25 MB per message
// limit, and the "Attachment: name (size) - url" lines stored in message bodies.

export const MAX_MESSAGE_ATTACHMENT_BYTES = 25 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_MESSAGE = 10;

// Documents, images, raw files, audio, video and archives photographers send.
// HTML and SVG are left out on purpose: they could run script when opened from
// the app's own address.
const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
  tif: "image/tiff",
  tiff: "image/tiff",
  bmp: "image/bmp",
  avif: "image/avif",
  dng: "image/x-adobe-dng",
  cr2: "image/x-canon-cr2",
  cr3: "image/x-canon-cr3",
  nef: "image/x-nikon-nef",
  arw: "image/x-sony-arw",
  psd: "image/vnd.adobe.photoshop",
  ai: "application/postscript",
  eps: "application/postscript",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  pages: "application/x-iwork-pages-sffpages",
  numbers: "application/x-iwork-numbers-sffnumbers",
  key: "application/x-iwork-keynote-sffkey",
  rtf: "application/rtf",
  txt: "text/plain",
  csv: "text/csv",
  ics: "text/calendar",
  vcf: "text/vcard",
  zip: "application/zip",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  mp4: "video/mp4",
  mov: "video/quicktime",
  m4v: "video/x-m4v",
};

export const ATTACHMENT_EXTENSIONS = Object.keys(TYPES);

export function extensionOf(name: string): string {
  const m = name.toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : "";
}

export function attachmentAllowed(name: string): boolean {
  return extensionOf(name) in TYPES;
}

export function attachmentMime(name: string): string {
  return TYPES[extensionOf(name)] ?? "application/octet-stream";
}

/** Accept value for the file picker. */
export const ATTACHMENT_ACCEPT = ATTACHMENT_EXTENSIONS.map((e) => `.${e}`).join(",");

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

/** Check the files of one message against the count and the 25 MB total. */
export function checkAttachmentTotal(sizes: number[]): { ok: true; total: number } | { ok: false; total: number; error: string } {
  const total = sizes.reduce((s, n) => s + Math.max(0, n || 0), 0);
  if (sizes.length > MAX_ATTACHMENTS_PER_MESSAGE) {
    return { ok: false, total, error: `Attach up to ${MAX_ATTACHMENTS_PER_MESSAGE} files per message.` };
  }
  if (total > MAX_MESSAGE_ATTACHMENT_BYTES) {
    return {
      ok: false,
      total,
      error: `Attachments add up to ${formatBytes(total)}; the limit is 25 MB per message. Remove a file, or share large sets as a gallery instead.`,
    };
  }
  return { ok: true, total };
}

export interface AttachmentRef {
  name: string;
  url: string;
  size?: number;
}

/** One line in a stored message body. */
export function attachmentLine(a: AttachmentRef): string {
  const size = a.size ? ` (${formatBytes(a.size)})` : "";
  return `Attachment: ${a.name}${size} - ${a.url}`;
}

/** Split a stored message body into its text and its attachment lines. */
export function parseMessageBody(body: string): { text: string; attachments: { name: string; url: string; size: string }[] } {
  const attachments: { name: string; url: string; size: string }[] = [];
  const textLines: string[] = [];
  for (const line of (body || "").split("\n")) {
    const m = line.match(/^Attachment: (.+?) - (https?:\/\/\S+|\/\S+)$/);
    if (m) {
      const sized = m[1].match(/^(.*) \((\d+(?:\.\d+)? (?:B|KB|MB))\)$/);
      attachments.push({ name: sized ? sized[1] : m[1], size: sized ? sized[2] : "", url: m[2] });
    } else if (line.trim() !== "Attachments:") textLines.push(line);
  }
  return { text: textLines.join("\n").trim(), attachments };
}

/** True when a stored attachment URL belongs to this photographer's inbox folder. */
export function ownsAttachmentUrl(url: string, userId: string): boolean {
  if (url.includes("..")) return false;
  return url.startsWith(`/uploads/inbox/${userId}/`) || url.startsWith(`/media/uploads/inbox/${userId}/`);
}

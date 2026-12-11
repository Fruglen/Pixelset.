// Gallery build 2026-12-11 (G79, G80): personalised share emails for many
// collections at once, and the gallery-details CSV for an organiser.

export interface ShareDetails {
  galleryName: string;
  link: string;
  clientName: string;
  business: string;
  password: string; // empty = none or not readable
  pin: string;
  coverUrl: string; // absolute, empty = none
  note: string;
  expiryLabel: string;
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function bulkShareEmail(d: ShareDetails): { subject: string; text: string; html: string } {
  const hello = d.clientName ? `Hi ${d.clientName.split(/\s+/)[0]},` : "Hi,";
  const lines = [hello, "", `Your photos are ready. Open your gallery here:`, d.link];
  if (d.password) lines.push("", `Gallery password: ${d.password}`);
  if (d.pin) lines.push(`Download PIN: ${d.pin}`);
  if (d.expiryLabel) lines.push("", `The gallery is online until ${d.expiryLabel}.`);
  if (d.note.trim()) lines.push("", d.note.trim());
  lines.push("", d.business);
  const row = (k: string, v: string) => `<tr><td style="padding:4px 12px 4px 0;color:#555555;font-size:13px;">${k}</td><td style="padding:4px 0;font-family:monospace;font-size:15px;">${esc(v)}</td></tr>`;
  const html = `<div style="font-family:'Inter Tight','Helvetica Neue',Helvetica,Arial,sans-serif;color:#111111;line-height:1.6;max-width:560px;margin:0 auto;padding:24px;">
<p style="margin:0 0 16px;">${esc(hello)}</p>
<p style="margin:0 0 16px;">Your photos are ready.</p>
${d.coverUrl ? `<a href="${esc(d.link)}"><img src="${esc(d.coverUrl)}" alt="${esc(d.galleryName)}" style="display:block;width:100%;height:auto;border-radius:2px;margin:0 0 16px;"/></a>` : ""}
<p style="margin:0 0 6px;font-size:18px;">${esc(d.galleryName)}</p>
<p style="margin:16px 0;"><a href="${esc(d.link)}" style="display:inline-block;background:#111111;color:#fff;text-decoration:none;padding:12px 22px;border-radius:2px;font-weight:700;font-size:14px;">Open your gallery</a></p>
${d.password || d.pin ? `<table style="margin:0 0 16px;border-collapse:collapse;">${d.password ? row("Gallery password", d.password) : ""}${d.pin ? row("Download PIN", d.pin) : ""}</table>` : ""}
${d.expiryLabel ? `<p style="margin:0 0 16px;font-size:13px;color:#555;">The gallery is online until ${esc(d.expiryLabel)}.</p>` : ""}
${d.note.trim() ? `<p style="margin:0 0 16px;">${esc(d.note.trim()).replace(/\n/g, "<br/>")}</p>` : ""}
<p style="margin:0;">${esc(d.business)}</p></div>`;
  return { subject: `Your gallery is ready: ${d.galleryName}`, text: lines.join("\n"), html };
}

/** One CSV cell. Values that a spreadsheet would run as a formula are neutralised. */
export function csvCell(v: unknown): string {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export interface DetailsRow {
  name: string;
  link: string;
  status: string;
  eventDate: string;
  expires: string;
  password: string;
  pin: string;
  client: string;
  clientEmail: string;
  tags: string;
  photos: number;
}

export function galleryDetailsCsv(rows: DetailsRow[]): string {
  const head = ["Collection", "Link", "Status", "Event date", "Expires", "Password", "Download PIN", "Client", "Client email", "Tags", "Photos"];
  const lines = [head.join(",")];
  for (const r of rows) lines.push([r.name, r.link, r.status, r.eventDate, r.expires, r.password, r.pin, r.client, r.clientEmail, r.tags, r.photos].map(csvCell).join(","));
  return lines.join("\n") + "\n";
}

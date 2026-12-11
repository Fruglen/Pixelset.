import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import {
  analyzeCsv,
  buildContacts,
  importNoteText,
  mergeContact,
  planImport,
  presetById,
  sanitizeMapping,
  type DedupeMode,
} from "@/lib/contact-import";

// M66: import contacts from a CSV. The contacts page parses the file in the
// browser to detect the source (Dubsado, HoneyBook, 17hats, Studio Ninja, Táve,
// Sprout Studio, Google Contacts, Outlook or a plain spreadsheet) and lets the
// photographer adjust the column mapping; this route re-parses the same text,
// applies that mapping and dedupes by email. Body:
//   { csv, mapping?: ContactField[], presetId?, mode?: "update" | "skip" }
// Without a mapping the columns are mapped automatically (older callers).
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const csv = typeof body.csv === "string" ? body.csv : "";
  if (!csv.trim()) return NextResponse.json({ error: "Paste or upload a CSV first" }, { status: 400 });
  if (csv.length > 10 * 1024 * 1024) return NextResponse.json({ error: "That file is over 10 MB. Split it into smaller files." }, { status: 400 });

  const presetId = typeof body.presetId === "string" ? body.presetId : undefined;
  const analysis = analyzeCsv(csv, presetId);
  if (!analysis.rows.length) return NextResponse.json({ error: "No contact rows found under the header row" }, { status: 400 });
  const mapping = sanitizeMapping(body.mapping, analysis.headers.length) ?? analysis.mapping;
  if (!mapping.some((f) => f === "email" || f === "name" || f === "firstName" || f === "lastName")) {
    return NextResponse.json({ error: "Map at least one column to a name or email" }, { status: 400 });
  }
  const mode: DedupeMode = body.mode === "update" ? "update" : "skip";
  const preset = presetById(analysis.preset.id);

  const rows = buildContacts(analysis, mapping);
  const existing = await db.contact.findMany({
    where: { userId: user.id },
    select: { id: true, name: true, email: true, phone: true, address: true, company: true, tags: true },
  });
  const byId = new Map(existing.map((c) => [c.id, c]));
  const plan = planImport(rows, existing, mode);

  let added = 0;
  let updated = 0;
  let skipped = 0;
  const results: { line: number; name: string; email: string; outcome: "added" | "updated" | "skipped"; reason: string }[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const d = plan[i];
    const warn = r.warnings.join("; ");
    try {
      if (d.action === "skip") {
        skipped++;
        results.push({ line: r.line, name: r.name, email: r.email, outcome: "skipped", reason: d.reason });
        continue;
      }
      const note = importNoteText(r, preset.label);
      if (d.action === "update" && d.existingId) {
        const current = byId.get(d.existingId)!;
        const patch = mergeContact(current, r);
        const hasNote = note
          ? Boolean(await db.contactNote.findFirst({ where: { contactId: current.id, body: note }, select: { id: true } }))
          : true;
        if (!Object.keys(patch).length && hasNote) {
          skipped++;
          results.push({ line: r.line, name: r.name, email: r.email, outcome: "skipped", reason: "Matched an existing contact; nothing new to add" });
          continue;
        }
        if (Object.keys(patch).length) await db.contact.update({ where: { id: current.id }, data: patch });
        if (!hasNote) await db.contactNote.create({ data: { contactId: current.id, body: note } });
        updated++;
        const changed = [...Object.keys(patch), ...(hasNote ? [] : ["notes"])].join(", ");
        results.push({ line: r.line, name: r.name || current.name, email: r.email, outcome: "updated", reason: [`Updated ${changed}`, warn].filter(Boolean).join("; ") });
        continue;
      }
      const contact = await db.contact.create({
        data: {
          userId: user.id,
          name: r.name || r.email,
          email: r.email,
          phone: r.phone,
          address: r.address,
          company: r.company,
          tags: r.tags.join(", "),
          source: "IMPORT",
          ...(r.createdAt ? { createdAt: r.createdAt } : {}),
        },
      });
      if (note) await db.contactNote.create({ data: { contactId: contact.id, body: note } });
      added++;
      results.push({ line: r.line, name: contact.name, email: r.email, outcome: "added", reason: warn });
    } catch (e) {
      skipped++;
      results.push({ line: r.line, name: r.name, email: r.email, outcome: "skipped", reason: `Could not save: ${e instanceof Error ? e.message.slice(0, 120) : "error"}` });
    }
  }

  return NextResponse.json({
    added,
    updated,
    skipped,
    imported: added, // older callers read imported / skipped
    preset: preset.label,
    truncated: analysis.truncated,
    results,
  });
}

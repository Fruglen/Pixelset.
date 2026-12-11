import { labInfo } from "./catalog";
import { addressText, missingAddressFields } from "./plan";
import type { LabAccount, LabAdapter, LabId, LabJob, SubmitResult } from "./types";

// Store build (labs builder), Dec 11: "Send orders by email" for labs with no
// public order API (ProDPI, Miller's, Mpix, Fujifilm, Fujifilm Canada, Loxley
// Colour, Atkins). The order sheet, with a link to each full-size print file,
// is emailed to the order address the photographer typed in on the Lab
// connections screen. Pixora never fills in a lab's address itself.

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function emailOrderSheet(job: LabJob, account: LabAccount, labName: string) {
  const subject = `${job.reprint ? "Reprint order" : "Print order"} ${job.orderNumber} from ${job.studioName || "a Pixora studio"}`;
  const lines: string[] = [];
  lines.push(`Hello ${labName},`);
  lines.push("");
  lines.push(`Please print and ship the order below${job.reprint ? " (a reprint of an earlier order)" : ""}.`);
  lines.push("");
  lines.push(`Order: ${job.orderNumber}`);
  lines.push(`Studio: ${job.studioName}${job.studioEmail ? ` (${job.studioEmail})` : ""}`);
  if (account.accountNumber) lines.push(`Our account number with you: ${account.accountNumber}`);
  lines.push(`Billing: our own account with you${job.atCost ? " (studio's own order)" : ""}`);
  lines.push("");
  lines.push("Ship to:");
  lines.push(addressText(job.shipTo));
  if (job.shipTo.phone) lines.push(`Phone: ${job.shipTo.phone}`);
  lines.push("");
  lines.push("Items:");
  job.items.forEach((i, n) => {
    const opts = [i.size, i.frame, i.sku ? `your code ${i.sku}` : "", i.colorCorrect ? "colour correction requested" : "no colour correction"].filter(Boolean).join(", ");
    lines.push(`${n + 1}. ${i.quantity} x ${i.product}${opts ? ` (${opts})` : ""}`);
    lines.push(`   File: ${i.filename || "print file"}`);
    lines.push(`   Full-size file: ${i.fileUrl}`);
  });
  lines.push("");
  if (job.whiteLabel) {
    lines.push("Packaging: please ship white label, with our studio name only, no lab branding and no prices in the box.");
    lines.push("");
  }
  if (job.items.some((i) => i.colorCorrect)) {
    lines.push("Colour correction: requested on the items marked above.");
    lines.push("");
  }
  if (job.note) {
    lines.push(`Note: ${job.note}`);
    lines.push("");
  }
  lines.push("The file links stay open for 30 days. Please reply to this studio to confirm the order and send tracking.");
  lines.push("");
  lines.push(job.studioName);

  const csv = [
    ["order", "line", "product", "size", "frame", "quantity", "lab_code", "colour_correction", "filename", "file_url"].join(","),
    ...job.items.map((i, n) =>
      [job.orderNumber, n + 1, i.product, i.size, i.frame, i.quantity, i.sku, i.colorCorrect ? "yes" : "no", i.filename, i.fileUrl].map(csvCell).join(",")
    ),
  ].join("\n");
  return { subject, text: lines.join("\n"), csv };
}

export function validEmail(v: string | undefined): boolean {
  return Boolean(v && /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(v.trim()));
}

export function emailAdapter(id: LabId): LabAdapter {
  const info = labInfo(id);
  return {
    info,
    ready(account) {
      if (!validEmail(account?.orderEmail)) return { ok: false, note: `Needs the order email address you use with ${info.name}` };
      return { ok: true, note: `Orders go by email to ${account!.orderEmail}` };
    },
    async submit(job, account, deps): Promise<SubmitResult> {
      const to = (account.orderEmail ?? "").trim();
      if (!validEmail(to)) return { sent: false, detail: `Needs the order email address you use with ${info.name} (Store settings, Lab connections)` };
      const missing = missingAddressFields(job.shipTo);
      if (missing.length) return { sent: false, detail: `The ship-to address is missing: ${missing.join(", ")}. Edit the lab order and fill it in.` };
      const sheet = emailOrderSheet(job, account, info.name);
      const mail = await deps.sendMail({
        userId: deps.userId,
        to,
        subject: sheet.subject,
        text: sheet.text,
        attachments: [{ filename: `${job.orderNumber}-order-sheet.csv`, content: Buffer.from(sheet.csv, "utf8"), contentType: "text/csv" }],
      });
      if (mail.sent) return { sent: true, labReference: "", response: mail.id ? `Email id ${mail.id}` : "Emailed", detail: `Order sheet emailed to ${to}` };
      if (mail.error) return { sent: false, retryable: true, detail: `The order email to ${to} failed: ${mail.error}` };
      return { sent: false, detail: "Email isn't set up for this account yet, so the order sheet could not be emailed (RESEND_API_KEY and a sender address are needed)." };
    },
  };
}

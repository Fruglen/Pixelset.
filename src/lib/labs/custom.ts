import { sendMail, deliveryNote } from "../mailer";
import { clip, type LabJob, type LabProvider, type LabSubmitResult } from "./types";

// Two ways to work with ANY lab that has no built-in connection:
//  - "custom": the whole order is posted as JSON to the lab's (or your own
//    print system's) web address, signed with LAB_API_KEY.
//  - "email": the lab gets an order sheet by email with a link to every
//    full-size file, the sizes, quantities, options and the delivery address.

function sheet(job: LabJob): string {
  const a = job.recipient;
  return [
    `Order ${job.reference}${job.reprint ? " (REPRINT)" : ""} from ${job.studioName}`,
    "",
    `Send to (${job.shipTo === "studio" ? "the studio" : "the client"}):`,
    [a.name, a.line1, a.line2, [a.city, a.region, a.postal].filter(Boolean).join(", "), a.country, a.phone].filter(Boolean).join("\n"),
    "",
    `Delivery speed: ${job.speed}`,
    `Colour correction: ${job.colorCorrection ? "YES, please colour-correct" : "no, print as sent"}`,
    `Packaging: ${job.packaging ? `gift packaging (${job.packaging})` : "standard, no lab branding or prices in the box"}`,
    "",
    "Items:",
    ...job.items.map((i, n) => `${n + 1}. ${i.quantity} x ${i.name}, ${i.size}${i.frame ? `, frame: ${i.frame}` : ""}${i.sku ? ` [${i.sku}]` : ""}${Object.keys(i.options).length ? ` ${JSON.stringify(i.options)}` : ""}, crop: ${i.crop}\n   File: ${i.imageUrl}`),
  ].join("\n");
}

export const customProvider: LabProvider = {
  id: "custom",
  name: "Your lab's order address",
  regions: "Any lab or print system that accepts orders at a web address",
  countries: [],
  keys: ["LAB_API_KEY"],
  needsEndpoint: true,
  colorCorrection: "yes",
  packaging: [{ id: "boutique", label: "Gift packaging" }],
  mode() {
    return process.env.LAB_API_KEY ? "live" : null;
  },
  missing(store) {
    return [...(process.env.LAB_API_KEY ? [] : ["LAB_API_KEY"]), ...(store.labEndpoint ? [] : ["the lab's order address (Store settings)"])];
  },
  async submit(job: LabJob, store): Promise<LabSubmitResult> {
    if (!/^https:\/\//i.test(store.labEndpoint)) return { ok: false, detail: "The lab's order address must start with https://" };
    const res = await fetch(store.labEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.LAB_API_KEY}`, "X-Lab-Account": store.labEmail, "Idempotency-Key": `pixora-${job.labOrderId}` },
      body: JSON.stringify(job),
    });
    const text = clip(await res.text());
    if (!res.ok) return { ok: false, detail: `The lab's address answered ${res.status}: ${clip(text, 300)}`, raw: text };
    let reference = "";
    try {
      const p = JSON.parse(text);
      reference = String(p.id ?? p.orderId ?? p.reference ?? "");
    } catch {
      /* not JSON */
    }
    return { ok: true, status: "SENT", reference, detail: `Sent to the lab (${res.status})`, raw: text };
  },
};

export const emailProvider: LabProvider = {
  id: "email",
  name: "Order sheet by email",
  regions: "Any lab that takes orders by email",
  countries: [],
  keys: [],
  needsEmail: true,
  colorCorrection: "yes",
  packaging: [{ id: "boutique", label: "Gift packaging" }],
  mode() {
    return "live";
  },
  missing(store) {
    return /.+@.+\..+/.test(store.labEmail) ? [] : ["the lab's email address (Store settings)"];
  },
  async submit(job: LabJob, store): Promise<LabSubmitResult> {
    const mail = await sendMail({ userId: store.userId, to: store.labEmail, subject: `Print order ${job.reference}${job.reprint ? " (reprint)" : ""}, ${job.studioName}`, text: sheet(job) });
    if (!mail.sent) return { ok: false, detail: `The order sheet could not be emailed to the lab (${deliveryNote(mail)}). Connect email sending, then send again.` };
    return { ok: true, status: "SENT", detail: `Order sheet emailed to ${store.labEmail}. This lab does not report progress by itself, so mark it shipped here when it tells you.` };
  },
};

export { sheet as labOrderSheet };

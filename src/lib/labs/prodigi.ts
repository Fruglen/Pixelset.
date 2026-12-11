import { clip, mapSpeed, type LabJob, type LabProvider, type LabStatusUpdate, type LabSubmitResult } from "./types";

// Prodigi: a print network with labs in the UK, EU, US, Canada and
// Australia, so one account covers clients almost anywhere. Orders go to its
// order endpoint (POST /v4.0/Orders, X-API-Key). Status comes back to our
// callback address, and "Check with the lab" reads the order again.
// Keys: PRODIGI_API_KEY. PRODIGI_ENV=live sends real orders; anything else
// uses Prodigi's sandbox where nothing is printed or billed.

export function prodigiBase(): string {
  if (process.env.PRODIGI_API_BASE) return process.env.PRODIGI_API_BASE.replace(/\/+$/, "");
  return process.env.PRODIGI_ENV === "live" ? "https://api.prodigi.com" : "https://api.sandbox.prodigi.com";
}

async function prodigi(path: string, body?: unknown) {
  const res = await fetch(`${prodigiBase()}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "X-API-Key": process.env.PRODIGI_API_KEY as string, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    /* keep text */
  }
  return { ok: res.ok, status: res.status, json, text };
}

/** Read a Prodigi order object (from a create answer, a read, or a callback) into our status. */
export function readProdigiOrder(order: Record<string, unknown> | undefined): LabStatusUpdate | null {
  if (!order) return null;
  const stage = String((order.status as { stage?: string } | undefined)?.stage ?? "");
  const details = ((order.status as { details?: Record<string, string> } | undefined)?.details ?? {}) as Record<string, string>;
  const issues = ((order.status as { issues?: { description?: string }[] } | undefined)?.issues ?? []).map((i) => i.description).filter(Boolean).join("; ");
  const shipments = (order.shipments as { carrier?: { name?: string }; tracking?: { number?: string; url?: string }; status?: string }[] | undefined) ?? [];
  const shipped = shipments.find((s) => s.tracking?.number || s.status === "Shipped");
  const charges = (order.charges as { totalCost?: { amount?: string } }[] | undefined) ?? [];
  const costCents = Math.round(charges.reduce((s, c) => s + Number(c.totalCost?.amount ?? 0), 0) * 100) || undefined;
  let status = "SENT";
  if (stage === "Cancelled") status = "CANCELLED";
  else if (stage === "Complete") status = "SHIPPED";
  else if (shipped || details.shipping === "Complete") status = "SHIPPED";
  else if (details.inProduction === "InProgress" || details.inProduction === "Complete") status = "IN_PRODUCTION";
  if (issues && status !== "SHIPPED" && status !== "CANCELLED" && Object.values(details).includes("Error")) status = "REJECTED";
  return {
    status,
    note: issues ? clip(`Prodigi reported: ${issues}`, 400) : "",
    reference: typeof order.id === "string" ? order.id : undefined,
    carrier: shipped?.carrier?.name ?? "",
    trackingNumber: shipped?.tracking?.number ?? "",
    trackingUrl: shipped?.tracking?.url ?? "",
    costCents,
  };
}

export const prodigiProvider: LabProvider = {
  id: "prodigi",
  name: "Prodigi",
  regions: "Prints in the UK, Europe, the US, Canada and Australia; ships worldwide",
  countries: [],
  keys: ["PRODIGI_API_KEY"],
  colorCorrection: "no",
  packaging: [],
  mode() {
    if (!process.env.PRODIGI_API_KEY) return null;
    return process.env.PRODIGI_ENV === "live" ? "live" : "test";
  },
  missing() {
    return process.env.PRODIGI_API_KEY ? [] : ["PRODIGI_API_KEY"];
  },
  async submit(job: LabJob): Promise<LabSubmitResult> {
    const unmapped = job.items.find((i) => !i.sku && !process.env.PRODIGI_DEFAULT_SKU);
    if (unmapped) return { ok: false, detail: `"${unmapped.name}" has no Prodigi product code set. Open the product in your price sheet and add its lab code, then send again.` };
    const a = job.recipient;
    const body = {
      merchantReference: job.reference,
      idempotencyKey: `pixora-${job.labOrderId}`,
      shippingMethod: mapSpeed(job.speed, { economy: "Budget", expedited: "Standard", express: "Express" }),
      callbackUrl: job.callbackUrl || undefined,
      recipient: {
        name: a.name,
        email: a.email || undefined,
        phoneNumber: a.phone || undefined,
        address: { line1: a.line1, line2: a.line2 || undefined, postalOrZipCode: a.postal, countryCode: a.country || "US", townOrCity: a.city, stateOrCounty: a.region || undefined },
      },
      items: job.items.map((i, n) => ({
        merchantReference: `${job.reference}-${n + 1}`,
        sku: i.sku || process.env.PRODIGI_DEFAULT_SKU,
        copies: i.quantity,
        sizing: i.crop === "fit" ? "fitPrintArea" : "fillPrintArea",
        attributes: Object.keys(i.options).length ? i.options : undefined,
        assets: [{ printArea: "default", url: i.imageUrl }],
      })),
      metadata: { labOrderId: job.labOrderId, orderId: job.orderId },
    };
    const r = await prodigi("/v4.0/Orders", body);
    if (!r.ok) return { ok: false, detail: clip(`Prodigi answered ${r.status}: ${r.text}`, 600), raw: r.text };
    const read = readProdigiOrder(r.json.order as Record<string, unknown> | undefined);
    return {
      ok: true,
      reference: read?.reference ?? "",
      status: read?.status === "REJECTED" ? "REJECTED" : "SENT",
      costCents: read?.costCents,
      detail: `Sent to Prodigi${prodigiProvider.mode() === "test" ? " (sandbox, nothing is printed)" : ""}${job.colorCorrection ? ". Prodigi has no colour correction service, so photos print as sent" : ""}${job.packaging ? ". Prodigi ships in plain unbranded packaging; gift packaging is not offered" : ""}`,
      raw: r.text,
    };
  },
  async refresh(reference: string) {
    const r = await prodigi(`/v4.0/Orders/${encodeURIComponent(reference)}`);
    if (!r.ok) return null;
    return readProdigiOrder(r.json.order as Record<string, unknown> | undefined);
  },
};

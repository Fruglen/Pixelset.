import { labInfo } from "./catalog";
import { missingAddressFields } from "./plan";
import type { LabAccount, LabAdapter, LabJob, SubmitResult } from "./types";

// Store build (labs builder), Dec 11: Prodigi connector (moved here from
// src/lib/lab.ts and extended), following Prodigi's official v4 docs:
//   https://www.prodigi.com/print-api/docs/v4/
//   https://www.prodigi.com/faq/packaging
// - Sandbox https://api.sandbox.prodigi.com (not fulfilled, not charged),
//   live https://api.prodigi.com. Header X-API-Key.
// - POST /v4.0/Orders with merchantReference, shippingMethod (Budget,
//   Standard, StandardPlus, Express, Overnight), recipient {name, email,
//   address {line1, line2, postalOrZipCode, countryCode, townOrCity,
//   stateOrCounty}}, items [{merchantReference, sku, copies, sizing,
//   assets [{printArea, url}]}], idempotencyKey, branding.
// - Packaging: Prodigi ships with no Prodigi branding or prices. Branded
//   inserts go in "branding" (flyer, postcard, packing slip, stickers), each
//   with a public url.
// - No colour correction option is documented ("attributes" are product
//   options such as frame colour), so none is sent.

export const PRODIGI_SANDBOX = "https://api.sandbox.prodigi.com";
export const PRODIGI_LIVE = "https://api.prodigi.com";
export const PRODIGI_SHIPPING = ["Budget", "Standard", "StandardPlus", "Express", "Overnight"] as const;

/** The photographer's own key first; the platform's PRODIGI_API_KEY (PRODIGI_ENV=live for live) otherwise. */
export function prodigiAccount(account: LabAccount | undefined): LabAccount | undefined {
  if (account?.apiKey) return account;
  if (process.env.PRODIGI_API_KEY) return { ...(account ?? {}), apiKey: process.env.PRODIGI_API_KEY, mode: process.env.PRODIGI_ENV === "live" ? "live" : "test" };
  return account;
}

export function prodigiBody(job: LabJob, account: LabAccount) {
  const a = job.shipTo;
  const body: Record<string, unknown> = {
    merchantReference: job.orderNumber,
    shippingMethod: (PRODIGI_SHIPPING as readonly string[]).includes(account.shipping ?? "") ? account.shipping : "Budget",
    idempotencyKey: `pixora-${job.labOrderId}`,
    recipient: {
      name: a.name,
      ...(a.email ? { email: a.email } : {}),
      ...(a.phone ? { phoneNumber: a.phone } : {}),
      address: {
        line1: a.line1,
        line2: a.line2,
        townOrCity: a.city,
        stateOrCounty: a.state,
        postalOrZipCode: a.zip,
        countryCode: (a.country || "US").toUpperCase(),
      },
    },
    items: job.items.map((i) => ({
      merchantReference: i.itemId,
      sku: i.sku || process.env.PRODIGI_DEFAULT_SKU || "",
      copies: i.quantity,
      sizing: "fillPrintArea",
      assets: [{ printArea: "default", url: i.fileUrl }],
    })),
  };
  if (job.whiteLabel && account.insertUrl && account.insertUrl.startsWith("https://")) {
    body.branding = { flyer: { url: account.insertUrl } };
  }
  return body;
}

export const prodigi: LabAdapter = {
  info: labInfo("prodigi"),
  ready(raw) {
    const account = prodigiAccount(raw);
    if (!account?.apiKey) return { ok: false, note: "Needs your Prodigi API key" };
    const own = Boolean(raw?.apiKey);
    return {
      ok: true,
      note: `${account.mode === "live" ? "Connected (live orders)" : "Connected (sandbox, nothing is printed or charged)"}${own ? "" : " through the platform key"}`,
    };
  },
  async submit(job, raw, deps): Promise<SubmitResult> {
    const account = prodigiAccount(raw);
    if (!account?.apiKey) return { sent: false, detail: "Needs your Prodigi API key (Store settings, Lab connections)" };
    const missing = missingAddressFields(job.shipTo);
    if (missing.length) return { sent: false, detail: `The ship-to address is missing: ${missing.join(", ")}. Edit the lab order and fill it in.` };
    const body = prodigiBody(job, account);
    const noSku = (body.items as { sku: string }[]).map((x, idx) => (x.sku ? "" : job.items[idx].product)).filter(Boolean);
    if (noSku.length) return { sent: false, detail: `No Prodigi SKU for ${Array.from(new Set(noSku)).join(", ")}. Add it on the price sheet (Lab product codes).` };
    const base = account.mode === "live" ? PRODIGI_LIVE : PRODIGI_SANDBOX;
    try {
      const res = await deps.fetch(`${base}/v4.0/Orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-API-Key": account.apiKey },
        body: JSON.stringify(body),
      });
      const text = (await res.text()).slice(0, 2000);
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) return { sent: false, detail: `Prodigi refused the API key (${res.status}). Check it in Store settings, Lab connections.`, response: text };
        return { sent: false, retryable: res.status === 429 || res.status >= 500, detail: `Prodigi answered ${res.status}: ${text.slice(0, 400)}`, response: text };
      }
      let ref = "";
      try {
        const parsed = JSON.parse(text);
        ref = String(parsed.order?.id ?? parsed.id ?? "");
      } catch {
        // keep the raw acknowledgement only
      }
      return {
        sent: true,
        labReference: ref,
        response: text,
        detail: `Accepted by Prodigi${account.mode === "live" ? "" : " (sandbox, nothing is printed)"}${ref ? `, order ${ref}` : ""}`,
      };
    } catch (e) {
      return { sent: false, retryable: true, detail: `Prodigi could not be reached: ${e instanceof Error ? e.message : String(e)}` };
    }
  },
};

import { labInfo } from "./catalog";
import { missingAddressFields, sizeKey } from "./plan";
import type { LabAccount, LabAdapter, LabDeps, LabJob, LabJobItem, SubmitResult } from "./types";

// Store build (labs builder), Dec 11: WHCC connector, written against WHCC's
// official developer docs (current "WHCC API", not the legacy Order Submit API):
//   https://www.whcc.com/developer/docs/quick-start/
//   https://www.whcc.com/developer/docs/api/shipping/
//   https://www.whcc.com/developer/docs/faq/
// - Test base https://apis-stage.whcc.com/api (nothing produced or billed),
//   live base https://apis.whcc.com/api.
// - Headers: Authorization: Bearer <API key>, WHCC-API-Version: 2026-10,
//   Content-Type: application/json; Idempotency-Key on submit only.
// - Flow: GET /v1/catalog/products/{ref} (configuration.fields[]: field,
//   values[].id, default) -> POST /v1/commerce/configured-products (202 +
//   actions.poll) -> poll until every item is ready/failed -> POST
//   /v1/commerce/submissions/calculate (validation.isValidForSubmit,
//   options.packaging[]) -> POST /v1/commerce/submissions (202, id).
// - Packaging: drop ship orders are always unbranded (FAQ). Premium packaging
//   is shipping.packaging (pkg_* ids), the return address on the label is
//   shipping.returnAddress (US only, drop ship only).
// - No colour correction option is documented, so none is sent.
// The photographer makes the API key under "API access" on WHCC's Connected
// Accounts page (test keys straight away, live keys after WHCC's review).

export const WHCC_API_VERSION = "2026-10";
export const WHCC_TEST_BASE = "https://apis-stage.whcc.com/api";
export const WHCC_LIVE_BASE = "https://apis.whcc.com/api";
export const WHCC_PACKAGING = [
  { id: "pkg_brown", label: "Brown with cream" },
  { id: "pkg_charcoal", label: "Charcoal" },
  { id: "pkg_kraft_cream", label: "Kraft with cream" },
  { id: "pkg_kraft_black", label: "Kraft with black" },
  { id: "pkg_charcoal_black", label: "Charcoal with black" },
  { id: "pkg_charcoal_red", label: "Charcoal with red" },
  { id: "pkg_kraft_red", label: "Kraft with red" },
] as const;
export const WHCC_PRIORITIES = [
  { id: "dropship_lowest_cost", label: "Lowest cost" },
  { id: "dropship_expedited", label: "Expedited" },
  { id: "dropship_one_day_standard", label: "One day, standard" },
  { id: "dropship_one_day_priority", label: "One day, priority" },
] as const;

export function whccBase(account: Pick<LabAccount, "mode">): string {
  return account.mode === "live" ? WHCC_LIVE_BASE : WHCC_TEST_BASE;
}

export function whccHeaders(apiKey: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    Authorization: `Bearer ${apiKey}`,
    "WHCC-API-Version": WHCC_API_VERSION,
    "Content-Type": "application/json",
    ...extra,
  };
}

/** Product.labSku for WHCC: the product ref, optionally with fixed options, e.g. "framed-print?frame=black". */
export function parseWhccSku(sku: string): { ref: string; fixed: Record<string, string> } {
  const [ref, query = ""] = sku.trim().split("?");
  const fixed: Record<string, string> = {};
  for (const part of query.split("&")) {
    if (!part) continue;
    const [k, v = ""] = part.split("=");
    if (k) fixed[decodeURIComponent(k.trim())] = decodeURIComponent(v.trim());
  }
  return { ref: ref.trim(), fixed };
}

export interface WhccField {
  field: string;
  name?: string;
  required?: boolean;
  kind?: string;
  values?: { id: string; name?: string; label?: string }[];
  default?: unknown;
}

/**
 * Build a configured product's selections from the catalog fields: options
 * fixed on the lab code first, the size matched from the item's size name,
 * quantity from the order, every other field at WHCC's default. A required
 * field with no default and no match is reported, never guessed.
 */
export function whccSelections(fields: WhccField[], item: Pick<LabJobItem, "size" | "quantity" | "product">, fixed: Record<string, string> = {}) {
  const selections: Record<string, unknown> = {};
  const problems: string[] = [];
  for (const f of fields) {
    if (!f || typeof f.field !== "string") continue;
    if (f.field in fixed) {
      selections[f.field] = fixed[f.field];
      continue;
    }
    if (f.field === "quantity") continue;
    if (f.field === "size" && Array.isArray(f.values) && f.values.length > 0) {
      const want = sizeKey(item.size);
      const hit =
        f.values.find((v) => sizeKey(v.id) === want || sizeKey(v.name ?? v.label ?? "") === want) ??
        [...f.values]
          .sort((a, b) => b.id.length - a.id.length)
          .find((v) => want.includes(sizeKey(v.id)) || (v.name && want.includes(sizeKey(v.name))));
      if (hit) {
        selections.size = hit.id;
        continue;
      }
      problems.push(`WHCC has no size matching "${item.size}" for ${item.product}. Sizes offered: ${f.values.map((v) => v.id).join(", ")}`);
      continue;
    }
    if (f.default !== undefined && f.default !== null && f.default !== "") {
      selections[f.field] = f.default;
      continue;
    }
    if (f.required) problems.push(`WHCC needs a choice for "${f.name || f.field}" on ${item.product}; add it to the lab code, e.g. ?${f.field}=…`);
  }
  selections.quantity = Math.max(1, Math.min(10000, Math.round(item.quantity)));
  return { selections, problems };
}

/** The submission's shipping block, packaging and return address mapped from white label packaging. */
export function whccShipping(job: Pick<LabJob, "shipTo" | "whiteLabel">, account: LabAccount) {
  const a = job.shipTo;
  const address: Record<string, string> = {
    name: a.name,
    addr1: a.line1,
    city: a.city,
    state: a.state,
    zip: a.zip,
    country: (a.country || "US").toUpperCase(),
  };
  if (a.line2) address.addr2 = a.line2;
  if (a.email) address.email = a.email;
  if (a.phone) address.phone = a.phone;
  const shipping: Record<string, unknown> = {
    type: "dropship",
    priority: account.shipping && account.shipping.startsWith("dropship_") ? account.shipping : "dropship_lowest_cost",
    address,
  };
  if (job.whiteLabel) {
    if (account.packagingId && WHCC_PACKAGING.some((p) => p.id === account.packagingId)) shipping.packaging = account.packagingId;
    const r = account.returnAddress;
    if (r && r.name && r.addr1 && r.city && r.state && r.zip) {
      const ret: Record<string, string> = { name: r.name, addr1: r.addr1, city: r.city, state: r.state, zip: r.zip, country: "US" };
      if (r.addr2) ret.addr2 = r.addr2;
      const digits = (r.phone ?? "").replace(/\D/g, "");
      if (digits.length === 10) ret.phone = digits;
      shipping.returnAddress = ret;
    }
  }
  return shipping;
}

function short(text: string): string {
  return text.replace(/\s+/g, " ").slice(0, 600);
}

async function call(deps: LabDeps, url: string, init: RequestInit): Promise<{ status: number; json: Record<string, unknown>; text: string }> {
  let res: Response;
  let text = "";
  try {
    res = await deps.fetch(url, init);
    text = await res.text();
  } catch (e) {
    return { status: 0, json: {}, text: `WHCC could not be reached: ${e instanceof Error ? e.message : String(e)}` };
  }
  let json: Record<string, unknown> = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = {};
  }
  return { status: res.status, json, text };
}

function failure(step: string, status: number, text: string): SubmitResult {
  if (status === 401 || status === 403) {
    return { sent: false, detail: `WHCC refused the API key (${status}) at ${step}. Check the key and test/live choice in Store settings, Lab connections.`, response: short(text) };
  }
  const retryable = status === 429 || status >= 500 || status === 0;
  return { sent: false, retryable, detail: `WHCC answered ${status} at ${step}: ${short(text) || "no details"}`, response: short(text) };
}

export const whcc: LabAdapter = {
  info: labInfo("whcc"),
  ready(account) {
    if (!account?.apiKey) return { ok: false, note: "Needs your WHCC API key" };
    return { ok: true, note: account.mode === "live" ? "Connected (live orders)" : "Connected (test orders, nothing is printed or billed)" };
  },
  async submit(job, account, deps) {
    const key = account.apiKey ?? "";
    if (!key) return { sent: false, detail: "Needs your WHCC API key (Store settings, Lab connections)" };
    const missing = missingAddressFields(job.shipTo);
    if (missing.length) return { sent: false, detail: `The ship-to address is missing: ${missing.join(", ")}. Edit the lab order and fill it in.` };
    const noSku = job.items.filter((i) => !i.sku).map((i) => i.product);
    if (noSku.length) return { sent: false, detail: `No WHCC product code for ${Array.from(new Set(noSku)).join(", ")}. Add it on the price sheet (Lab product codes).` };
    const notHttps = job.items.find((i) => !i.fileUrl.startsWith("https://"));
    if (notHttps) return { sent: false, detail: "WHCC fetches print files over https only. Set APP_URL to your https site address." };
    const base = whccBase(account);

    // 1. catalog fields per product ref
    const fieldsByRef = new Map<string, WhccField[]>();
    for (const item of job.items) {
      const { ref } = parseWhccSku(item.sku);
      if (fieldsByRef.has(ref)) continue;
      const r = await call(deps, `${base}/v1/catalog/products/${encodeURIComponent(ref)}`, { method: "GET", headers: whccHeaders(key) });
      if (r.status === 404) return { sent: false, detail: `WHCC has no product "${ref}". Check the lab product code on the price sheet.`, response: short(r.text) };
      if (r.status !== 200) return failure(`product ${ref}`, r.status, r.text);
      const conf = (r.json.configuration ?? (r.json.product as Record<string, unknown> | undefined)?.configuration) as { fields?: WhccField[] } | undefined;
      fieldsByRef.set(ref, Array.isArray(conf?.fields) ? conf!.fields! : []);
    }

    // 2. build configured products (50 per call)
    const configured: { configuredProductId: string; status: string }[] = [];
    let pollUrl = "";
    const builds = [];
    for (const item of job.items) {
      const { ref, fixed } = parseWhccSku(item.sku);
      const { selections, problems } = whccSelections(fieldsByRef.get(ref) ?? [], item, fixed);
      if (problems.length) return { sent: false, detail: problems.join(" ") };
      builds.push({ productId: ref, selections, images: [{ url: item.fileUrl }] });
    }
    for (let i = 0; i < builds.length; i += 50) {
      const r = await call(deps, `${base}/v1/commerce/configured-products`, {
        method: "POST",
        headers: whccHeaders(key),
        body: JSON.stringify({ configuredProducts: builds.slice(i, i + 50) }),
      });
      if (r.status !== 202 && r.status !== 200) return failure("building the products", r.status, r.text);
      const items = Array.isArray(r.json.items) ? (r.json.items as { configuredProductId: string; status: string }[]) : [];
      configured.push(...items.map((x) => ({ configuredProductId: String(x.configuredProductId), status: String(x.status ?? "processing") })));
      const poll = (r.json.actions as { poll?: { url?: string } } | undefined)?.poll?.url;
      if (poll && builds.length <= 50) pollUrl = poll;
    }
    if (configured.length !== builds.length) return { sent: false, retryable: true, detail: "WHCC did not return every product it built; trying again later." };

    // 3. poll until ready
    const ids = configured.map((c) => c.configuredProductId);
    for (let attempt = 0; attempt < 10 && configured.some((c) => c.status === "processing"); attempt++) {
      await deps.sleep(2000);
      const url = pollUrl || `${base}/v1/commerce/configured-products?ids=${ids.map(encodeURIComponent).join(",")}`;
      const r = await call(deps, url, { method: "GET", headers: whccHeaders(key) });
      if (r.status !== 200) return failure("checking the products", r.status, r.text);
      for (const x of (Array.isArray(r.json.items) ? r.json.items : []) as { configuredProductId: string; status: string; validationSummary?: unknown }[]) {
        const c = configured.find((y) => y.configuredProductId === x.configuredProductId);
        if (c) c.status = String(x.status);
      }
    }
    const failed = configured.filter((c) => c.status === "failed" || c.status === "not-found");
    if (failed.length) return { sent: false, detail: `WHCC could not prepare ${failed.length} item(s) (it could not fetch or read the print file). Check the photo is still in the gallery, then send again.` };
    if (configured.some((c) => c.status !== "ready")) return { sent: false, retryable: true, detail: "WHCC is still preparing the print files; Pixora tries again shortly." };

    // 4. calculate: validation and packaging eligibility
    const shipping = whccShipping(job, account);
    const items = configured.map((c) => ({ configuredProductId: c.configuredProductId }));
    const calc = await call(deps, `${base}/v1/commerce/submissions/calculate`, {
      method: "POST",
      headers: whccHeaders(key),
      body: JSON.stringify({ items, shipping }),
    });
    if (calc.status !== 200 && calc.status !== 202) return failure("pricing the order", calc.status, calc.text);
    const notes: string[] = [];
    const offered = ((calc.json.options as { packaging?: { id: string }[] } | undefined)?.packaging ?? []).map((p) => p.id);
    if (shipping.packaging && !offered.includes(String(shipping.packaging))) {
      delete shipping.packaging;
      notes.push("premium packaging is not offered for these items, sent without it");
    }
    const validation = calc.json.validation as { isValidForSubmit?: boolean } | undefined;
    if (validation && validation.isValidForSubmit === false) {
      return { sent: false, detail: `WHCC says the order is not ready to submit: ${short(calc.text)}`, response: short(calc.text) };
    }

    // 5. submit (idempotent per lab order)
    const sub = await call(deps, `${base}/v1/commerce/submissions`, {
      method: "POST",
      headers: whccHeaders(key, { "Idempotency-Key": `pixora-${job.labOrderId}` }),
      body: JSON.stringify({ items, shipping, reference: job.orderNumber.slice(0, 32) }),
    });
    if (sub.status !== 202 && sub.status !== 200) return failure("submitting", sub.status, sub.text);
    const id = String(sub.json.id ?? "");
    return {
      sent: true,
      labReference: id,
      response: short(sub.text),
      detail: `Accepted by WHCC${account.mode === "live" ? "" : " (test, nothing is printed)"}${id ? `, submission ${id}` : ""}${notes.length ? `; ${notes.join("; ")}` : ""}`,
    };
  },
};

import { createHmac, timingSafeEqual } from "crypto";
import { clip, mapSpeed, type LabJob, type LabProvider, type LabStatusUpdate, type LabSubmitResult } from "./types";

// WHCC (White House Custom Colour), United States. Written against WHCC's
// published API (whcc.com/developer, version header 2026-10, read 11 Dec 2026):
//   1. POST /v1/commerce/configured-products   build each print from a product
//      ref, its option selections and the image URL
//   2. GET  /v1/commerce/configured-products?ids=   wait until each is "ready"
//   3. POST /v1/commerce/submissions            place the order (Idempotency-Key)
//   4. GET  /v1/commerce/submissions/{id}       read the lab's confirmation id
// Status comes back through signed event messages (order.accepted,
// order.rejected, order.shipped, order.cancelled).
// Keys: WHCC_API_KEY. WHCC_ENV=live sends real, billable orders; anything
// else uses WHCC's test host where nothing is printed or billed.

export function whccBase(): string {
  if (process.env.WHCC_API_BASE) return process.env.WHCC_API_BASE.replace(/\/+$/, "");
  return process.env.WHCC_ENV === "live" ? "https://apis.whcc.com/api" : "https://apis-stage.whcc.com/api";
}

const VERSION = "2026-10";

async function whcc(path: string, init: { method?: string; body?: unknown; idempotencyKey?: string } = {}) {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${process.env.WHCC_API_KEY}`,
    "WHCC-API-Version": VERSION,
  };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;
  const res = await fetch(`${whccBase()}${path}`, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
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

function whccProblem(r: { status: number; json: Record<string, unknown>; text: string }): string {
  const invalid = Array.isArray(r.json.invalidParams)
    ? (r.json.invalidParams as { name?: string; reason?: string }[]).map((p) => `${p.name ?? "field"}: ${p.reason ?? "not valid"}`).join("; ")
    : "";
  const msg = String(r.json.detail ?? r.json.title ?? r.json.message ?? "");
  return clip(`WHCC answered ${r.status}${msg ? `: ${msg}` : ""}${invalid ? ` (${invalid})` : ""}${!msg && !invalid ? `: ${r.text}` : ""}`, 600);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function shippingFor(job: LabJob) {
  const a = job.recipient;
  const type = job.shipTo === "studio" ? "studio" : "dropship";
  const shipping: Record<string, unknown> = {
    type,
    address: {
      name: a.name,
      addr1: a.line1,
      ...(a.line2 ? { addr2: a.line2 } : {}),
      city: a.city,
      ...(a.region ? { state: a.region } : {}),
      ...(a.postal ? { zip: a.postal } : {}),
      country: a.country || "US",
      ...(a.email ? { email: a.email } : {}),
      ...(a.phone ? { phone: a.phone } : {}),
    },
  };
  // WHCC picks the least expensive method when no priority is sent.
  if (type === "dropship") {
    const priority = mapSpeed(job.speed, { economy: "", expedited: "dropship_expedited", express: "dropship_one_day_standard" });
    if (priority) shipping.priority = priority;
  }
  if (job.packaging) shipping.packaging = job.packaging;
  return shipping;
}

/** Field names WHCC products may use for colour correction; set only when the product really has one. */
const CC_FIELDS = ["color_correction", "colour_correction", "color_correct", "image_enhancement"];

async function colourField(sku: string): Promise<{ name: string; yes: string | number } | null> {
  const r = await whcc(`/v1/catalog/products/${encodeURIComponent(sku)}`);
  if (!r.ok) return null;
  const fields = ((r.json.configuration as { fields?: { name?: string; id?: string; options?: { value?: string; name?: string }[] }[] } | undefined)?.fields ?? []);
  for (const f of fields) {
    const name = String(f.name ?? f.id ?? "");
    if (!CC_FIELDS.includes(name.toLowerCase())) continue;
    const opts = (f.options ?? []).map((o) => String(o.value ?? o.name ?? ""));
    const yes = opts.find((o) => /^(yes|true|on|color_correction)$/i.test(o)) ?? "yes";
    return { name, yes };
  }
  return null;
}

export const whccProvider: LabProvider = {
  id: "whcc",
  name: "WHCC",
  regions: "Prints in the United States; ships to the US and Canada",
  countries: ["US", "CA"],
  keys: ["WHCC_API_KEY"],
  colorCorrection: "per-product",
  packaging: [
    { id: "pkg_kraft_cream", label: "Kraft box, cream ribbon" },
    { id: "pkg_kraft_black", label: "Kraft box, black ribbon" },
    { id: "pkg_kraft_red", label: "Kraft box, red ribbon" },
    { id: "pkg_charcoal", label: "Charcoal box" },
    { id: "pkg_charcoal_black", label: "Charcoal box, black ribbon" },
    { id: "pkg_charcoal_red", label: "Charcoal box, red ribbon" },
    { id: "pkg_brown", label: "Brown box" },
  ],
  mode() {
    if (!process.env.WHCC_API_KEY) return null;
    return process.env.WHCC_ENV === "live" ? "live" : "test";
  },
  missing() {
    return process.env.WHCC_API_KEY ? [] : ["WHCC_API_KEY"];
  },
  async submit(job: LabJob): Promise<LabSubmitResult> {
    const unmapped = job.items.find((i) => !i.sku);
    if (unmapped) return { ok: false, detail: `"${unmapped.name}" has no WHCC product set. Open the product in your price sheet and choose its lab product, then send again.` };
    const notes: string[] = [];
    const configuredProducts = [];
    for (const i of job.items) {
      const selections: Record<string, string | number> = { ...i.options, quantity: 1 };
      if (job.colorCorrection) {
        const cc = await colourField(i.sku).catch(() => null);
        if (cc) selections[cc.name] = cc.yes;
        else notes.push(`${i.name}: this WHCC product has no colour correction option, so it prints as sent`);
      }
      configuredProducts.push({ productId: i.sku, selections, images: i.imageUrls.map((url) => ({ url })) });
    }
    const built = await whcc("/v1/commerce/configured-products", { body: { configuredProducts } });
    if (!built.ok) return { ok: false, detail: whccProblem(built), raw: built.text };
    const items = (built.json.items as { configuredProductId?: string; status?: string }[] | undefined) ?? [];
    const ids = items.map((x) => String(x.configuredProductId ?? "")).filter(Boolean);
    if (ids.length !== job.items.length) return { ok: false, detail: "WHCC did not accept every item in this order.", raw: built.text };
    // Wait for WHCC to fetch the images and finish each item (a few seconds).
    let ready = items.every((x) => x.status === "ready");
    for (let n = 0; n < 12 && !ready; n++) {
      await sleep(n === 0 ? 300 : 2000);
      const poll = await whcc(`/v1/commerce/configured-products?ids=${ids.join(",")}`);
      const st = ((poll.json.items as { status?: string }[] | undefined) ?? []).map((x) => x.status);
      if (st.some((s) => s === "failed" || s === "not-found")) return { ok: false, detail: "WHCC could not prepare one of the photos (it may be too small or not reachable). Check the photo and send again.", raw: poll.text };
      ready = st.length === ids.length && st.every((s) => s === "ready");
    }
    if (!ready) return { ok: false, detail: "WHCC is still preparing the photos. Nothing was ordered; try Send again in a minute." };
    const body = {
      reference: job.reference.slice(0, 32),
      metadata: { labOrderId: job.labOrderId, orderId: job.orderId },
      items: ids.map((id, n) => ({ configuredProductId: id, quantity: job.items[n].quantity })),
      shipping: shippingFor(job),
    };
    const sub = await whcc("/v1/commerce/submissions", { body, idempotencyKey: `pixora-${job.labOrderId}${job.reprint ? "-r" : ""}` });
    if (!sub.ok) return { ok: false, detail: whccProblem(sub), raw: sub.text };
    const total = (sub.json.totalPrice as { total?: { value?: string }; value?: string } | undefined);
    const cost = Math.round(Number(total?.value ?? total?.total?.value ?? 0) * 100) || 0;
    return {
      ok: true,
      reference: String(sub.json.id ?? ""),
      status: "SENT",
      costCents: cost,
      detail: `Sent to WHCC${whccProvider.mode() === "test" ? " (test mode, nothing is printed)" : ""}${notes.length ? `. ${notes.join(". ")}` : ""}`,
      raw: sub.text,
    };
  },
  async refresh(reference: string): Promise<LabStatusUpdate | null> {
    const r = await whcc(`/v1/commerce/submissions/${encodeURIComponent(reference)}`);
    if (!r.ok) return null;
    const status = String(r.json.status ?? "");
    const orders = (r.json.orders as { confirmationId?: string; status?: string }[] | undefined) ?? [];
    const confirmation = orders.map((o) => o.confirmationId).filter(Boolean).join(", ");
    const map: Record<string, string> = { submitting: "SENT", staged: "SENT", placed: "IN_PRODUCTION", shipped: "SHIPPED", failed: "REJECTED", partially_failed: "REJECTED", canceled: "CANCELLED" };
    if (!map[status]) return null;
    return { status: map[status], note: confirmation ? `WHCC confirmation ${confirmation}` : "", reference: confirmation || undefined };
  },
};

/** Check the WHCC-Signature header: "t=<time>,v1=<hex>", HMAC-SHA256 of "<time>.<raw body>". */
export function verifyWhccSignature(header: string, rawBody: string, secret: string, nowMs = Date.now()): boolean {
  if (!header || !secret) return false;
  const parts = header.split(",").map((p) => p.trim());
  const t = parts.find((p) => p.startsWith("t="))?.slice(2) ?? "";
  const sigs = parts.filter((p) => p.startsWith("v1=")).map((p) => p.slice(3).toLowerCase());
  if (!t || !sigs.length) return false;
  const ts = Number(t) > 1e12 ? Number(t) : Number(t) * 1000;
  if (Number.isFinite(ts) && Math.abs(nowMs - ts) > 10 * 60 * 1000) return false;
  const want = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  const a = Buffer.from(want);
  return sigs.some((s) => {
    const b = Buffer.from(s);
    return a.length === b.length && timingSafeEqual(a, b);
  });
}

/** Turn a WHCC event message into our status update. */
export function readWhccEvent(body: Record<string, unknown>): (LabStatusUpdate & { confirmationId: string; eventType: string }) | null {
  const type = String(body.EventType ?? "");
  const confirmationId = String(body.ConfirmationId ?? "");
  if (!confirmationId) return null;
  if (type === "order.accepted") return { confirmationId, eventType: type, status: "IN_PRODUCTION", note: "WHCC accepted the order and is printing it" };
  if (type === "order.rejected") {
    const errs = Array.isArray(body.Errors) ? (body.Errors as unknown[]).map((e) => (typeof e === "string" ? e : JSON.stringify(e))).join("; ") : "";
    return { confirmationId, eventType: type, status: "REJECTED", note: clip(`WHCC could not accept the order${errs ? `: ${errs}` : ""}`, 500) };
  }
  if (type === "order.shipped") {
    const info = (Array.isArray(body.ShippingInfo) ? body.ShippingInfo[0] : null) as Record<string, unknown> | null;
    return {
      confirmationId,
      eventType: type,
      status: "SHIPPED",
      carrier: String(info?.Carrier ?? ""),
      trackingNumber: String(info?.TrackingNumber ?? ""),
      trackingUrl: String(info?.TrackingUrl ?? ""),
      note: "Shipped by WHCC",
    };
  }
  if (type === "order.cancelled") return { confirmationId, eventType: type, status: "CANCELLED", note: "Cancelled at WHCC" };
  return null;
}

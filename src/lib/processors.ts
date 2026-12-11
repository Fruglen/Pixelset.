import { createHmac, timingSafeEqual } from "crypto";

// Payment processors: Stripe and PayPal over plain HTTP (no SDK). Everything
// is gated on server keys (see docs/payments-setup.md). With no keys every
// function answers "not connected" and the app shows "Payments not connected
// yet". Nothing here ever pretends a charge happened: money only moves when
// the keys are set AND the photographer has switched the method on.

export interface ProcessorStatus {
  stripe: boolean; // STRIPE_SECRET_KEY present on the server
  stripeConnect: boolean; // STRIPE_PLATFORM_CLIENT_ID present (OAuth connect)
  paypal: boolean; // PAYPAL_CLIENT_ID + PAYPAL_CLIENT_SECRET present
  paypalSandbox: boolean;
}

export function processorStatus(): ProcessorStatus {
  return {
    stripe: !!process.env.STRIPE_SECRET_KEY,
    stripeConnect: !!process.env.STRIPE_PLATFORM_CLIENT_ID,
    paypal: !!(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET),
    paypalSandbox: (process.env.PAYPAL_ENV || "sandbox") !== "live",
  };
}

/** Published card and wallet pricing used for fee estimates and display. */
export const STRIPE_FEE = { pct: 2.9, fixedCents: 30, label: "2.9% + $0.30" };
export const PAYPAL_FEE = { pct: 3.49, fixedCents: 49, label: "3.49% + $0.49" };

export function processorFeeCents(amountCents: number, method: string): number {
  if (amountCents <= 0) return 0;
  if (method === "card" || method === "stripe") return Math.round((amountCents * STRIPE_FEE.pct) / 100) + STRIPE_FEE.fixedCents;
  if (method === "paypal") return Math.round((amountCents * PAYPAL_FEE.pct) / 100) + PAYPAL_FEE.fixedCents;
  return 0; // manual / offline: no processor fee
}

import { OPTIONAL_PAY_METHODS, parsePayMethodsOff, excludedPayMethods } from "./pay-methods";
export { OPTIONAL_PAY_METHODS, BANK_DEBIT_MIN_CENTS, parsePayMethodsOff, excludedPayMethods } from "./pay-methods";

/** Payment methods a client can be offered, given settings + server keys. */
export function clientPaymentMethods(profile: {
  pixoraPaymentsConnected: boolean;
  stripeConnected: boolean;
  stripeAccount: string;
  paypalConnected: boolean;
  manualEnabled: boolean;
  payMethodsOff?: string;
}) {
  const st = processorStatus();
  const off = parsePayMethodsOff(profile.payMethodsOff ?? "");
  const stripeLive = st.stripe && (profile.pixoraPaymentsConnected || (profile.stripeConnected && !!profile.stripeAccount));
  const paypalLive = st.paypal && profile.paypalConnected;
  return {
    stripeLive,
    paypalLive,
    // Stripe Checkout carries the wallets and BNPL rails when live.
    wallets: stripeLive ? ["Apple Pay", "Google Pay", ...(off.includes("link") ? [] : ["Link"])] : [],
    mode: stripeLive ? stripeMode() : null,
    bnpl: stripeLive ? (["affirm", "klarna", "afterpay_clearpay"] as const).filter((m) => !off.includes(m)).map((m) => OPTIONAL_PAY_METHODS.find((x) => x.id === m)!.label.split(" (")[0]) : [],
    tapToPay: stripeLive, // Stripe Terminal Tap to Pay on the photographer's phone
  };
}

// ---------------------------------------------------------------- Stripe core

/** Stripe's HTTP API. Tests point STRIPE_API_BASE at a local fake server. */
export function stripeApiBase(): string {
  return (process.env.STRIPE_API_BASE || "https://api.stripe.com").replace(/\/+$/, "");
}

/** "test" for sk_test_ / rk_test_ keys, "live" for live keys, null with no key. */
export function stripeMode(): "test" | "live" | null {
  const key = process.env.STRIPE_SECRET_KEY || "";
  if (!key) return null;
  return /^(sk|rk)_live_/.test(key) ? "live" : "test";
}

export interface PaymentsStatus {
  connected: boolean;
  mode: "test" | "live" | null;
  /** "Payments not connected yet" | "Connected (test mode)" | "Connected (live)" */
  label: string;
  webhookReady: boolean;
  connectReady: boolean;
  paypal: boolean;
  paypalSandbox: boolean;
  /** Server settings that are still missing, by env var name. */
  missing: string[];
}

export const NOT_CONNECTED_LABEL = "Payments not connected yet";
export const NOT_CONNECTED_CLIENT_TEXT =
  "Payments are not connected yet, so you can't pay online here right now. You have not been charged. Your photographer will arrange payment with you.";

export function paymentsStatus(): PaymentsStatus {
  const mode = stripeMode();
  const missing: string[] = [];
  if (!process.env.STRIPE_SECRET_KEY) missing.push("STRIPE_SECRET_KEY");
  if (!process.env.STRIPE_WEBHOOK_SECRET) missing.push("STRIPE_WEBHOOK_SECRET");
  const st = processorStatus();
  return {
    connected: !!mode,
    mode,
    label: mode === "live" ? "Connected (live)" : mode === "test" ? "Connected (test mode)" : NOT_CONNECTED_LABEL,
    webhookReady: !!process.env.STRIPE_WEBHOOK_SECRET,
    connectReady: st.stripeConnect,
    paypal: st.paypal,
    paypalSandbox: st.paypalSandbox,
    missing,
  };
}

/**
 * Each saved payment remembers which Stripe account took it ("stripe" for the
 * platform account, "stripe:acct_..." for a photographer's own connected
 * account), so a refund always goes back through the right one even after
 * the photographer switches between the two.
 */
export function processorTag(stripeAccount?: string | null): string {
  return stripeAccount ? `stripe:${stripeAccount}` : "stripe";
}
export function isStripeTag(tag: string | null | undefined): boolean {
  return !!tag && (tag === "stripe" || tag.startsWith("stripe:"));
}
export function stripeAccountOf(tag: string | null | undefined): string | undefined {
  return tag && tag.startsWith("stripe:") ? tag.slice(7) || undefined : undefined;
}
export function processorName(tag: string | null | undefined): string {
  return isStripeTag(tag) ? "Stripe" : tag === "paypal" ? "PayPal" : tag || "";
}

export class StripeError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** Flatten nested params into Stripe's form encoding: a[b][0]=c. */
export function stripeEncode(params: Record<string, unknown>, prefix = ""): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) {
      v.forEach((item, i) => {
        if (item !== null && typeof item === "object") out.push(...stripeEncode(item as Record<string, unknown>, `${key}[${i}]`));
        else out.push(`${encodeURIComponent(`${key}[${i}]`)}=${encodeURIComponent(String(item))}`);
      });
    } else if (typeof v === "object") {
      out.push(...stripeEncode(v as Record<string, unknown>, key));
    } else {
      out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
    }
  }
  return out;
}

/**
 * One call to the Stripe API. Throws StripeError when there is no key or
 * Stripe refuses. Never called without STRIPE_SECRET_KEY.
 */
export async function stripeRequest(
  path: string,
  params: Record<string, unknown> = {},
  opts: { method?: "GET" | "POST" | "DELETE"; stripeAccount?: string; idempotencyKey?: string } = {}
): Promise<Record<string, unknown>> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new StripeError("Stripe is not connected on this server (STRIPE_SECRET_KEY is not set).", 503);
  const method = opts.method || "POST";
  const body = stripeEncode(params).join("&");
  const url = `${stripeApiBase()}/v1/${path.replace(/^\/+/, "")}${method !== "POST" && body ? `?${body}` : ""}`;
  const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
  if (method === "POST") headers["Content-Type"] = "application/x-www-form-urlencoded";
  if (opts.stripeAccount) headers["Stripe-Account"] = opts.stripeAccount;
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
  let res: Response;
  try {
    res = await fetch(url, { method, headers, body: method === "POST" ? body : undefined });
  } catch {
    throw new StripeError("Could not reach Stripe. Please try again in a moment.", 502);
  }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = json.error as { message?: string } | undefined;
    throw new StripeError(err?.message || `Stripe answered ${res.status}`, res.status);
  }
  return json;
}

async function stripeTry<T>(fn: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await fn();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Stripe request failed" };
  }
}

export interface CheckoutLine {
  name: string;
  amountCents: number;
  quantity?: number;
}

/**
 * Start a Stripe Checkout payment. No payment_method_types are sent, so
 * Stripe offers every method switched on in the Stripe dashboard: cards,
 * Apple Pay, Google Pay, Link and pay-later options where they apply,
 * minus the ones the studio switched off (excluded_payment_method_types).
 * The same metadata is copied onto the payment intent so payment_intent
 * and charge webhooks can be matched back to the order, booking or invoice.
 */
export async function createStripeCheckout(opts: {
  amountCents?: number;
  lines?: CheckoutLine[];
  currency?: string;
  description: string;
  successUrl: string;
  cancelUrl: string;
  metadata: Record<string, string>;
  stripeAccount?: string; // connected account for direct charges
  customerEmail?: string;
  // Store commission kept by the platform. Only possible on a direct charge
  // to a connected account, so it is ignored without stripeAccount.
  applicationFeeCents?: number;
  // M83: Stripe method ids the studio switched off.
  payMethodsOff?: string[];
}): Promise<{ url: string; id: string } | { error: string }> {
  const currency = (opts.currency || "usd").toLowerCase();
  const lines = (opts.lines && opts.lines.length ? opts.lines : [{ name: opts.description, amountCents: opts.amountCents ?? 0 }]).filter(
    (l) => l.amountCents > 0
  );
  if (!lines.length) return { error: "There is nothing to pay." };
  const total = lines.reduce((s, l) => s + l.amountCents * (l.quantity ?? 1), 0);
  if (total < 50) return { error: "Card payments need to be at least $0.50." };
  const excluded = excludedPayMethods(opts.payMethodsOff ?? [], total);
  return stripeTry(async () => {
    const out = await stripeRequest(
      "checkout/sessions",
      {
        mode: "payment",
        success_url: opts.successUrl,
        cancel_url: opts.cancelUrl,
        line_items: lines.map((l) => ({
          quantity: l.quantity ?? 1,
          price_data: { currency, unit_amount: l.amountCents, product_data: { name: (l.name || "Payment").slice(0, 120) } },
        })),
        metadata: opts.metadata,
        payment_intent_data: {
          metadata: opts.metadata,
          description: opts.description.slice(0, 200),
          ...(opts.stripeAccount && opts.applicationFeeCents && opts.applicationFeeCents > 0 ? { application_fee_amount: Math.min(Math.round(opts.applicationFeeCents), total - 1) } : {}),
        },
        customer_email: opts.customerEmail || undefined,
        excluded_payment_method_types: excluded.length ? excluded : undefined,
      },
      { stripeAccount: opts.stripeAccount }
    );
    if (typeof out.url !== "string") throw new StripeError("Stripe did not return a checkout page.", 502);
    return { url: out.url, id: String(out.id ?? "") };
  });
}

export interface StripeSessionInfo {
  id: string;
  paid: boolean;
  amountTotal: number;
  paymentIntent: string;
  customer: string;
  subscription: string;
  metadata: Record<string, string>;
  email: string;
}

export function readStripeSession(o: Record<string, unknown>): StripeSessionInfo {
  const details = (o.customer_details ?? {}) as { email?: string };
  return {
    id: String(o.id ?? ""),
    paid: o.payment_status === "paid" || o.payment_status === "no_payment_required",
    amountTotal: typeof o.amount_total === "number" ? o.amount_total : 0,
    paymentIntent: typeof o.payment_intent === "string" ? o.payment_intent : "",
    customer: typeof o.customer === "string" ? o.customer : "",
    subscription: typeof o.subscription === "string" ? o.subscription : "",
    metadata: (o.metadata ?? {}) as Record<string, string>,
    email: details.email || (typeof o.customer_email === "string" ? o.customer_email : ""),
  };
}

/** Ask Stripe for a Checkout session, e.g. when the client returns before the webhook lands. */
export async function getStripeCheckout(id: string, stripeAccount?: string): Promise<StripeSessionInfo | { error: string }> {
  return stripeTry(async () => readStripeSession(await stripeRequest(`checkout/sessions/${encodeURIComponent(id)}`, {}, { method: "GET", stripeAccount })));
}

export async function createStripeRefund(opts: {
  paymentIntent: string;
  amountCents?: number;
  stripeAccount?: string;
  reason?: string;
  metadata?: Record<string, string>;
}): Promise<{ id: string } | { error: string }> {
  return stripeTry(async () => {
    const out = await stripeRequest(
      "refunds",
      {
        payment_intent: opts.paymentIntent,
        amount: opts.amountCents ? opts.amountCents : undefined,
        metadata: { ...(opts.metadata ?? {}), ...(opts.reason ? { note: opts.reason.slice(0, 400) } : {}) },
      },
      { stripeAccount: opts.stripeAccount }
    );
    if (typeof out.id !== "string") throw new StripeError("Stripe did not confirm the refund.", 502);
    return { id: out.id };
  });
}

/** Balance that can be paid out, in cents (available and instant-available). */
export async function getStripeBalance(stripeAccount?: string): Promise<{ availableCents: number; instantCents: number; pendingCents: number } | { error: string }> {
  return stripeTry(async () => {
    const out = await stripeRequest("balance", {}, { method: "GET", stripeAccount });
    const sum = (v: unknown) => (Array.isArray(v) ? v.reduce((s, x) => s + (Number((x as { amount?: number }).amount) || 0), 0) : 0);
    return { availableCents: sum(out.available), instantCents: sum(out.instant_available), pendingCents: sum(out.pending) };
  });
}

/**
 * Ask Stripe to pay out to the bank or debit card on file. `instant` uses
 * Stripe Instant Payouts (method=instant), which Stripe charges a fee for and
 * only allows on eligible accounts. Off unless STRIPE_INSTANT_PAYOUTS=1.
 */
export function instantPayoutsEnabled(): boolean {
  return !!process.env.STRIPE_SECRET_KEY && process.env.STRIPE_INSTANT_PAYOUTS === "1";
}

export async function createStripePayout(opts: {
  amountCents: number;
  instant?: boolean;
  currency?: string;
  stripeAccount?: string;
}): Promise<{ id: string; status: string; arrival: string } | { error: string }> {
  if (opts.instant && !instantPayoutsEnabled()) return { error: "Instant payouts are not switched on for this server (STRIPE_INSTANT_PAYOUTS)." };
  return stripeTry(async () => {
    const out = await stripeRequest(
      "payouts",
      { amount: opts.amountCents, currency: (opts.currency || "usd").toLowerCase(), method: opts.instant ? "instant" : "standard" },
      { stripeAccount: opts.stripeAccount }
    );
    return {
      id: String(out.id ?? ""),
      status: String(out.status ?? "pending"),
      arrival: typeof out.arrival_date === "number" ? new Date(out.arrival_date * 1000).toISOString() : "",
    };
  });
}

// Stripe Terminal (Tap to Pay). A native phone app asks for a connection
// token, then collects the card with Stripe's Terminal SDK.
export async function createTerminalConnectionToken(opts: { location?: string; stripeAccount?: string }): Promise<{ secret: string } | { error: string }> {
  return stripeTry(async () => {
    const out = await stripeRequest("terminal/connection_tokens", { location: opts.location || undefined }, { stripeAccount: opts.stripeAccount });
    if (typeof out.secret !== "string") throw new StripeError("Stripe did not return a connection token.", 502);
    return { secret: out.secret };
  });
}

export async function createTerminalLocation(opts: {
  displayName: string;
  address: { line1: string; city: string; state: string; postal_code: string; country: string };
  stripeAccount?: string;
}): Promise<{ id: string } | { error: string }> {
  return stripeTry(async () => {
    const out = await stripeRequest("terminal/locations", { display_name: opts.displayName.slice(0, 100), address: opts.address }, { stripeAccount: opts.stripeAccount });
    if (typeof out.id !== "string") throw new StripeError("Stripe did not create the location.", 502);
    return { id: out.id };
  });
}

/** A card-present payment intent for Tap to Pay, carrying the same metadata the webhook settles on. */
export async function createTerminalPaymentIntent(opts: {
  amountCents: number;
  currency?: string;
  description: string;
  metadata: Record<string, string>;
  stripeAccount?: string;
}): Promise<{ id: string; clientSecret: string } | { error: string }> {
  return stripeTry(async () => {
    const out = await stripeRequest(
      "payment_intents",
      {
        amount: opts.amountCents,
        currency: (opts.currency || "usd").toLowerCase(),
        payment_method_types: ["card_present"],
        capture_method: "automatic",
        description: opts.description.slice(0, 200),
        metadata: opts.metadata,
      },
      { stripeAccount: opts.stripeAccount }
    );
    return { id: String(out.id ?? ""), clientSecret: String(out.client_secret ?? "") };
  });
}

export interface TaxFormRow {
  id: string;
  type: string;
  year: string;
  status: string;
  url: string;
}

/** 1099-K forms Stripe has prepared for a connected account (Stripe Connect tax reporting). */
export async function listStripeTaxForms(stripeAccount: string): Promise<{ forms: TaxFormRow[] } | { error: string }> {
  return stripeTry(async () => {
    const out = await stripeRequest("tax/forms", { type: "us_1099_k", payee: { type: "account", account: stripeAccount } }, { method: "GET" });
    const data = Array.isArray(out.data) ? (out.data as Record<string, unknown>[]) : [];
    return {
      forms: data.map((f) => {
        const k = (f.us_1099_k ?? {}) as { reporting_year?: number };
        const statuses = Array.isArray(f.filing_statuses) ? (f.filing_statuses as { effective_at?: number; jurisdiction?: unknown; value?: string }[]) : [];
        return {
          id: String(f.id ?? ""),
          type: "1099-K",
          year: k.reporting_year ? String(k.reporting_year) : "",
          status: statuses.length ? String(statuses[statuses.length - 1].value ?? "") : "prepared",
          url: typeof f.id === "string" ? `/api/studio/payments/tax-forms?download=${encodeURIComponent(f.id)}` : "",
        };
      }),
    };
  });
}

/** Stripe-hosted page where a subscriber updates their card, sees receipts or cancels. */
export async function createBillingPortal(customer: string, returnUrl: string): Promise<{ url: string } | { error: string }> {
  return stripeTry(async () => {
    const out = await stripeRequest("billing_portal/sessions", { customer, return_url: returnUrl });
    if (typeof out.url !== "string") throw new StripeError("Stripe did not return a billing page.", 502);
    return { url: out.url };
  });
}

/** Stripe Connect OAuth link for "your own Stripe account" onboarding. */
export function stripeConnectUrl(state: string, redirectUri: string): string | null {
  const clientId = process.env.STRIPE_PLATFORM_CLIENT_ID;
  if (!clientId) return null;
  const q = new URLSearchParams({ response_type: "code", client_id: clientId, scope: "read_write", redirect_uri: redirectUri, state });
  return `${(process.env.STRIPE_CONNECT_BASE || "https://connect.stripe.com").replace(/\/+$/, "")}/oauth/authorize?${q.toString()}`;
}

export async function stripeConnectExchange(code: string): Promise<{ accountId: string } | { error: string }> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return { error: "Stripe is not connected on this server (STRIPE_SECRET_KEY is not set)." };
  const res = await fetch(`${(process.env.STRIPE_CONNECT_BASE || "https://connect.stripe.com").replace(/\/+$/, "")}/oauth/token`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: stripeEncode({ grant_type: "authorization_code", code }).join("&"),
  });
  const out = (await res.json().catch(() => ({}))) as { stripe_user_id?: string; error_description?: string };
  if (!res.ok || !out.stripe_user_id) return { error: out.error_description || `Stripe answered ${res.status}` };
  return { accountId: out.stripe_user_id };
}

/** Build a Stripe-Signature header value (v1 scheme). Used by tests and the local fake. */
export function signStripePayload(payload: string, secret: string, timestamp = Math.floor(Date.now() / 1000)): string {
  const sig = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
  return `t=${timestamp},v1=${sig}`;
}

/** Verify a Stripe webhook signature (v1 scheme) without the SDK. */
export function verifyStripeSignature(payload: string, header: string | null, secretOverride?: string): boolean {
  const secret = secretOverride ?? process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !header) return false;
  let t = "";
  const v1: string[] = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === "t") t = v;
    if (k === "v1") v1.push(v);
  }
  if (!t || !v1.length || !/^\d+$/.test(t)) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex"));
  return v1.some((sig) => {
    const got = Buffer.from(sig);
    return got.length === expected.length && timingSafeEqual(expected, got);
  });
}

// ---------------------------------------------------------------- PayPal

function paypalBase(): string {
  if (process.env.PAYPAL_API_BASE) return process.env.PAYPAL_API_BASE.replace(/\/+$/, "");
  return (process.env.PAYPAL_ENV || "sandbox") === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
}

export async function paypalAccessToken(): Promise<string | { error: string }> {
  const id = process.env.PAYPAL_CLIENT_ID;
  const secret = process.env.PAYPAL_CLIENT_SECRET;
  if (!id || !secret) return { error: "PayPal is not connected on this server (PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET are not set)." };
  const res = await fetch(`${paypalBase()}/v1/oauth2/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  const out = (await res.json().catch(() => ({}))) as { access_token?: string };
  if (!res.ok || !out.access_token) return { error: `PayPal answered ${res.status}` };
  return out.access_token;
}

export async function createPayPalOrder(opts: {
  amountCents: number;
  currency?: string;
  description: string;
  returnUrl: string;
  cancelUrl: string;
  customId: string;
}): Promise<{ approveUrl: string; id: string } | { error: string }> {
  const token = await paypalAccessToken();
  if (typeof token !== "string") return token;
  const res = await fetch(`${paypalBase()}/v2/checkout/orders`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [
        {
          description: opts.description.slice(0, 127),
          custom_id: opts.customId,
          amount: { currency_code: (opts.currency || "USD").toUpperCase(), value: (opts.amountCents / 100).toFixed(2) },
        },
      ],
      application_context: { return_url: opts.returnUrl, cancel_url: opts.cancelUrl },
    }),
  });
  const out = (await res.json().catch(() => ({}))) as { id?: string; links?: { rel: string; href: string }[] };
  const approve = out.links?.find((l) => l.rel === "approve")?.href;
  if (!res.ok || !out.id || !approve) return { error: `PayPal answered ${res.status}` };
  return { approveUrl: approve, id: out.id };
}

export async function capturePayPalOrder(orderId: string): Promise<{ status: string; captureId?: string; customId?: string } | { error: string }> {
  const token = await paypalAccessToken();
  if (typeof token !== "string") return token;
  const res = await fetch(`${paypalBase()}/v2/checkout/orders/${orderId}/capture`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  });
  const out = (await res.json().catch(() => ({}))) as {
    status?: string;
    purchase_units?: { custom_id?: string; payments?: { captures?: { id?: string; custom_id?: string }[] } }[];
  };
  if (!res.ok || !out.status) return { error: `PayPal answered ${res.status}` };
  const unit = out.purchase_units?.[0];
  const cap = unit?.payments?.captures?.[0];
  return { status: out.status, captureId: cap?.id, customId: cap?.custom_id || unit?.custom_id };
}

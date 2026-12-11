import { createHmac, timingSafeEqual } from "node:crypto";
import { chargeSetup } from "./pay-settle";
import { cleanTip, splitPayment } from "./pay-math";
import { createPayPalOrder, createStripeCheckout, NOT_CONNECTED_CLIENT_TEXT } from "./processors";
import { resolveGiftCard } from "./store";

// One way to start a client payment for an invoice, a booking or a payment
// link: work out gift card and tip, then open Stripe Checkout (cards, Apple
// Pay, Google Pay) or PayPal. Nothing is marked paid here. That happens only
// when Stripe's webhook or a PayPal capture confirms the money.

export type PayKind = "invoice" | "booking" | "paylink";
export type StartResult =
  | { url: string }
  | { covered: true; giftCardId: string; giftCents: number }
  | { error: string; status: number; notConnected?: boolean };

const secret = () => process.env.SESSION_SECRET || process.env.STRIPE_WEBHOOK_SECRET || "pixora-local";

/** Sign the details that ride along a PayPal return link so they cannot be changed on the way. */
export function signPayMeta(md: Record<string, string>): string {
  const body = Buffer.from(JSON.stringify(md)).toString("base64url");
  return `${body}.${createHmac("sha256", secret()).update(body).digest("base64url")}`;
}
export function readPayMeta(signed: string): Record<string, string> | null {
  const [body, sig] = signed.split(".");
  if (!body || !sig) return null;
  const want = createHmac("sha256", secret()).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(want);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

export async function startClientPayment(opts: {
  userId: string;
  kind: PayKind;
  dueCents: number;
  tipCents?: unknown;
  tipsAllowed?: boolean;
  giftCardCode?: string;
  method?: string;
  /** Methods the photographer allows for this item ("" or empty = all). */
  allowed?: string[];
  description: string;
  origin: string;
  successPath: string;
  cancelPath: string;
  metadata: Record<string, string>;
  email?: string;
  /** Currency of the amount (invoices can be in CAD, EUR, GBP, AUD or NZD). USD when left out. */
  currency?: string;
  /** Smallest card payment in this currency, in cents (50 when left out). */
  minChargeCents?: number;
}): Promise<StartResult> {
  const due = Math.max(0, Math.round(opts.dueCents));
  if (due <= 0) return { error: "There is nothing to pay.", status: 400 };
  const setup = await chargeSetup(opts.userId);
  const tip = opts.tipsAllowed === false || !setup.profile.tipsEnabled ? 0 : cleanTip(opts.tipCents, due);

  let giftCardId = "";
  let giftBalance = 0;
  if (opts.giftCardCode && opts.giftCardCode.trim()) {
    const { giftCard, error } = await resolveGiftCard(opts.userId, opts.giftCardCode);
    if (!giftCard) return { error: error || "That gift card could not be used.", status: 400 };
    if (giftCard.kind === "PRINT_CREDIT") return { error: "Print credits can only be used on printed products in the store.", status: 400 };
    giftCardId = giftCard.id;
    giftBalance = giftCard.balanceCents;
  }
  const split = splitPayment({ dueCents: due, tipCents: tip, giftBalanceCents: giftBalance });
  // Fully covered by the gift card and no tip: no card payment is needed.
  if (split.chargeCents === 0 && giftCardId) return { covered: true, giftCardId, giftCents: split.giftCents };

  const allowed = (opts.allowed ?? []).filter(Boolean);
  const can = (m: string) => allowed.length === 0 || allowed.includes(m);
  const cardOn = setup.stripeLive && can("card");
  const paypalOn = setup.paypalLive && can("paypal");
  const method = opts.method === "paypal" ? "paypal" : opts.method === "card" ? "card" : cardOn ? "card" : "paypal";
  if (allowed.length > 0 && !can("card") && !can("paypal")) {
    return { error: "This one is paid directly to your photographer, not online. You have not been charged.", status: 409 };
  }
  if (!cardOn && !paypalOn) return { error: NOT_CONNECTED_CLIENT_TEXT, status: 409, notConnected: true };
  if (method === "card" && !cardOn) return { error: "Card payments are not available for this payment. You have not been charged.", status: 409 };
  if (method === "paypal" && !paypalOn) return { error: "PayPal is not available for this payment. You have not been charged.", status: 409 };

  const metadata: Record<string, string> = {
    ...opts.metadata,
    kind: opts.kind,
    tipCents: String(split.tipCents),
    giftCents: String(split.giftCents),
    giftCardId: split.giftCents > 0 ? giftCardId : "",
    chargeCents: String(split.chargeCents),
  };

  if (method === "card") {
    const minCharge = opts.minChargeCents ?? 50;
    if (split.chargeCents < minCharge) return { error: `Card payments need to be at least ${(minCharge / 100).toFixed(2)} ${(opts.currency || "USD").toUpperCase()}.`, status: 400 };
    const out = await createStripeCheckout({
      currency: opts.currency,
      amountCents: split.chargeCents,
      description: opts.description,
      successUrl: `${opts.origin}${opts.successPath}`,
      cancelUrl: `${opts.origin}${opts.cancelPath}`,
      customerEmail: opts.email || undefined,
      stripeAccount: setup.stripeAccount,
      payMethodsOff: setup.payMethodsOff,
      metadata,
    });
    if ("error" in out) return { error: out.error, status: 502 };
    return { url: out.url };
  }
  const customId = `${opts.kind}:${opts.metadata.invoiceToken || opts.metadata.bookingId || opts.metadata.linkId || ""}`.slice(0, 120);
  const back = new URLSearchParams({ m: signPayMeta({ ...metadata, customId, ok: opts.successPath, fail: opts.cancelPath }) });
  const out = await createPayPalOrder({
    currency: opts.currency,
    amountCents: split.chargeCents,
    description: opts.description,
    returnUrl: `${opts.origin}/api/pay-return/paypal?${back.toString()}`,
    cancelUrl: `${opts.origin}${opts.cancelPath}`,
    customId,
  });
  if ("error" in out) return { error: out.error, status: 502 };
  return { url: out.approveUrl };
}

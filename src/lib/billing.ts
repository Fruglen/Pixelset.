import { db } from "./db";
import { ADD_ON_PRICES } from "./pricing";
import { createBillingPortal, stripeRequest } from "./processors";
import { prorate } from "./pay-math";
import { notify } from "./notify";
import {
  PAID_TIERS,
  BillingState,
  GalleryTier,
  PlanState,
  StudioTier,
  WebsiteTier,
  addOnsMonthlyCents,
  parsePlan,
  planSetPriceCents,
  serializePlan,
} from "./plans";

// ---------------------------------------------------------------------------
// Night build (Pricing lane): subscription billing for plans and add-ons.
//
// Researched behaviour: subscriptions auto renew, plan changes are
// prorated, cancellations are NOT refunded and paid access runs to the end of
// the paid period, after which the account drops to the Free plans.
//
// Billing is parked by the owner's order. Paid tiers change only through real
// Stripe Checkout or a real Stripe subscription update, which need
// STRIPE_SECRET_KEY; the local state mirrors Stripe. Add-ons and Volume plans
// have no payment path yet, so adding them needs planSwitchAllowed().
// ---------------------------------------------------------------------------

export interface TierSet {
  gallery: GalleryTier;
  website: WebsiteTier;
  studio: StudioTier;
}

const DAY = 86400000;

function addMonths(d: Date, n: number): Date {
  const x = new Date(d);
  x.setMonth(x.getMonth() + n);
  return x;
}

function periodEndFor(start: Date, cycle: "monthly" | "annual"): Date {
  return addMonths(start, cycle === "annual" ? 12 : 1);
}

function pushHistory(b: BillingState, type: string, detail: string, amountCents = 0) {
  b.history = [...b.history, { at: new Date().toISOString(), type, detail, amountCents }].slice(-60);
}

async function loadUser(userId: string) {
  return db.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, plan: true },
  });
}

async function save(userId: string, state: PlanState) {
  await db.user.update({ where: { id: userId }, data: { plan: serializePlan(state) } });
}

export function stripeBillingConnected(): boolean {
  return !!process.env.STRIPE_SECRET_KEY;
}

/**
 * Unpaid plan and add-on changes exist for demos and testing only. In
 * production they need the explicit operator flag ALLOW_PLAN_SWITCH=1.
 */
export function planSwitchAllowed(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.ALLOW_PLAN_SWITCH === "1";
}

/** A change that would grant paid access without a verified payment. */
export class UnpaidChangeError extends Error {}

// ---------------------------------------------------------------------------
// Lifecycle: renewal and end of period closing, run lazily whenever the
// billing state is read (the same lazy pattern the app uses for scheduled
// contract sending and expiry reminders).
// ---------------------------------------------------------------------------

export function processBilling(state: PlanState, now = new Date()): boolean {
  const b = state.billing;
  if (b.status !== "ACTIVE" || !b.periodEnd) return false;
  if (new Date(b.periodEnd) > now) return false;

  if (b.cancelAtPeriodEnd || !b.autoRenew) {
    state.gallery = "free";
    state.website = "free";
    state.studio = "free";
    b.status = "CLOSED";
    b.cancelAtPeriodEnd = false;
    b.stripeSubscriptionId = "";
    pushHistory(
      b,
      "CLOSE",
      "The paid period ended, so the account moved to the Free plans. No refund is due: cancellations are not refunded under the policy, and paid access ran to the end of the period.",
    );
    return true;
  }

  let start = new Date(b.periodEnd as string);
  let end = periodEndFor(start, b.cycle);
  let guard = 0;
  while (end <= now && guard++ < 24) {
    start = end;
    end = periodEndFor(start, b.cycle);
  }
  b.periodStart = start.toISOString();
  b.periodEnd = end.toISOString();
  pushHistory(
    b,
    "RENEW",
    b.processor === "stripe"
      ? "Subscription auto renewed for a new period through Stripe."
      : "Subscription renewed for a new period. No billing is connected to this account, so nothing was charged.",
    planSetPriceCents(state, b.cycle),
  );
  return true;
}

/** Read the account's plan + billing state, applying any due lifecycle step. */
export async function getBillingState(userId: string): Promise<PlanState | null> {
  const u = await loadUser(userId);
  if (!u) return null;
  const state = parsePlan(u.plan);
  // Webhooks keep a Stripe subscription in step; only ask Stripe directly when
  // the saved period has run out (a missed webhook), before any local close.
  const b = state.billing;
  if (b.processor === "stripe" && b.stripeSubscriptionId && stripeBillingConnected() && b.periodEnd && new Date(b.periodEnd) <= new Date()) {
    const before = JSON.stringify(state);
    await syncStripeMirror(state).catch(() => undefined);
    if (JSON.stringify(state) !== before) await save(userId, state);
    if (b.periodEnd && new Date(b.periodEnd) > new Date()) return state;
  }
  if (processBilling(state)) await save(userId, state);
  return state;
}

// ---------------------------------------------------------------------------
// Stripe (only used when STRIPE_SECRET_KEY is set). All calls go through
// stripeRequest in processors.ts, which honours STRIPE_API_BASE for tests.
// ---------------------------------------------------------------------------

type StripeObj = Record<string, unknown>;
type PlanItemKind = "plan" | "video" | "campaigns" | "storage";
type PaidAddOns = { extraVideoHours: number; extraCampaignBlocks: number; extraStorageBlocks?: number };

const PLAN_PRODUCT_ID = "pixora_plan";

function intervalOf(cycle: "monthly" | "annual"): "month" | "year" {
  return cycle === "annual" ? "year" : "month";
}

/** Price of one unit of a subscription line for one period, in cents. */
export function planItemUnitCents(kind: PlanItemKind, cycle: "monthly" | "annual"): number {
  const months = cycle === "annual" ? 12 : 1;
  if (kind === "plan") return planSetPriceCents(PAID_TIERS, cycle);
  if (kind === "video") return ADD_ON_PRICES.videoHour * months;
  if (kind === "storage") return ADD_ON_PRICES.storageBlock * months;
  return ADD_ON_PRICES.campaignBlock * months;
}

/** The Stripe line items a subscription should carry: the plan, plus paid add-ons with quantities. */
export function subscriptionLines(addOns: PaidAddOns, cycle: "monthly" | "annual") {
  const lines: { kind: PlanItemKind; quantity: number; unitCents: number }[] = [{ kind: "plan", quantity: 1, unitCents: planItemUnitCents("plan", cycle) }];
  if (addOns.extraVideoHours > 0) lines.push({ kind: "video", quantity: addOns.extraVideoHours, unitCents: planItemUnitCents("video", cycle) });
  if (addOns.extraCampaignBlocks > 0) lines.push({ kind: "campaigns", quantity: addOns.extraCampaignBlocks, unitCents: planItemUnitCents("campaigns", cycle) });
  const storage = addOns.extraStorageBlocks ?? 0;
  if (storage > 0) lines.push({ kind: "storage", quantity: storage, unitCents: planItemUnitCents("storage", cycle) });
  return lines;
}

/** Find or create the one Stripe product that carries Pixora's prices. */
async function stripeProductId(): Promise<string> {
  try {
    const found = await stripeRequest(`products/${PLAN_PRODUCT_ID}`, {}, { method: "GET" });
    if (typeof found.id === "string") return found.id;
  } catch {
    /* not created yet */
  }
  const created = await stripeRequest("products", { id: PLAN_PRODUCT_ID, name: "Pixora", description: "Pixora plan and add-ons" });
  return created.id as string;
}

/** Find or create the recurring price for a line (Stripe prices cannot be edited, so each amount gets its own lookup key). */
async function stripePriceId(kind: PlanItemKind, cycle: "monthly" | "annual"): Promise<string> {
  const amount = planItemUnitCents(kind, cycle);
  const lookup = `pixora_${kind}_${intervalOf(cycle)}_${amount}`;
  const found = await stripeRequest("prices", { lookup_keys: [lookup], active: "true", limit: 1 }, { method: "GET" });
  const data = (found.data as StripeObj[] | undefined) ?? [];
  if (data.length && typeof data[0].id === "string") return data[0].id;
  const price = await stripeRequest("prices", {
    product: await stripeProductId(),
    currency: "usd",
    unit_amount: amount,
    recurring: { interval: intervalOf(cycle) },
    lookup_key: lookup,
    nickname: lookup,
    metadata: { pixora: kind },
  });
  return price.id as string;
}

function itemKind(item: StripeObj): PlanItemKind | "" {
  const price = (item.price ?? {}) as { metadata?: Record<string, string>; lookup_key?: string };
  const k = price.metadata?.pixora || (price.lookup_key || "").split("_")[1] || "";
  return k === "plan" || k === "video" || k === "campaigns" || k === "storage" ? k : "";
}

/** Copy what Stripe says about a subscription into the local plan state. Returns true when anything changed. */
export function applyStripeSubscription(state: PlanState, sub: StripeObj): boolean {
  const before = JSON.stringify({ g: state.gallery, w: state.website, s: state.studio, b: { ...state.billing, history: [] } });
  const b = state.billing;
  const status = typeof sub.status === "string" ? sub.status : "";
  const items = ((sub.items as { data?: StripeObj[] } | undefined)?.data ?? []) as StripeObj[];
  // Stripe puts the period on the subscription (older API versions) or on its items (newer ones).
  const first = items[0] ?? {};
  const pStart = typeof sub.current_period_start === "number" ? sub.current_period_start : typeof first.current_period_start === "number" ? first.current_period_start : null;
  const pEnd = typeof sub.current_period_end === "number" ? sub.current_period_end : typeof first.current_period_end === "number" ? first.current_period_end : null;
  if (pStart) b.periodStart = new Date((pStart as number) * 1000).toISOString();
  if (pEnd) b.periodEnd = new Date((pEnd as number) * 1000).toISOString();
  b.processor = "stripe";
  if (typeof sub.id === "string") b.stripeSubscriptionId = sub.id;
  if (typeof sub.customer === "string") b.stripeCustomerId = sub.customer;

  if (status === "canceled" || status === "unpaid" || status === "incomplete_expired") {
    state.gallery = "free";
    state.website = "free";
    state.studio = "free";
    b.status = "CLOSED";
    b.cancelAtPeriodEnd = false;
    b.stripeSubscriptionId = "";
    b.addOns.extraVideoHours = 0;
    b.addOns.extraCampaignBlocks = 0;
    b.addOns.extraStorageBlocks = 0;
  } else if (status === "active" || status === "trialing" || status === "past_due") {
    state.gallery = PAID_TIERS.gallery;
    state.website = PAID_TIERS.website;
    state.studio = PAID_TIERS.studio;
    b.status = "ACTIVE";
    b.cancelAtPeriodEnd = sub.cancel_at_period_end === true;
    b.autoRenew = !b.cancelAtPeriodEnd;
    b.pending = null;
    let video = 0;
    let campaigns = 0;
    let storage = 0;
    for (const it of items) {
      const kind = itemKind(it);
      const qty = typeof it.quantity === "number" ? it.quantity : 1;
      const recurring = ((it.price ?? {}) as { recurring?: { interval?: string } }).recurring;
      if (kind === "plan" && recurring?.interval) b.cycle = recurring.interval === "year" ? "annual" : "monthly";
      if (kind === "video") video = qty;
      if (kind === "campaigns") campaigns = qty;
      if (kind === "storage") storage = qty;
    }
    if (items.some((it) => itemKind(it) !== "")) {
      b.addOns.extraVideoHours = video;
      b.addOns.extraCampaignBlocks = campaigns;
      b.addOns.extraStorageBlocks = storage;
    }
  }
  return before !== JSON.stringify({ g: state.gallery, w: state.website, s: state.studio, b: { ...b, history: [] } });
}

/** Mirror a live Stripe subscription's period and status into local state. */
async function syncStripeMirror(state: PlanState) {
  const b = state.billing;
  if (!b.stripeSubscriptionId) return;
  const sub = await stripeRequest(`subscriptions/${b.stripeSubscriptionId}`, {}, { method: "GET" });
  applyStripeSubscription(state, sub);
}

/** Which account a Stripe subscription belongs to: its metadata first, then a search of saved plan states. */
async function userForSubscription(subId: string, metaUserId?: string) {
  if (metaUserId) {
    const u = await loadUser(metaUserId);
    if (u) return u;
  }
  if (!subId) return null;
  return db.user.findFirst({ where: { plan: { contains: `"stripeSubscriptionId":"${subId}"` } }, select: { id: true, email: true, name: true, plan: true } });
}

/** Webhook: customer.subscription.created / updated / deleted. */
export async function syncSubscriptionEvent(sub: StripeObj, deleted = false): Promise<string> {
  const meta = (sub.metadata ?? {}) as Record<string, string>;
  const u = await userForSubscription(String(sub.id ?? ""), meta.userId);
  if (!u) return "no matching account";
  const state = parsePlan(u.plan);
  const wasActive = state.billing.status === "ACTIVE";
  const wasCancelling = state.billing.cancelAtPeriodEnd;
  // A different, newer subscription already owns this account: ignore stale events.
  if (state.billing.stripeSubscriptionId && state.billing.stripeSubscriptionId !== sub.id && state.billing.status === "ACTIVE") return "stale subscription";
  const changed = applyStripeSubscription(state, deleted ? { ...sub, status: "canceled" } : sub);
  if (!changed) return "no change";
  const b = state.billing;
  if (b.status === "CLOSED" && wasActive) {
    pushHistory(b, "CLOSE", "The subscription ended in Stripe, so the account moved to the Free plan.");
    await notify(u.id, "SYSTEM", "Your Pixora plan has ended", "Your account is now on the Free plan. You can subscribe again any time.", "/settings/plan");
  } else if (b.status === "ACTIVE" && !wasActive) {
    pushHistory(b, "SUBSCRIBE", "Subscription started through Stripe.", planSetPriceCents(state, b.cycle));
  } else if (b.cancelAtPeriodEnd && !wasCancelling) {
    pushHistory(b, "CANCEL", `Cancellation scheduled. The plan stays active until ${b.periodEnd ? new Date(b.periodEnd).toLocaleDateString() : "the end of the period"}.`);
  } else if (!b.cancelAtPeriodEnd && wasCancelling) {
    pushHistory(b, "REACTIVATE", "Cancellation undone. The subscription will renew as normal.");
  }
  await save(u.id, state);
  return `plan ${b.status.toLowerCase()}`;
}

/** Webhook: invoice.paid / invoice.payment_failed for a plan subscription. */
export async function recordSubscriptionInvoice(inv: StripeObj, paid: boolean): Promise<string> {
  const parent = (inv.parent ?? {}) as { subscription_details?: { subscription?: string; metadata?: Record<string, string> } };
  const subId = typeof inv.subscription === "string" ? inv.subscription : parent.subscription_details?.subscription || "";
  const details = (inv.subscription_details ?? parent.subscription_details ?? {}) as { metadata?: Record<string, string> };
  if (!subId) return "not a subscription invoice";
  const u = await userForSubscription(subId, details.metadata?.userId);
  if (!u) return "no matching account";
  const state = parsePlan(u.plan);
  const b = state.billing;
  const amount = typeof inv.amount_paid === "number" && paid ? inv.amount_paid : typeof inv.amount_due === "number" ? inv.amount_due : 0;
  if (paid) {
    const reason = inv.billing_reason === "subscription_create" ? "First payment received." : inv.billing_reason === "subscription_update" ? "Plan change charged with proration." : "Subscription renewed.";
    pushHistory(b, "RENEW", `${reason} Stripe charged ${fmt(amount)}.`, amount);
  } else {
    pushHistory(b, "PAYMENT_FAILED", `Stripe could not charge ${fmt(amount)} for your plan. Update your card from Manage billing to keep your plan.`, 0);
    await notify(u.id, "SYSTEM", "Your plan payment did not go through", "Update your card in Settings > Plan > Manage billing so your plan stays active.", "/settings/plan");
  }
  await save(u.id, state);
  // Plans build (P20): the first paid invoice also settles refer-a-friend credit (safe to repeat).
  if (paid && inv.billing_reason === "subscription_create") await import("./referrals").then((m) => m.onSubscribed(u.id)).catch(() => undefined);
  return paid ? "invoice recorded" : "failed payment recorded";
}

/** Stripe's own billing page for this account (update card, receipts, cancel). */
export async function billingPortalUrl(userId: string, origin: string): Promise<{ url: string } | { error: string }> {
  const u = await loadUser(userId);
  if (!u) return { error: "Account not found" };
  const b = parsePlan(u.plan).billing;
  if (!stripeBillingConnected()) return { error: "Payments not connected yet" };
  if (!b.stripeCustomerId) return { error: "Subscribe first, then you can manage billing here." };
  return createBillingPortal(b.stripeCustomerId, `${origin}/settings/plan`);
}

/** Bring a live subscription's line items in line with the wanted cycle and add-ons, with proration. */
async function updateStripeItems(state: PlanState, cycle: "monthly" | "annual", addOns: PaidAddOns) {
  const b = state.billing;
  const sub = await stripeRequest(`subscriptions/${b.stripeSubscriptionId}`, {}, { method: "GET" });
  const current = (((sub.items as { data?: StripeObj[] } | undefined)?.data ?? []) as StripeObj[]).map((it) => ({ id: String(it.id), kind: itemKind(it) }));
  const wanted = subscriptionLines(addOns, cycle);
  const items: Record<string, unknown>[] = [];
  for (const w of wanted) {
    const have = current.find((c) => c.kind === w.kind);
    const price = await stripePriceId(w.kind, cycle);
    items.push(have ? { id: have.id, price, quantity: w.quantity } : { price, quantity: w.quantity });
  }
  for (const c of current) {
    if (c.kind !== "" && !wanted.some((w) => w.kind === c.kind)) items.push({ id: c.id, deleted: "true" });
  }
  // A subscription made before item kinds were tagged: swap its first item for the plan price.
  if (!current.some((c) => c.kind === "plan") && current.length) {
    items[0] = { ...items[0], id: current[0].id };
  }
  const updated = await stripeRequest(`subscriptions/${b.stripeSubscriptionId}`, { items, proration_behavior: "create_prorations" });
  applyStripeSubscription(state, updated);
}

// ---------------------------------------------------------------------------
// Subscribe / change with proration
// ---------------------------------------------------------------------------

export interface ChangePreview {
  currentPriceCents: number;
  newPriceCents: number;
  creditCents: number;
  dueCents: number;
  netCents: number;
  cycleChanged: boolean;
  periodEnd: string | null;
}

export function previewChange(state: PlanState, target: TierSet, cycle: "monthly" | "annual"): ChangePreview {
  const b = state.billing;
  const currentPrice = planSetPriceCents(state, b.cycle);
  const newPrice = planSetPriceCents(target, cycle);
  if (b.status !== "ACTIVE" || !b.periodStart || !b.periodEnd) {
    return { currentPriceCents: currentPrice, newPriceCents: newPrice, creditCents: 0, dueCents: newPrice, netCents: newPrice, cycleChanged: cycle !== b.cycle, periodEnd: b.periodEnd };
  }
  const cycleChanged = cycle !== b.cycle;
  const p = prorate({
    currentPriceCents: currentPrice,
    newPriceCents: newPrice,
    periodStartMs: new Date(b.periodStart).getTime(),
    periodEndMs: new Date(b.periodEnd).getTime(),
    nowMs: Date.now(),
    cycleChanged,
  });
  return { currentPriceCents: currentPrice, newPriceCents: newPrice, creditCents: p.creditCents, dueCents: p.dueCents, netCents: p.netCents, cycleChanged, periodEnd: b.periodEnd };
}

function applyTiers(state: PlanState, target: TierSet) {
  state.gallery = target.gallery;
  state.website = target.website;
  state.studio = target.studio;
}

/**
 * Subscribe a free account through Stripe Checkout, or change a real Stripe
 * subscription with proration. Throws UnpaidChangeError rather than granting
 * a paid tier when no verified payment path applies.
 */
export async function subscribeOrChange(
  userId: string,
  target: TierSet,
  cycle: "monthly" | "annual",
  origin: string,
): Promise<{ ok: true; url?: string; simulated?: boolean; state: PlanState }> {
  const u = await loadUser(userId);
  if (!u) throw new Error("Account not found");
  const state = parsePlan(u.plan);
  processBilling(state);
  const b = state.billing;
  const newPrice = planSetPriceCents(target, cycle);

  // Downgrading everything to Free is a cancellation: paid access runs to
  // the end of the period, per the policy (no refunds).
  if (newPrice === 0) {
    if (b.status === "ACTIVE" && b.processor === "stripe" && b.stripeSubscriptionId) {
      return { ok: true, state: await cancelSubscription(userId) };
    }
    if (b.status === "ACTIVE") {
      b.cancelAtPeriodEnd = true;
      pushHistory(b, "CANCEL", `Downgrade to the Free plans scheduled for ${b.periodEnd ? new Date(b.periodEnd).toLocaleDateString() : "the end of the period"}. No refund is due under the cancellation policy.`);
      await save(userId, state);
      return { ok: true, simulated: b.processor !== "stripe", state };
    }
    applyTiers(state, target);
    await save(userId, state);
    return { ok: true, simulated: true, state };
  }

  // Stripe Checkout for a brand new subscription: the plan plus any add-ons
  // already chosen, as separate line items.
  if (stripeBillingConnected() && !(b.status === "ACTIVE" && b.processor === "stripe" && b.stripeSubscriptionId)) {
    const lines = subscriptionLines(b.addOns, cycle);
    const line_items: Record<string, unknown>[] = [];
    for (const l of lines) line_items.push({ price: await stripePriceId(l.kind, cycle), quantity: l.quantity });
    const meta = { kind: "plan", userId, cycle };
    const session = await stripeRequest("checkout/sessions", {
      mode: "subscription",
      line_items,
      ...(b.stripeCustomerId ? { customer: b.stripeCustomerId } : { customer_email: u.email }),
      client_reference_id: userId,
      metadata: meta,
      subscription_data: { metadata: meta },
      success_url: `${origin}/api/account/billing/return?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/settings/plan?billing=cancelled`,
    });
    b.pending = { ...target, cycle, sessionId: session.id as string };
    await save(userId, state);
    return { ok: true, url: session.url as string, state };
  }

  // Changing a live Stripe subscription (monthly <-> yearly): swap the prices
  // and let Stripe work out the proration on the next invoice.
  if (stripeBillingConnected() && b.processor === "stripe" && b.stripeSubscriptionId) {
    const preview = previewChange(state, target, cycle);
    if (b.cancelAtPeriodEnd) {
      await stripeRequest(`subscriptions/${b.stripeSubscriptionId}`, { cancel_at_period_end: "false" });
      b.cancelAtPeriodEnd = false;
    }
    await updateStripeItems(state, cycle, b.addOns);
    applyTiers(state, target);
    b.cycle = cycle;
    pushHistory(b, "CHANGE", `Billing changed to ${cycle === "annual" ? "yearly" : "monthly"} through Stripe with proration.`, preview.netCents);
    await save(userId, state);
    return { ok: true, state };
  }

  // No verified payment path applies (for example an active subscription
  // that was never set up through Stripe), so paid tiers must not change.
  throw new UnpaidChangeError("This plan can't be changed online because it has no Stripe subscription.");
}

function fmt(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/**
 * Activate a plan from a completed Stripe Checkout session. Called from the
 * return page (session id only, checked with Stripe) and from the
 * checkout.session.completed webhook (verified session passed in). Safe to
 * run twice.
 */
export async function activateStripeCheckout(userId: string, sessionId: string, verified?: StripeObj): Promise<boolean> {
  const u = await loadUser(userId);
  if (!u) return false;
  const state = parsePlan(u.plan);
  const b = state.billing;
  const session = verified ?? (await stripeRequest(`checkout/sessions/${encodeURIComponent(sessionId)}`, {}, { method: "GET" }));
  if (session.mode !== "subscription") return false;
  // The session must belong to this account.
  const meta = (session.metadata ?? {}) as Record<string, string>;
  if (session.client_reference_id !== userId && meta.userId !== userId) return false;
  if (session.payment_status !== "paid" && session.status !== "complete") return false;
  const subId = typeof session.subscription === "string" ? session.subscription : "";
  if (b.status === "ACTIVE" && b.processor === "stripe" && b.stripeSubscriptionId === subId) return true;
  const cycle: "monthly" | "annual" = meta.cycle === "monthly" ? "monthly" : meta.cycle === "annual" ? "annual" : b.pending?.cycle ?? "monthly";
  applyTiers(state, PAID_TIERS);
  b.status = "ACTIVE";
  b.cycle = cycle;
  b.processor = "stripe";
  b.stripeCustomerId = typeof session.customer === "string" ? session.customer : b.stripeCustomerId;
  b.stripeSubscriptionId = subId;
  b.periodStart = new Date().toISOString();
  b.periodEnd = periodEndFor(new Date(), b.cycle).toISOString();
  b.cancelAtPeriodEnd = false;
  b.autoRenew = true;
  b.pending = null;
  pushHistory(b, "SUBSCRIBE", "Subscribed through Stripe Checkout.", typeof session.amount_total === "number" ? session.amount_total : planSetPriceCents(state, b.cycle));
  // Pick up the exact period and line items when Stripe has them ready.
  if (subId) await syncStripeMirror(state).catch(() => undefined);
  await save(userId, state);
  // Plans build (P20): first paid plan. Refer-a-friend credit for both sides.
  await import("./referrals").then((m) => m.onSubscribed(userId)).catch(() => undefined);
  return true;
}

// ---------------------------------------------------------------------------
// Cancel / reactivate / auto renew / add-ons
// ---------------------------------------------------------------------------

export async function cancelSubscription(userId: string): Promise<PlanState> {
  const state = await getBillingState(userId);
  if (!state) throw new Error("Account not found");
  const b = state.billing;
  if (b.status === "ACTIVE") {
    b.cancelAtPeriodEnd = true;
    if (b.processor === "stripe" && b.stripeSubscriptionId) {
      await stripeRequest(`subscriptions/${b.stripeSubscriptionId}`, { cancel_at_period_end: "true" });
      b.autoRenew = false;
    }
    pushHistory(
      b,
      "CANCEL",
      `Cancellation scheduled. Paid plans stay active until ${b.periodEnd ? new Date(b.periodEnd).toLocaleDateString() : "the end of the period"}, then the account moves to the Free plans. No refund is due under the cancellation policy.`,
    );
    await save(userId, state);
  }
  return state;
}

export async function reactivateSubscription(userId: string): Promise<PlanState> {
  const state = await getBillingState(userId);
  if (!state) throw new Error("Account not found");
  const b = state.billing;
  if (b.status === "ACTIVE" && b.cancelAtPeriodEnd) {
    b.cancelAtPeriodEnd = false;
    if (b.processor === "stripe" && b.stripeSubscriptionId) {
      await stripeRequest(`subscriptions/${b.stripeSubscriptionId}`, { cancel_at_period_end: "false" });
      b.autoRenew = true;
    }
    pushHistory(b, "REACTIVATE", "Cancellation undone. The subscription will renew as normal.");
    await save(userId, state);
  }
  return state;
}

export async function setAutoRenew(userId: string, value: boolean): Promise<PlanState> {
  const state = await getBillingState(userId);
  if (!state) throw new Error("Account not found");
  const sb = state.billing;
  if (sb.processor === "stripe" && sb.stripeSubscriptionId && sb.status === "ACTIVE") {
    // With Stripe, turning auto renew off is the same as cancelling at period end.
    return value ? reactivateSubscription(userId) : cancelSubscription(userId);
  }
  state.billing.autoRenew = value;
  pushHistory(state.billing, "AUTORENEW", value ? "Auto renewal turned on." : "Auto renewal turned off. The plans will drop to Free at the end of the paid period.");
  await save(userId, state);
  return state;
}

export async function setAddOn(
  userId: string,
  key: "editor" | "extraVideoHours" | "extraCampaignBlocks" | "extraStorageBlocks",
  value: boolean | number,
): Promise<PlanState> {
  const state = await getBillingState(userId);
  if (!state) throw new Error("Account not found");
  const b = state.billing;
  const before = addOnsMonthlyCents(b);
  if (key === "extraStorageBlocks") {
    const blocks = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
    // Never let someone remove storage they are using: the files would be over the limit.
    if (blocks < (b.addOns.extraStorageBlocks ?? 0)) {
      const { storageUsage, storageLimitBytes, formatStorage } = await import("./storage-meter");
      const usage = await storageUsage(userId);
      const newLimit = storageLimitBytes({ ...state, billing: { ...b, addOns: { ...b.addOns, extraStorageBlocks: blocks } } });
      if (usage.usedBytes > newLimit) {
        throw new UnpaidChangeError(`You are using ${formatStorage(usage.usedBytes)}, which is more than the ${formatStorage(newLimit)} you would have left. Free up space in Storage first, then remove the extra storage.`);
      }
    }
    b.addOns.extraStorageBlocks = blocks;
  }
  if (key === "editor") b.addOns.editor = value === true;
  if (key === "extraVideoHours") b.addOns.extraVideoHours = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  if (key === "extraCampaignBlocks") b.addOns.extraCampaignBlocks = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  const after = addOnsMonthlyCents(b);
  const viaStripe = key !== "editor" && stripeBillingConnected() && b.status === "ACTIVE" && b.processor === "stripe" && !!b.stripeSubscriptionId;
  if (viaStripe) {
    // Paid add-ons are line items on the Stripe subscription; Stripe prorates the change.
    const wanted = { extraVideoHours: b.addOns.extraVideoHours, extraCampaignBlocks: b.addOns.extraCampaignBlocks, extraStorageBlocks: b.addOns.extraStorageBlocks ?? 0 };
    await updateStripeItems(state, b.cycle, wanted);
    b.addOns.extraVideoHours = wanted.extraVideoHours;
    b.addOns.extraCampaignBlocks = wanted.extraCampaignBlocks;
    b.addOns.extraStorageBlocks = wanted.extraStorageBlocks;
  } else if (after > before && !planSwitchAllowed()) {
    // Adding needs a paid route; removing is always fine.
    throw new UnpaidChangeError(
      !stripeBillingConnected()
        ? "Payments not connected yet. Add-ons can be bought once Stripe is connected."
        : key === "editor"
          ? "The Photo Editor add-on is not for sale yet."
          : "Add-ons are added to your Pixora subscription. Subscribe to the Pixora plan first, then add them here."
    );
  }
  const label =
    key === "editor"
      ? b.addOns.editor
        ? "Photo Editor add-on activated"
        : "Photo Editor add-on removed"
      : key === "extraStorageBlocks"
        ? `Extra storage set to ${b.addOns.extraStorageBlocks ?? 0} TB on top of your plan`
      : key === "extraVideoHours"
        ? `Extra video add-on set to ${b.addOns.extraVideoHours} hour${b.addOns.extraVideoHours === 1 ? "" : "s"} a month`
        : `Extra email campaigns add-on set to ${b.addOns.extraCampaignBlocks} block${b.addOns.extraCampaignBlocks === 1 ? "" : "s"} (5,000 sends each) a month`;
  pushHistory(
    b,
    "ADDON",
    viaStripe
      ? `${label}. Stripe adds the prorated difference to your next invoice. Add-ons now total ${fmt(after)} a month.`
      : `${label}. No billing is connected to this account, so nothing was charged. Add-ons now total ${fmt(after)} a month.`,
    after - before,
  );
  await save(userId, state);
  return state;
}

// ---------------------------------------------------------------------------
// Studio Manager Volume plan (researched $48/$64/$96 a month billed
// annually). Confers the IP allowlist and, per the research, unlimited
// login sessions and no bandwidth restrictions; Pixora never meters
// sessions or bandwidth for anyone, so the allowlist is the working part.
// Simulated while billing is parked.
// ---------------------------------------------------------------------------

export async function setVolume(
  userId: string,
  volume: "" | "volume2" | "volume5" | "volume10",
): Promise<PlanState> {
  const state = await getBillingState(userId);
  if (!state) throw new Error("Account not found");
  // Volume plans have no payment path yet: only a step down is allowed.
  const terabytes = (v: string) => Number(v.replace("volume", "")) || 0;
  if (terabytes(volume) > terabytes(state.billing.volume) && !planSwitchAllowed()) {
    throw new UnpaidChangeError("Volume plans can't be purchased yet because payments are not enabled.");
  }
  state.billing.volume = volume;
  pushHistory(
    state.billing,
    "VOLUME",
    volume
      ? `Studio Manager Volume plan set to ${volume.replace("volume", "")} TB. No billing is connected to this account, so nothing was charged. IP whitelisting is now available in Settings > Security.`
      : "Studio Manager Volume plan removed. The IP allowlist stays saved but is no longer enforced.",
  );
  await save(userId, state);
  return state;
}

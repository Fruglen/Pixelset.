import { randomBytes } from "crypto";
import { db } from "./db";
import { parsePlan } from "./plans";
import { stripeRequest } from "./processors";
import { notify } from "./notify";

// Plans build 2026-12-11 (P20): refer a friend. A friend who signs up through
// a photographer's link is remembered; when that friend first pays for a
// plan, both accounts get $20 of credit. The credit is put on each account's
// Stripe balance, so Stripe takes it off the next plan invoice by itself.
// An account with no Stripe customer yet (still on Free) keeps its credit
// waiting and gets it the moment it subscribes.

export const REFERRAL_CREDIT_CENTS = 2000;

export async function ensureReferralCode(user: { id: string; referralCode: string | null; businessName: string; name: string }): Promise<string> {
  if (user.referralCode) return user.referralCode;
  const base = (user.businessName || user.name || "friend").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 12) || "friend";
  for (let i = 0; i < 5; i++) {
    const code = `${base}-${randomBytes(3).toString("hex")}`;
    const won = await db.user.updateMany({ where: { id: user.id, referralCode: null }, data: { referralCode: code } }).catch(() => ({ count: 0 }));
    if (won.count === 1) return code;
    const now = await db.user.findUnique({ where: { id: user.id }, select: { referralCode: true } });
    if (now?.referralCode) return now.referralCode;
  }
  return "";
}

/** Who a referral code belongs to, for the sign-up page. */
export async function referrerFor(code: string): Promise<{ id: string; name: string } | null> {
  const clean = code.trim().toLowerCase().slice(0, 40);
  if (!clean) return null;
  const u = await db.user.findUnique({ where: { referralCode: clean }, select: { id: true, name: true, businessName: true } });
  return u ? { id: u.id, name: u.businessName || u.name } : null;
}

/** Remember who invited a brand-new account. */
export async function recordReferral(newUserId: string, code: string): Promise<boolean> {
  const referrer = await referrerFor(code);
  if (!referrer || referrer.id === newUserId) return false;
  try {
    await db.referral.create({ data: { referrerId: referrer.id, referredUserId: newUserId } });
    await db.user.update({ where: { id: newUserId }, data: { referredById: referrer.id } });
    await notify(referrer.id, "SYSTEM", "A friend joined with your link", "You both get $20 of credit when they subscribe to a paid plan.", "/settings/refer").catch(() => undefined);
    return true;
  } catch {
    return false; // already recorded
  }
}

async function customerOf(userId: string): Promise<string> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { plan: true } });
  return parsePlan(u?.plan).billing.stripeCustomerId || "";
}

/** Put credit on an account's Stripe balance. Returns Stripe's reference, or "" when it has to wait. */
async function giveCredit(userId: string, key: string, why: string): Promise<string> {
  const customer = await customerOf(userId);
  if (!customer || !process.env.STRIPE_SECRET_KEY) return "";
  const out = await stripeRequest(
    `customers/${encodeURIComponent(customer)}/balance_transactions`,
    { amount: -REFERRAL_CREDIT_CENTS, currency: "usd", description: why },
    { idempotencyKey: key }
  );
  return String(out.id ?? "");
}

/**
 * Called when an account's first plan payment is confirmed. Credits the new
 * subscriber and the friend who invited them, and pays out any credit this
 * account was itself waiting for. Safe to call more than once.
 */
export async function onSubscribed(userId: string): Promise<string[]> {
  const done: string[] = [];
  // 1. This account was invited by someone.
  const mine = await db.referral.findUnique({ where: { referredUserId: userId } });
  if (mine && mine.status === "SIGNED_UP") {
    const won = await db.referral.updateMany({ where: { id: mine.id, status: "SIGNED_UP" }, data: { status: "SUBSCRIBED", creditCents: REFERRAL_CREDIT_CENTS } });
    if (won.count === 1) {
      const friend = await giveCredit(userId, `referral-${mine.id}-friend`, "Welcome credit: you joined through a friend's link").catch(() => "");
      if (friend) {
        done.push(`friend ${friend}`);
        await notify(userId, "SYSTEM", "$20 credit added", "Thanks for joining through a friend's link. It comes off your next plan invoice.", "/settings/plan").catch(() => undefined);
      }
      await db.referral.update({ where: { id: mine.id }, data: { note: friend ? `friend ${friend}` : "friend credit waiting" } });
    }
  }
  // 2. Credit owed to this account for friends it invited, now that it may have a Stripe customer.
  done.push(...(await payReferrer(userId)));
  // 3. The friend who invited this account may be owed their side.
  if (mine) done.push(...(await payReferrer(mine.referrerId)));
  return done;
}

/** Pay a referrer everything they are owed for friends who have subscribed. */
export async function payReferrer(referrerId: string): Promise<string[]> {
  const owed = await db.referral.findMany({ where: { referrerId, status: "SUBSCRIBED" } });
  const done: string[] = [];
  for (const r of owed) {
    const ref = await giveCredit(referrerId, `referral-${r.id}-referrer`, "Refer a friend credit").catch(() => "");
    if (!ref) continue; // no Stripe customer yet: stays waiting
    const won = await db.referral.updateMany({ where: { id: r.id, status: "SUBSCRIBED" }, data: { status: "CREDITED", creditedAt: new Date(), note: `${r.note} referrer ${ref}`.trim() } });
    if (won.count === 1) {
      done.push(`referrer ${ref}`);
      await notify(referrerId, "SYSTEM", "$20 referral credit added", "A friend you invited subscribed. The credit comes off your next plan invoice.", "/settings/refer").catch(() => undefined);
    }
  }
  return done;
}

export async function referralSummary(userId: string) {
  const rows = await db.referral.findMany({ where: { referrerId: userId }, orderBy: { createdAt: "desc" }, take: 200 });
  const friends = await db.user.findMany({ where: { id: { in: rows.map((r) => r.referredUserId) } }, select: { id: true, name: true, businessName: true } });
  const nameOf = (id: string) => {
    const f = friends.find((x) => x.id === id);
    return f ? f.businessName || f.name : "A friend";
  };
  return {
    count: rows.length,
    earnedCents: rows.filter((r) => r.status === "CREDITED").reduce((s, r) => s + r.creditCents, 0),
    waitingCents: rows.filter((r) => r.status === "SUBSCRIBED").reduce((s, r) => s + r.creditCents, 0),
    rows: rows.map((r) => ({
      id: r.id,
      name: nameOf(r.referredUserId),
      joined: r.createdAt.toISOString().slice(0, 10),
      status: r.status === "CREDITED" ? "Subscribed. $20 credit added to your account." : r.status === "SUBSCRIBED" ? "Subscribed. Your $20 is waiting and is added when you are on a paid plan." : "Signed up. Not on a paid plan yet.",
    })),
  };
}

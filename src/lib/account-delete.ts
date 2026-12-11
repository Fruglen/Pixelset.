import { rm } from "fs/promises";
import path from "path";
import { Prisma } from "@prisma/client";
import { db } from "./db";
import { parsePlan } from "./plans";
import { hardDeleteCollection } from "./photo-trash";
import { stripeRequest } from "./processors";
import { deleteStored, isStoredUrl } from "./storage";
import { sendMail } from "./mailer";
import { ownershipWhere } from "./account-export";

// Plans build 2026-12-11 (P21): a photographer can delete their own account,
// by themselves, at once. Everything goes: galleries and every photo file,
// website, clients, bookings, invoices, store, team logins. The paid plan is
// cancelled with Stripe first so no later charge can happen. It cannot be
// undone, which is why the screen offers the full export first and asks for
// the password (and the two-step code when that is on).

/** Tables that hold an account's rows by a plain userId column (no database cascade). */
function plainUserTables(): string[] {
  return Prisma.dmmf.datamodel.models
    .filter((m) => m.name !== "User" && m.fields.some((f) => f.name === "userId" && f.kind === "scalar") && !m.fields.some((f) => f.kind === "object" && f.type === "User"))
    .map((m) => m.name);
}

export interface DeleteReport {
  ok: boolean;
  error?: string;
  galleries: number;
  files: number;
  planCancelled: boolean;
}

export async function deleteAccount(userId: string): Promise<DeleteReport> {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) return { ok: false, error: "Account not found", galleries: 0, files: 0, planCancelled: false };
  if (user.teamOwnerId) return { ok: false, error: "Only the account owner can delete the account.", galleries: 0, files: 0, planCancelled: false };

  // 1. Stop the paid plan, so nothing is charged after today.
  const billing = parsePlan(user.plan).billing;
  let planCancelled = false;
  // Any plan Stripe still holds is stopped, also one that is past due (Stripe
  // would keep retrying the card) or already set to end later.
  if (billing.processor === "stripe" && billing.stripeSubscriptionId) {
    if (!process.env.STRIPE_SECRET_KEY) {
      return { ok: false, error: "Your paid plan could not be cancelled because plan billing is not connected right now. Nothing was deleted. Please try again later.", galleries: 0, files: 0, planCancelled: false };
    }
    try {
      await stripeRequest(`subscriptions/${encodeURIComponent(billing.stripeSubscriptionId)}`, {}, { method: "DELETE" });
      planCancelled = true;
    } catch {
      return { ok: false, error: "Your paid plan could not be cancelled just now, so nothing was deleted. Please try again in a few minutes.", galleries: 0, files: 0, planCancelled: false };
    }
  }

  // 2. Photo files, gallery by gallery (local disk and cloud storage).
  const collections = await db.collection.findMany({ where: { userId }, select: { id: true } });
  for (const c of collections) await hardDeleteCollection(c).catch(() => undefined);

  // 3. Other stored files: logos, watermarks, website media, print designs.
  let files = 0;
  const loose: string[] = [user.brandLogoUrl, user.watermarkImageUrl, user.galleryFaviconUrl].filter((u): u is string => !!u);
  const media = await db.siteMedia.findMany({ where: { userId }, select: { url: true } }).catch(() => [] as { url: string }[]);
  loose.push(...media.map((m) => m.url));
  const designs = await db.storeDesign.findMany({ where: { userId }, select: { printFileUrl: true } }).catch(() => [] as { printFileUrl: string }[]);
  loose.push(...designs.map((d) => d.printFileUrl).filter(Boolean));
  for (const url of loose) {
    if (!isStoredUrl(url)) continue;
    await deleteStored(url).catch(() => undefined);
    files++;
  }
  await rm(path.join(process.cwd(), "public", "store-designs", userId), { recursive: true, force: true }).catch(() => undefined);

  // 4. Rows that do not cascade from the account row.
  const labWhere = ownershipWhere("LabOrder", userId);
  const labOrderIds = labWhere
    ? (await db.labOrder.findMany({ where: labWhere as never, select: { id: true } }).catch(() => [] as { id: string }[])).map((o) => o.id)
    : [];
  const client = db as unknown as Record<string, { deleteMany: (args: { where: { userId: string } }) => Promise<unknown> }>;
  for (const model of plainUserTables()) {
    const key = model.charAt(0).toLowerCase() + model.slice(1);
    await client[key]?.deleteMany({ where: { userId } }).catch(() => undefined);
  }
  // Lab order history points at its order by id only, so it goes by order id.
  if (labOrderIds.length) await db.labOrderEvent.deleteMany({ where: { labOrderId: { in: labOrderIds } } }).catch(() => undefined);
  await db.referral.deleteMany({ where: { OR: [{ referrerId: userId }, { referredUserId: userId }] } }).catch(() => undefined);
  await db.user.updateMany({ where: { referredById: userId }, data: { referredById: null } }).catch(() => undefined);

  // 5. Team logins, then the account itself (everything else cascades).
  await db.user.deleteMany({ where: { teamOwnerId: userId } });
  await db.user.delete({ where: { id: userId } });

  await sendMail({
    to: user.email,
    subject: "Your Pixora account has been deleted",
    pixoraBrand: true,
    text: `Hi ${user.name || "there"},\n\nYour Pixora account and everything in it has been deleted, as you asked: ${collections.length} ${collections.length === 1 ? "gallery" : "galleries"} with their photos, your website, clients, bookings, invoices and store.${planCancelled ? " Your paid plan was cancelled and will not be charged again." : ""}\n\nIf this was not you, reply to this email straight away.\n\nPixora`,
  }).catch(() => undefined);

  return { ok: true, galleries: collections.length, files, planCancelled };
}

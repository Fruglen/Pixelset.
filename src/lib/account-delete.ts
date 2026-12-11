import { Prisma } from "@prisma/client";
import { db } from "./db";
import { hardDeleteCollection } from "./photo-trash";
import { deleteStored, isStoredUrl } from "./storage";
import { ownershipWhere } from "./account-export";

// P21 account build 2026-12-11: self-serve account deletion (the GDPR "right
// to be forgotten"). Removes every gallery with its files, website media,
// team member logins and every row the account owns, then the account.

/** Models that hold a userId with no cascading relation to User. */
export function looseUserModels(): string[] {
  return Prisma.dmmf.datamodel.models
    .filter((m) => m.fields.some((f) => f.name === "userId" && f.kind === "scalar"))
    .filter((m) => !m.fields.some((f) => f.kind === "object" && f.type === "User" && f.relationFromFields?.includes("userId")))
    .map((m) => m.name);
}

/** A reason deletion has to wait, or "" when it can go ahead. */
export function deletionBlocker(subs: { status: string; stripeSubscriptionId: string; cancelAtPeriodEnd: boolean }[]): string {
  const renewing = subs.some(
    (s) => !!s.stripeSubscriptionId && (s.status === "ACTIVE" || s.status === "PAST_DUE") && !s.cancelAtPeriodEnd,
  );
  return renewing ? "Your paid plan is still set to renew. Cancel it in Settings > Plan first, so you aren't charged again, then come back here." : "";
}

function accessor(name: string) {
  return name.charAt(0).toLowerCase() + name.slice(1);
}

export async function deleteAccount(userId: string): Promise<{ galleries: number; files: number }> {
  let files = 0;
  // Lab order history rows point at their order by id only; find them before the orders go.
  const labWhere = ownershipWhere("LabOrder", userId);
  const labOrderIds = labWhere
    ? (await db.labOrder.findMany({ where: labWhere as never, select: { id: true } }).catch(() => [])).map((o) => o.id)
    : [];
  // Galleries with their photos and files, trashed ones included.
  const collections = await db.collection.findMany({ where: { userId }, select: { id: true } });
  for (const c of collections) await hardDeleteCollection(c).catch(() => undefined);
  // Website media files.
  const media = await db.siteMedia.findMany({ where: { userId }, select: { url: true } }).catch(() => []);
  for (const m of media) {
    if (isStoredUrl(m.url)) {
      await deleteStored(m.url).catch(() => undefined);
      files++;
    }
  }
  await db.$transaction(async (tx) => {
    const t = tx as unknown as Record<string, { deleteMany: (a: unknown) => Promise<unknown> }>;
    for (const name of looseUserModels()) {
      if (t[accessor(name)]) await t[accessor(name)].deleteMany({ where: { userId } });
    }
    if (labOrderIds.length) await tx.labOrderEvent.deleteMany({ where: { labOrderId: { in: labOrderIds } } });
    await tx.referral.deleteMany({ where: { OR: [{ referrerId: userId }, { referredUserId: userId }] } });
    // Team member logins belong to this studio and go with it.
    await tx.user.deleteMany({ where: { teamOwnerId: userId } });
    await tx.user.delete({ where: { id: userId } });
  }, { timeout: 60_000, maxWait: 10_000 });
  return { galleries: collections.length, files };
}

import Link from "next/link";
import { requirePageUser } from "@/lib/auth";
import { backfillStorage, formatStorage, storageByCollection, storageUsage } from "@/lib/storage-meter";
import { PLAN_STORAGE_LABEL } from "@/lib/pricing";

export const dynamic = "force-dynamic";

// Gallery build 2026-12-11 (G02, G09, G94): where the account's storage goes.
export default async function StoragePage() {
  const user = await requirePageUser();
  await backfillStorage(user.id);
  const [usage, rows] = await Promise.all([storageUsage(user.id), storageByCollection(user.id)]);
  const left = Math.max(0, usage.limitBytes - usage.usedBytes);
  const full = usage.usedBytes >= usage.limitBytes;
  const near = !full && usage.percent >= 90;
  const bar = full ? "bg-red-500" : near ? "bg-amber-500" : "bg-brand-500";
  const used = rows.filter((r) => r.bytes > 0 || r.items > 0);

  return (
    <div>
      <h1 className="font-display text-2xl mb-1">Storage</h1>
      <p className="text-sm text-neutral-500 mb-6">See how much space your photos and films use, and where it goes.</p>

      <div className="card p-5 mb-6">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-2xl font-medium">{formatStorage(usage.usedBytes)}</p>
            <p className="text-sm text-neutral-500">
              used of {formatStorage(usage.limitBytes)} · {formatStorage(left)} left
            </p>
          </div>
          <Link href="/settings/plan" className="btn-secondary min-h-[44px] inline-flex items-center">
            {usage.free ? `Get ${PLAN_STORAGE_LABEL} with Pixora` : "Add more storage"}
          </Link>
        </div>
        <div className="h-2.5 bg-neutral-100 rounded-full overflow-hidden mt-4" role="progressbar" aria-valuenow={usage.percent} aria-valuemin={0} aria-valuemax={100}>
          <div className={`h-full ${bar} rounded-full`} style={{ width: `${Math.max(usage.percent, usage.usedBytes > 0 ? 1 : 0)}%` }} />
        </div>
        {full && (
          <p className="text-sm text-red-700 mt-3">Your storage is full. New uploads are refused until you free up space or add more storage.</p>
        )}
        {near && <p className="text-sm text-amber-700 mt-3">You are close to your limit. Uploads that do not fit will be refused.</p>}
        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5 text-sm">
          <div className="rounded-lg bg-neutral-50 p-3">
            <dt className="text-neutral-500">Photos</dt>
            <dd className="font-medium">{formatStorage(usage.photoBytes)}</dd>
          </div>
          <div className="rounded-lg bg-neutral-50 p-3">
            <dt className="text-neutral-500">Films</dt>
            <dd className="font-medium">{formatStorage(usage.videoBytes)}</dd>
          </div>
          <div className="rounded-lg bg-neutral-50 p-3">
            <dt className="text-neutral-500">RAW originals</dt>
            <dd className="font-medium">
              {formatStorage(usage.rawBytes)}
              <span className="text-neutral-500 font-normal">
                {usage.rawLimitBytes > 0 ? ` of ${formatStorage(usage.rawLimitBytes)}` : " · RAW needs the Pixora plan"}
              </span>
            </dd>
          </div>
        </dl>
      </div>

      <h2 className="font-medium mb-2">By collection</h2>
      {used.length === 0 ? (
        <p className="text-sm text-neutral-500">Nothing stored yet. Upload photos to a collection and they will show here.</p>
      ) : (
        <div className="card divide-y divide-neutral-100">
          {used.map((r) => (
            <div key={r.id} className="flex items-center gap-3 px-4 py-3 min-h-[56px]">
              <div className="min-w-0 flex-1">
                <Link href={r.deletedAt ? "/collections/trash" : `/collections/${r.id}`} className="font-medium text-sm hover:underline block truncate">
                  {r.name}
                </Link>
                <p className="text-xs text-neutral-500">
                  {r.items} item{r.items === 1 ? "" : "s"}
                  {r.videoBytes > 0 ? ` · films ${formatStorage(r.videoBytes)}` : ""}
                  {r.rawBytes > 0 ? ` · RAW ${formatStorage(r.rawBytes)}` : ""}
                  {r.deletedAt ? " · in Trash (still counts until emptied)" : ""}
                </p>
              </div>
              <div className="w-24 sm:w-40 shrink-0">
                <div className="h-1.5 bg-neutral-100 rounded-full overflow-hidden">
                  <div className="h-full bg-brand-500 rounded-full" style={{ width: `${usage.usedBytes > 0 ? Math.max(2, Math.round((r.bytes / usage.usedBytes) * 100)) : 0}%` }} />
                </div>
              </div>
              <div className="w-20 text-right text-sm tabular-nums shrink-0">{formatStorage(r.bytes)}</div>
            </div>
          ))}
        </div>
      )}
      <p className="text-xs text-neutral-500 mt-4">
        Photos added by web link are not stored by Pixora and do not count. To free space, delete photos or collections and then empty the{" "}
        <Link href="/collections/trash" className="underline">
          Trash
        </Link>
        .
      </p>
    </div>
  );
}

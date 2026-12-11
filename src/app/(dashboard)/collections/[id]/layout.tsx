import { notFound } from "next/navigation";
import Link from "next/link";
import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/auth";
import { CollectionTabs } from "./tabs";
import PublishButton from "./publish-button";
import ShareButton from "./share-button";
import { resendConnected } from "@/lib/mailer";
import { processExpiryReminders } from "@/lib/expiry-reminders";

export const dynamic = "force-dynamic";

export default async function CollectionLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: { id: string };
}) {
  const user = (await requirePageUser());
  await processExpiryReminders(user.id).catch(() => []);
  const collection = await db.collection.findFirst({
    where: { id: params.id, userId: user.id },
    include: {
      _count: { select: { photos: { where: { deletedAt: null } } } },
      registrations: { select: { email: true } },
      contact: { select: { id: true, name: true, email: true } },
    },
  });
  if (!collection) notFound();

  const statusLabel =
    collection.status === "PRERELEASE" ? "Pre-release" : collection.status.toLowerCase();
  const expired = collection.expiresAt && collection.expiresAt < new Date();
  // GLE-221: header carries the cover thumbnail next to the title.
  let coverThumb: string | null = collection.coverImageUrl || null;
  if (!coverThumb && collection.coverPhotoId) {
    const coverPhoto = await db.photo.findUnique({
      where: { id: collection.coverPhotoId },
      select: { url: true },
    });
    coverThumb = coverPhoto?.url ?? null;
  }

  return (
    <div>
      <div className="flex items-start justify-between mb-1">
        <div>
          <Link href="/collections" className="text-xs text-neutral-500 hover:underline">
            ‹ Collections
          </Link>
          <div className="flex items-center gap-3 mt-1">
            {coverThumb ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={coverThumb} alt="" className="h-10 w-14 object-cover rounded" />
            ) : null}
            <h1 className="font-display text-2xl">{collection.name}</h1>
            <span className="text-[11px] font-medium uppercase tracking-wide bg-neutral-100 text-neutral-600 rounded-full px-2 py-0.5 capitalize">
              {expired ? "Expired" : statusLabel}
            </span>
          </div>
          <p className="text-sm text-neutral-500">
            {collection._count.photos} photos · /g/{collection.slug}
            {expired ? " · expired (hidden)" : ""}
            {collection.contact && (
              <>
                {" · Client: "}
                <Link href={`/studio/contacts/${collection.contact.id}`} className="hover:underline" data-testid="collection-client">
                  {collection.contact.name || collection.contact.email}
                </Link>
              </>
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <PublishButton
            collectionId={collection.id}
            status={collection.status}
            registrations={collection.registrations.map((r) => r.email)}
            mailConnected={resendConnected()}
          />
          <a href={`/g/${collection.slug}`} target="_blank" rel="noreferrer" className="btn-secondary">
            Preview
          </a>
          <ShareButton slug={collection.slug} status={collection.status} />
        </div>
      </div>
      <CollectionTabs id={collection.id} />
      <div className="mt-6">{children}</div>
    </div>
  );
}

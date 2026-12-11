import { notFound } from "next/navigation";
import Link from "next/link";
import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/auth";
import { CollectionTabs } from "./tabs";
import PublishButton from "./publish-button";
import ShareButton from "./share-button";
import { resendConnected } from "@/lib/mailer";
import { processExpiryReminders } from "@/lib/expiry-reminders";
import { processSalesEmails } from "@/lib/sales-emails";

export const dynamic = "force-dynamic";

export default async function CollectionLayout(
  props: {
    children: React.ReactNode;
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;

  const {
    children
  } = props;

  const user = (await requirePageUser());
  await processExpiryReminders(user.id).catch(() => []);
  await processSalesEmails(user.id).catch(() => []);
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
  // Mobile fix 2026-12-10: a photo cover uses the 640px preview rendition, not
  // the full original, for a 56px thumbnail.
  let coverThumb: string | null = collection.coverImageUrl || null;
  if (!coverThumb && collection.coverPhotoId) {
    const coverPhoto = await db.photo.findUnique({
      where: { id: collection.coverPhotoId },
      select: { id: true, url: true, mediaType: true },
    });
    coverThumb = coverPhoto ? (coverPhoto.mediaType === "IMAGE" && !/\.gif$/i.test(coverPhoto.url) ? `/api/preview/${coverPhoto.id}?w=640` : coverPhoto.url) : null;
  }

  return (
    <div>
      {/* Mobile fix 2026-12-10: the header stacks on phones; the action
          buttons wrap instead of squeezing the title into a sliver. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between mb-1">
        <div className="min-w-0">
          <Link href="/collections" className="text-xs text-neutral-500 hover:underline">
            ‹ Collections
          </Link>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1">
            {coverThumb ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={coverThumb} alt="" className="h-10 w-14 object-cover rounded" />
            ) : null}
            <h1 className="font-display text-2xl break-words">{collection.name}</h1>
            <span className="text-[11px] font-medium uppercase tracking-wide bg-neutral-100 text-neutral-600 rounded px-2 py-0.5 capitalize">
              {expired ? "Expired" : statusLabel}
            </span>
          </div>
          <p className="text-sm text-neutral-500 break-words">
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
        <div className="flex flex-wrap gap-2 shrink-0">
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

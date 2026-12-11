import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { formatCurrency, formatDateTime } from "@/lib/utils";
import ListsPanel from "./lists-panel";

export const dynamic = "force-dynamic";

// GLE-219: Pixieset's Activities sub-nav. Each view filters the existing
// activity data by type; Order / Store Activity read the collection's orders.
const VIEWS = [
  {
    id: "download",
    label: "Download Activity",
    types: ["DOWNLOAD", "DOWNLOAD_ALL"],
    empty: ["No gallery downloads yet", "When a guest downloads photos from this gallery, you'll see the activity here."],
  },
  {
    id: "favorite",
    label: "Favorite",
    types: ["FAVORITE", "UNFAVORITE", "LIST_CREATED", "LIST_SUBMITTED", "LIST_REOPENED"],
    empty: ["No favorites yet", "When a guest favorites photos in this gallery, you'll see the activity here."],
  },
  {
    id: "comment",
    label: "Comment",
    types: ["COMMENT"],
    empty: ["No comments yet", "When a guest comments on photos in this gallery, you'll see the activity here."],
  },
  {
    id: "registration",
    label: "Registration",
    types: ["EMAIL_REGISTRATION", "MARKETING_OPT_IN", "ACCESS_GROUP", "INVITE_SENT", "QUICK_SHARE_CREATED", "EXPIRY_REMINDER"],
    empty: ["No registrations yet", "When a guest registers their email to view this gallery, you'll see the activity here."],
  },
  {
    id: "order",
    label: "Order",
    types: [] as string[],
    empty: ["No orders yet", "When a guest places an order from this gallery, you'll see it here."],
  },
  {
    id: "view",
    label: "View",
    types: ["VIEW"],
    empty: ["No gallery views yet", "When a guest views this gallery, you'll see the activity here."],
  },
  {
    id: "store",
    label: "Store Activity",
    types: [] as string[],
    empty: ["No store activity yet", "When a guest shops from this gallery's store, you'll see the activity here."],
  },
] as const;

const TYPE_LABELS: Record<string, string> = {
  VIEW: "Gallery viewed",
  FAVORITE: "Photo favorited",
  UNFAVORITE: "Favorite removed",
  LIST_CREATED: "Favorite list created",
  DOWNLOAD: "Photo downloaded",
  DOWNLOAD_ALL: "Download All (ZIP)",
  COMMENT: "Comment added",
  EMAIL_REGISTRATION: "Email registered",
  INVITE_SENT: "Invite sent",
  QUICK_SHARE_CREATED: "Quick Share link created",
  LIST_SUBMITTED: "Favorite list sent to you",
  LIST_REOPENED: "Favorite list reopened",
  MARKETING_OPT_IN: "Marketing opt in",
  EXPIRY_REMINDER: "Expiry reminder email",
  ACCESS_GROUP: "Access group entered",
};

export default async function ActivitiesTab({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { view?: string };
}) {
  const user = (await getCurrentUser())!;
  const collection = await db.collection.findFirst({
    where: { id: params.id, userId: user.id },
  });
  if (!collection) notFound();

  const active = VIEWS.find((v) => v.id === searchParams.view) ?? VIEWS[0];
  const isOrders = active.id === "order" || active.id === "store";
  const [activities, registrations, optIns, lists, orders] = await Promise.all([
    active.types.length > 0
      ? db.activity.findMany({
          where: { collectionId: collection.id, type: { in: [...active.types] } },
          orderBy: { createdAt: "desc" },
          take: 200,
        })
      : Promise.resolve([]),
    active.id === "registration" ? db.emailRegistration.findMany({ where: { collectionId: collection.id }, orderBy: { createdAt: "desc" } }) : Promise.resolve([]),
    active.id === "registration" ? db.campaignOptIn.findMany({ where: { collectionId: collection.id }, orderBy: { createdAt: "desc" } }) : Promise.resolve([]),
    active.id === "favorite"
      ? db.favoriteList.findMany({
          where: { collectionId: collection.id },
          orderBy: [{ submittedAt: "desc" }, { createdAt: "asc" }],
          include: { favorites: { include: { photo: { select: { filename: true } } }, orderBy: { createdAt: "asc" } } },
        })
      : Promise.resolve([]),
    isOrders
      ? db.order.findMany({
          where: { collectionId: collection.id },
          orderBy: { createdAt: "desc" },
          take: 200,
          select: { id: true, number: true, status: true, customerName: true, customerEmail: true, totalCents: true, createdAt: true },
        })
      : Promise.resolve([]),
  ]);

  const empty = isOrders ? orders.length === 0 : activities.length === 0 && lists.length === 0 && registrations.length === 0;

  return (
    // Mobile fix 2026-12-10: the view nav stacks above the list on phones.
    <div className="flex flex-col md:flex-row gap-6 md:gap-8">
      <nav className="md:w-48 shrink-0">
        <ul className="flex flex-wrap gap-1 md:block md:space-y-0.5">
          {VIEWS.map((v) => (
            <li key={v.id}>
              <Link
                href={`/collections/${collection.id}/activities?view=${v.id}`}
                className={`block px-3 py-2 rounded text-sm ${active.id === v.id ? "bg-neutral-100 text-neutral-900 font-medium" : "text-neutral-600 hover:bg-neutral-50"}`}
              >
                {v.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="flex-1 min-w-0 max-w-3xl">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
          <h2 className="text-lg font-semibold text-neutral-900">{active.label}</h2>
          {active.id === "download" ? (
            <div className="flex gap-2">
              <Link href={`/g/${collection.slug}`} target="_blank" className="btn-secondary">
                Download
              </Link>
              <Link href={`/collections/${collection.id}`} className="btn-primary">
                Share
              </Link>
            </div>
          ) : null}
          {active.id === "registration" && registrations.length > 0 ? (
            <a className="btn-secondary" href={`/api/collections/${collection.id}/registrations`}>
              Export CSV
            </a>
          ) : null}
          {isOrders && orders.length > 0 ? (
            <Link href="/store/orders" className="btn-secondary">
              Store Orders
            </Link>
          ) : null}
        </div>

        {active.id === "registration" && (registrations.length > 0 || optIns.length > 0) && (
          <div className="card p-4 mb-5 space-y-3">
            <div>
              <p className="label">Registered emails ({registrations.length})</p>
              {registrations.length > 0 ? (
                <p className="text-sm font-mono text-neutral-700">{registrations.map((r) => r.email).join(", ")}</p>
              ) : (
                <p className="text-xs text-neutral-400">No registrations yet.</p>
              )}
            </div>
            <div>
              <p className="label">Marketing opt ins, your campaign audience ({optIns.length})</p>
              {optIns.length > 0 ? (
                <p className="text-sm font-mono text-neutral-700">{optIns.map((o) => o.email).join(", ")}</p>
              ) : (
                <p className="text-xs text-neutral-400">
                  {collection.campaignOptIn ? "Nobody has opted in yet." : "Marketing opt in is off for this gallery (Collection Settings, Privacy)."}
                </p>
              )}
            </div>
          </div>
        )}

        {lists.length > 0 && (
          <ListsPanel
            lists={lists.map((l) => ({
              id: l.id,
              name: l.name,
              clientName: l.clientName,
              clientEmail: l.clientEmail,
              selectionLimit: l.selectionLimit,
              submittedAt: l.submittedAt ? l.submittedAt.toISOString() : null,
              favorites: l.favorites.map((f) => ({ filename: f.photo.filename, note: f.note })),
            }))}
          />
        )}

        {empty ? (
          <div className="py-20 text-center">
            <p className="text-lg font-medium text-neutral-900">{active.empty[0]}</p>
            <p className="text-sm text-neutral-500 mt-1">{active.empty[1]}</p>
          </div>
        ) : isOrders ? (
          <div className="card divide-y divide-neutral-100">
            {orders.map((o) =>
              active.id === "order" ? (
                <Link key={o.id} href={`/store/orders/${o.id}`} className="p-3 flex items-center justify-between gap-4 hover:bg-neutral-50">
                  <div>
                    <p className="text-sm font-medium">Order #{o.number}</p>
                    <p className="text-xs text-neutral-500">{o.customerName || o.customerEmail}</p>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-neutral-500 shrink-0">
                    <span>{formatCurrency(o.totalCents)}</span>
                    <span className="px-2 py-0.5 rounded-full bg-neutral-100">{o.status.toLowerCase()}</span>
                    <span>{formatDateTime(o.createdAt)}</span>
                  </div>
                </Link>
              ) : (
                <div key={o.id} className="p-3 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium">Order #{o.number} placed</p>
                    {o.customerEmail && <p className="text-xs text-neutral-400">{o.customerEmail}</p>}
                  </div>
                  <span className="text-xs text-neutral-400 shrink-0">{formatDateTime(o.createdAt)}</span>
                </div>
              )
            )}
          </div>
        ) : activities.length > 0 ? (
          <div className="card divide-y divide-neutral-100">
            {activities.map((a) => (
              <div key={a.id} className="p-3 flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium">{TYPE_LABELS[a.type] ?? a.type}</p>
                  {a.detail && <p className="text-xs text-neutral-500">{a.detail}</p>}
                  {a.clientEmail && <p className="text-xs text-neutral-400">{a.clientEmail}</p>}
                </div>
                <span className="text-xs text-neutral-400 shrink-0">{formatDateTime(a.createdAt)}</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

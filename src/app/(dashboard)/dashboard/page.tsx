import Link from "next/link";
import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/auth";
import { formatDate, formatCurrency } from "@/lib/utils";
import { getDashT } from "@/lib/dashboard-lang";
import { L } from "@/components/dash-lang";
import { calcTotals, parseItems } from "@/lib/studio";
import {
  GalleryIcon,
  WebsiteIcon,
  StoreIcon,
  StudioIcon,
  MobileIcon,
  EditorIcon,
} from "@/components/icons";

export const dynamic = "force-dynamic";

// GLE-198, GLE-199: Suite home dashboard.
// Contact Sheet look (design: B-Home). Top to bottom:
// - mono date line, heavy greeting, ink "Create Collection" button
// - NOTIFICATIONS: numbered rows (past-due invoices first, in red), hairline rules
// - QUICK ACCESS: recent collections as rows with three frames + "N FRAMES · STATUS",
//   recent orders beside them
// - PRODUCTS: ruled grid of the six products and their links
// - QUICK LINKS and the MORE FROM PIXORA note

// Quick link icons
function ProfileIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  );
}

function AccountIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
    </svg>
  );
}

function BillingIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M2 10h20" />
    </svg>
  );
}

function ReferIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

function BellIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

function LinkIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

function DocIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14,2 14,8 20,8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
    </svg>
  );
}

export default async function SuiteHomeDashboard() {
  const user = (await requirePageUser());
  const { t } = await getDashT();

  // Fetch data for the dashboard
  const [recentCollections, recentOrders, pastDueInvoices, recentActivity] = await Promise.all([
    // Recent collections (up to 4)
    db.collection.findMany({
      where: { userId: user.id },
      orderBy: { updatedAt: "desc" },
      take: 4,
      include: {
        photos: { where: { deletedAt: null }, take: 3, orderBy: { order: "asc" }, select: { url: true, posterUrl: true, mediaType: true } },
        _count: { select: { photos: { where: { deletedAt: null } } } },
      },
    }),
    // Recent orders (up to 4)
    db.order.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 4,
    }),
    // Past-due invoices for notifications
    db.invoice.findMany({
      where: {
        userId: user.id,
        status: "SENT",
        dueDate: { lt: new Date() },
      },
      orderBy: { dueDate: "desc" },
      take: 5,
    }),
    // Recent activity
    db.activity.findMany({
      where: { collection: { userId: user.id } },
      orderBy: { createdAt: "desc" },
      take: 5,
      include: { collection: { select: { name: true } } },
    }),
  ]);

  const PRODUCTS = [
    {
      id: "gallery",
      name: "Client Gallery",
      icon: GalleryIcon,
      links: [
        { label: "Manage Collections", href: "/collections" },
        { label: "Create Collection", href: "/collections?new=1" },
        { label: "Search Photo Library", href: "/collections/library" },
        { label: "View Homepage", href: "/collections/homepage" },
        { label: "Settings", href: "/collections/settings" },
      ],
    },
    {
      id: "website",
      name: "Website",
      icon: WebsiteIcon,
      links: [{ label: "Edit Website", href: "/website" }],
    },
    {
      id: "store",
      name: "Store",
      icon: StoreIcon,
      links: [
        { label: "View Orders", href: "/store/orders" },
        { label: "Settings", href: "/store/settings" },
      ],
    },
    {
      id: "studio",
      name: "Studio Manager",
      icon: StudioIcon,
      links: [
        { label: "Manage Contacts", href: "/studio/contacts" },
        { label: "New Project", href: "/studio/projects" },
        { label: "New Document", href: "/studio/contracts" },
        { label: "New Session", href: "/studio/sessions" },
        { label: "New Message", href: "/studio/inbox" },
        { label: "View Payments", href: "/studio/reports" },
      ],
    },
    {
      id: "mobile",
      name: "Mobile Gallery App",
      icon: MobileIcon,
      links: [
        { label: "Manage Apps", href: "/mobile-app" },
        { label: "Create New App", href: "/mobile-app?new=1" },
        { label: "Settings", href: "/mobile-app" },
      ],
    },
    {
      id: "editor",
      name: "Photo Editor",
      icon: EditorIcon,
      links: [
        { label: "View Projects", href: "/editor" },
        { label: "View AI Styles", href: "/editor" },
      ],
    },
  ];

  const QUICK_LINKS = [
    {
      icon: ProfileIcon,
      title: "Your Profile",
      description: "Edit your profile photo, business name, and more",
      href: "/settings",
    },
    {
      icon: AccountIcon,
      title: "Account",
      description: "Edit your username, email, and password",
      href: "/settings/security",
    },
    {
      icon: BillingIcon,
      title: "Billing",
      description: "Manage your current subscriptions, view billing history",
      href: "/settings/plan",
    },
    {
      icon: ReferIcon,
      title: "Refer a Friend",
      description: "Earn referral credits for every friend you refer",
      href: "/settings/refer",
    },
  ];

  const now = new Date();
  const dateLine = `${now.toLocaleDateString("en-US", { weekday: "short" })} · ${String(now.getDate()).padStart(2, "0")}.${String(now.getMonth() + 1).padStart(2, "0")}`;
  const activityRows = recentActivity.slice(0, Math.max(0, 3 - pastDueInvoices.length));
  const noticeCount = pastDueInvoices.length + activityRows.length;
  const STATUS_LABEL: Record<string, string> = { DRAFT: "Draft", PRERELEASE: "Preview", PUBLISHED: "Shared" };
  const chevron = (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );

  return (
    <div className="pb-20 md:pb-0">
      {/* Date + greeting + the one primary action */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-neutral-200 pb-5">
        <div className="min-w-0">
          <p className="frame-meta">{dateLine}</p>
          <h1 className="font-display text-[34px] leading-none tracking-[-0.03em] text-ink mt-2 break-words">
            <L>Welcome,</L> {user.businessName || user.name}
          </h1>
        </div>
        <Link href="/collections?new=1" className="btn-primary min-h-[44px]">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
          <L>Create Collection</L>
        </Link>
      </div>

      {/* Notifications: numbered rows, past-due first */}
      <section aria-labelledby="home-notices" className="mb-10">
        <h2 id="home-notices" className={`sheet-label pt-5 pb-2 ${pastDueInvoices.length > 0 ? "is-alert" : ""}`}>
          <L>Notifications</L>
          {noticeCount > 0 ? ` · ${noticeCount}` : ""}
        </h2>
        {noticeCount === 0 ? (
          <p className="text-sm text-neutral-500 py-4 border-b border-neutral-200"><L>No new notifications.</L></p>
        ) : (
          <>
            {pastDueInvoices.map((inv, i) => (
              <Link key={inv.id} href={`/studio/invoices/${inv.id}`} className="sheet-row !min-h-[64px] hover:bg-neutral-50 transition-colors">
                <span className="frame-no w-5 shrink-0 text-brand-500">{String(i + 1).padStart(2, "0")}</span>
                <span className="flex-1 min-w-0">
                  <span className="block font-bold text-base text-ink">
                    Payment of{" "}
                    {formatCurrency(
                      calcTotals(parseItems(inv.items), inv.taxRate, inv.discountType, inv.discountValue, inv.tipCents).total
                    )}{" "}
                    for invoice #{inv.number} has become past due.
                  </span>
                  <span className="block mt-0.5 text-sm text-neutral-500">
                    Studio Manager &middot; {formatDate(inv.dueDate || inv.createdAt)}
                  </span>
                </span>
                {chevron}
              </Link>
            ))}
            {activityRows.map((act, i) => (
              <div key={act.id} className="sheet-row !min-h-[64px]">
                <span className="frame-no w-5 shrink-0">{String(pastDueInvoices.length + i + 1).padStart(2, "0")}</span>
                <span className="flex-1 min-w-0">
                  <span className="block font-bold text-base text-ink break-words">
                    {act.type === "VIEW" && "Gallery viewed"}
                    {act.type === "DOWNLOAD" && <L>Photo downloaded</L>}
                    {act.type === "FAVORITE" && <L>Photo favorited</L>}
                    {act.clientEmail && ` by ${act.clientEmail}`}
                  </span>
                  <span className="block mt-0.5 text-sm text-neutral-500">
                    {act.collection.name} &middot; {formatDate(act.createdAt)}
                  </span>
                </span>
              </div>
            ))}
          </>
        )}
      </section>

      {/* QUICK ACCESS: recent collections + recent orders */}
      <p className="sheet-label mb-1"><L>Quick Access</L></p>
      <div className="grid md:grid-cols-2 md:gap-x-10 mb-12">
        <section aria-labelledby="home-collections">
          <div className="flex items-baseline justify-between pt-4 pb-2">
            <h2 id="home-collections" className="font-display text-[22px] text-ink"><L>Recent Collections</L></h2>
            <Link href="/collections" className="frame-meta !text-ink underline underline-offset-4 hover:!text-brand-500 py-2">
              <L>Manage Collections</L>
            </Link>
          </div>
          {recentCollections.length === 0 ? (
            <div className="border-y border-neutral-200 py-8">
              <h3 className="font-bold text-ink mb-1"><L>Create your first Collection</L></h3>
              <p className="text-sm text-neutral-500 mb-4">
                <L>Create your beautiful client gallery in 3 steps</L>
              </p>
              <Link href="/collections?new=1" className="btn-primary min-h-[44px]">
                <L>Get Started</L>
              </Link>
            </div>
          ) : (
            <div className="border-t border-neutral-200">
              {recentCollections.map((c) => (
                <Link key={c.id} href={`/collections/${c.id}`} className="sheet-row hover:bg-neutral-50 transition-colors">
                  <span className="flex gap-[3px] shrink-0" aria-hidden="true">
                    {[0, 1, 2].map((n) => {
                      const ph = c.photos[n];
                      const src = ph ? (ph.mediaType === "IMAGE" ? ph.url : ph.posterUrl) : "";
                      return (
                        <span key={n} className="block w-[30px] h-[38px] bg-neutral-200 overflow-hidden">
                          {src ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={src} alt="" className="w-full h-full object-cover" />
                          ) : null}
                        </span>
                      );
                    })}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-bold text-base text-ink truncate">{c.name}</span>
                    <span className="frame-no block mt-0.5 uppercase">
                      {c._count.photos} {c._count.photos === 1 ? "frame" : "frames"} · {STATUS_LABEL[c.status] || c.status}
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section aria-labelledby="home-orders" className="mt-8 md:mt-0">
          <div className="flex items-baseline justify-between pt-4 pb-2">
            <h2 id="home-orders" className="font-display text-[22px] text-ink"><L>Recent Orders</L></h2>
            <Link href="/store/orders" className="frame-meta !text-ink underline underline-offset-4 hover:!text-brand-500 py-2">
              <L>View Orders</L>
            </Link>
          </div>
          {recentOrders.length === 0 ? (
            <p className="text-sm text-neutral-500 py-6 border-y border-neutral-200">You don&apos;t have any orders yet.</p>
          ) : (
            <div className="border-t border-neutral-200">
              {recentOrders.map((o) => (
                <Link key={o.id} href={`/store/orders/${o.id}`} className="sheet-row justify-between hover:bg-neutral-50 transition-colors">
                  <span className="font-bold text-base text-ink">Order <span className="font-mono font-medium text-sm">#{o.id.slice(-6)}</span></span>
                  <span className="font-mono text-sm text-ink tabular-nums">{formatCurrency(o.totalCents)}</span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* PRODUCTS: ruled grid */}
      <p className="sheet-label mb-3"><L>Products</L></p>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 border-t border-l border-neutral-200 mb-12">
        {PRODUCTS.map((product, i) => {
          const IconComponent = product.icon;
          return (
            <div key={product.id} className="border-r border-b border-neutral-200 p-4">
              <Link href={product.links[0]?.href || "#"} className="flex items-center justify-between text-ink hover:text-brand-500 transition-colors min-h-[44px]">
                <IconComponent className="h-6 w-6" />
                <span className="frame-no">{String(i + 1).padStart(2, "0")}</span>
              </Link>
              <h3 className="font-bold text-[15px] text-ink mt-2 mb-2"><L>{product.name}</L></h3>
              <div>
                {product.links.map((link) => (
                  <Link
                    key={link.label}
                    href={link.href}
                    className="block text-sm text-neutral-500 hover:text-ink hover:underline underline-offset-4 py-1.5 transition-colors"
                  >
                    <L>{link.label}</L>
                  </Link>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Quick Links */}
      <section aria-labelledby="home-links" className="mb-12">
        <h2 id="home-links" className="sheet-label mb-1"><L>Quick Links</L></h2>
        <div className="grid md:grid-cols-2 md:gap-x-10 border-t border-neutral-200">
          {QUICK_LINKS.map((link) => {
            const IconComp = link.icon;
            return (
              <Link key={link.href} href={link.href} className="sheet-row hover:bg-neutral-50 transition-colors">
                <IconComp className="h-5 w-5 text-ink shrink-0" />
                <span className="flex-1 min-w-0">
                  <span className="block font-bold text-[15px] text-ink"><L>{link.title}</L></span>
                  <span className="block text-sm text-neutral-500"><L>{link.description}</L></span>
                </span>
                {chevron}
              </Link>
            );
          })}
        </div>
      </section>

      {/* MORE FROM PIXORA */}
      <p className="sheet-label mb-3"><L>More from Pixora</L></p>
      <div className="border border-neutral-200 md:flex">
        <div className="md:w-1/2 bg-neutral-100 flex items-center justify-center p-8" aria-hidden="true">
          <div className="grid grid-cols-3 gap-x-2 gap-y-3 max-w-xs w-full">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i}>
                <div className={`aspect-[4/5] ${i % 2 ? "bg-neutral-300" : "bg-neutral-400"} ${i === 2 ? "pick-ring" : ""}`} />
                <p className={`frame-no ${i === 2 ? "is-picked mt-1.5" : "mt-1"}`}>{String(i).padStart(3, "0")}{i === 2 ? " ♥" : ""}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="md:w-1/2 p-6 md:p-10 flex flex-col justify-center">
          <p className="sheet-label is-alert mb-3">Pixora Blog</p>
          <h3 className="font-display text-[22px] leading-tight text-ink mb-3">
            Fresh templates and layouts for your website
          </h3>
          <p className="text-sm text-neutral-600 mb-4">
            We&apos;re excited to introduce beautiful new templates for Pixora Website! From classic portfolio layouts to fresh, colorful designs that make a statement, these new templates will help you showcase and elevate your work.
          </p>
          <p className="frame-no">Dec 1st, 2026</p>
        </div>
      </div>
    </div>
  );
}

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
// - Top bar only (no sidebar) — handled by shell-provider
// - "Welcome, {Business Name}" greeting (sans-serif, medium weight)
// - PRODUCTS label + 6 product columns with circular icons and sub-links
// - QUICK ACCESS label + Recent Collections / Recent Orders panels
// - NOTIFICATIONS panel (past-due invoices + recent activity)
// - QUICK LINKS panel (Your Profile, Account, Billing, Refer a Friend)
// - MORE FROM PIXORA promo card

// Product icons as circular two-tone SVGs
function ProductIconGallery({ className }: { className?: string }) {
  return (
    <div className={`rounded-full bg-teal-100 flex items-center justify-center ${className}`}>
      <svg viewBox="0 0 48 48" fill="none" className="w-12 h-12">
        <rect x="10" y="14" width="28" height="20" rx="2" fill="#1abc9c" />
        <rect x="14" y="18" width="8" height="6" rx="1" fill="white" />
        <rect x="26" y="18" width="8" height="6" rx="1" fill="white" />
        <rect x="14" y="26" width="8" height="4" rx="1" fill="white" fillOpacity="0.5" />
        <rect x="26" y="26" width="8" height="4" rx="1" fill="white" fillOpacity="0.5" />
      </svg>
    </div>
  );
}

function ProductIconWebsite({ className }: { className?: string }) {
  return (
    <div className={`rounded-full bg-sky-100 flex items-center justify-center ${className}`}>
      <svg viewBox="0 0 48 48" fill="none" className="w-12 h-12">
        <rect x="8" y="12" width="32" height="24" rx="2" fill="#38bdf8" />
        <path d="M8 18h32" stroke="white" strokeWidth="1.5" />
        <rect x="12" y="22" width="10" height="10" rx="1" fill="white" fillOpacity="0.7" />
        <rect x="26" y="22" width="10" height="4" rx="1" fill="white" fillOpacity="0.5" />
        <rect x="26" y="28" width="10" height="4" rx="1" fill="white" fillOpacity="0.5" />
      </svg>
    </div>
  );
}

function ProductIconStore({ className }: { className?: string }) {
  return (
    <div className={`rounded-full bg-rose-100 flex items-center justify-center ${className}`}>
      <svg viewBox="0 0 48 48" fill="none" className="w-12 h-12">
        <path d="M12 20L14 12h20l2 8H12z" fill="#f43f5e" />
        <rect x="12" y="20" width="24" height="16" rx="1" fill="#f43f5e" fillOpacity="0.7" />
        <circle cx="24" cy="28" r="4" fill="white" fillOpacity="0.8" />
      </svg>
    </div>
  );
}

function ProductIconStudio({ className }: { className?: string }) {
  return (
    <div className={`rounded-full bg-amber-100 flex items-center justify-center ${className}`}>
      <svg viewBox="0 0 48 48" fill="none" className="w-12 h-12">
        <circle cx="24" cy="24" r="12" fill="#f59e0b" />
        <path d="M24 16v8l5 3" stroke="white" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </div>
  );
}

function ProductIconMobile({ className }: { className?: string }) {
  return (
    <div className={`rounded-full bg-purple-100 flex items-center justify-center ${className}`}>
      <svg viewBox="0 0 48 48" fill="none" className="w-12 h-12">
        <rect x="16" y="10" width="16" height="28" rx="3" fill="#a855f7" />
        <circle cx="24" cy="32" r="2" fill="white" fillOpacity="0.8" />
        <rect x="20" y="14" width="8" height="12" rx="1" fill="white" fillOpacity="0.5" />
      </svg>
    </div>
  );
}

function ProductIconEditor({ className }: { className?: string }) {
  return (
    <div className={`rounded-full bg-pink-100 flex items-center justify-center ${className}`}>
      <svg viewBox="0 0 48 48" fill="none" className="w-12 h-12">
        <circle cx="24" cy="24" r="12" fill="#ec4899" />
        <path d="M24 16l3 6h6l-5 4 2 6-6-4-6 4 2-6-5-4h6l3-6z" fill="white" fillOpacity="0.8" />
      </svg>
    </div>
  );
}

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
        photos: { where: { deletedAt: null }, take: 1, orderBy: { order: "asc" }, select: { url: true } },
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
      icon: ProductIconGallery,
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
      icon: ProductIconWebsite,
      links: [{ label: "Edit Website", href: "/website" }],
    },
    {
      id: "store",
      name: "Store",
      icon: ProductIconStore,
      links: [
        { label: "View Orders", href: "/store/orders" },
        { label: "Settings", href: "/store/settings" },
      ],
    },
    {
      id: "studio",
      name: "Studio Manager",
      icon: ProductIconStudio,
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
      icon: ProductIconMobile,
      links: [
        { label: "Manage Apps", href: "/mobile-app" },
        { label: "Create New App", href: "/mobile-app?new=1" },
        { label: "Settings", href: "/mobile-app" },
      ],
    },
    {
      id: "editor",
      name: "Photo Editor",
      icon: ProductIconEditor,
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

  return (
    <div>
      {/* Welcome message */}
      <h1 className="text-2xl font-medium text-neutral-800 mb-10">
        <L>Welcome,</L> {user.businessName || user.name}
      </h1>

      {/* PRODUCTS section */}
      <p className="text-xs font-semibold uppercase tracking-widest text-neutral-400 mb-6">
        <L>Products</L>
      </p>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-6 mb-14">
        {PRODUCTS.map((product) => {
          const IconComponent = product.icon;
          return (
            <div key={product.id} className="text-center">
              <Link href={product.links[0]?.href || "#"} className="block mb-3">
                <IconComponent className="w-[92px] h-[92px] mx-auto" />
              </Link>
              <h3 className="font-semibold text-sm text-neutral-800 mb-2"><L>{product.name}</L></h3>
              <div className="border-t border-neutral-100 pt-2 space-y-1">
                {product.links.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="block text-sm text-neutral-500 hover:text-brand-600 transition-colors"
                  >
                    <L>{link.label}</L>
                  </Link>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* QUICK ACCESS section */}
      <p className="text-xs font-semibold uppercase tracking-widest text-neutral-400 mb-6">
        <L>Quick Access</L>
      </p>
      <div className="grid md:grid-cols-2 gap-6 mb-10">
        {/* Recent Collections panel */}
        <div className="bg-[#f7f7f7] rounded-xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <GalleryIcon className="h-4 w-4 text-brand-600" />
            <span className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              <L>Recent Collections</L>
            </span>
          </div>
          <div className="bg-white rounded-lg shadow-sm">
            {recentCollections.length === 0 ? (
              <div className="p-8 text-center">
                <h4 className="font-semibold text-neutral-800 mb-1"><L>Create your first Collection</L></h4>
                <p className="text-sm text-neutral-500 mb-4">
                  <L>Create your beautiful client gallery in 3 steps</L>
                </p>
                <Link href="/collections?new=1" className="btn-primary">
                  <L>Get Started</L>
                </Link>
              </div>
            ) : (
              <div className="divide-y divide-neutral-100">
                {recentCollections.map((c) => (
                  <Link
                    key={c.id}
                    href={`/collections/${c.id}`}
                    className="flex items-center gap-3 p-3 hover:bg-neutral-50 transition-colors"
                  >
                    <div className="w-10 h-10 rounded bg-neutral-100 overflow-hidden shrink-0">
                      {c.photos[0]?.url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={c.photos[0].url}
                          alt=""
                          className="w-full h-full object-cover"
                        />
                      ) : null}
                    </div>
                    <span className="text-sm text-neutral-700 truncate">{c.name}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Recent Orders panel */}
        <div className="bg-[#f7f7f7] rounded-xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <StoreIcon className="h-4 w-4 text-rose-500" />
            <span className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              <L>Recent Orders</L>
            </span>
          </div>
          <div className="bg-white rounded-lg shadow-sm">
            {recentOrders.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm text-neutral-500">You don&apos;t have any orders yet.</p>
              </div>
            ) : (
              <div className="divide-y divide-neutral-100">
                {recentOrders.map((o) => (
                  <Link
                    key={o.id}
                    href={`/store/orders/${o.id}`}
                    className="flex items-center justify-between gap-3 p-3 hover:bg-neutral-50 transition-colors"
                  >
                    <span className="text-sm text-neutral-700">Order #{o.id.slice(-6)}</span>
                    <span className="text-sm text-neutral-500">
                      {formatCurrency(o.totalCents)}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Notifications + Quick Links */}
      <div className="grid md:grid-cols-2 gap-6 mb-10">
        {/* Notifications panel */}
        <div className="bg-[#f7f7f7] rounded-xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <BellIcon className="h-4 w-4 text-neutral-500" />
            <span className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              <L>Notifications</L>
            </span>
          </div>
          <div className="bg-white rounded-lg shadow-sm divide-y divide-neutral-100">
            {pastDueInvoices.length === 0 && recentActivity.length === 0 ? (
              <div className="p-6 text-center">
                <p className="text-sm text-neutral-500"><L>No new notifications.</L></p>
              </div>
            ) : (
              <>
                {pastDueInvoices.map((inv) => (
                  <Link
                    key={inv.id}
                    href={`/studio/invoices/${inv.id}`}
                    className="flex items-start gap-3 p-4 hover:bg-neutral-50 transition-colors"
                  >
                    <DocIcon className="h-5 w-5 text-neutral-400 mt-0.5 shrink-0" />
                    <div>
                      <p className="text-sm text-neutral-700">
                        Payment of{" "}
                        {formatCurrency(
                          calcTotals(parseItems(inv.items), inv.taxRate, inv.discountType, inv.discountValue, inv.tipCents).total
                        )}{" "}
                        for invoice #{inv.number} has become past due.
                      </p>
                      <p className="text-xs text-neutral-400 mt-1">
                        Studio Manager &middot; {formatDate(inv.dueDate || inv.createdAt)}
                      </p>
                    </div>
                  </Link>
                ))}
                {recentActivity.slice(0, 3 - pastDueInvoices.length).map((act) => (
                  <div key={act.id} className="flex items-start gap-3 p-4">
                    <DocIcon className="h-5 w-5 text-neutral-400 mt-0.5 shrink-0" />
                    <div>
                      <p className="text-sm text-neutral-700">
                        {act.type === "VIEW" && "Gallery viewed"}
                        {act.type === "DOWNLOAD" && <L>Photo downloaded</L>}
                        {act.type === "FAVORITE" && <L>Photo favorited</L>}
                        {act.clientEmail && ` by ${act.clientEmail}`}
                      </p>
                      <p className="text-xs text-neutral-400 mt-1">
                        {act.collection.name} &middot; {formatDate(act.createdAt)}
                      </p>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>

        {/* Quick Links panel */}
        <div className="bg-[#f7f7f7] rounded-xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <LinkIcon className="h-4 w-4 text-neutral-500" />
            <span className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              <L>Quick Links</L>
            </span>
          </div>
          <div className="bg-white rounded-lg shadow-sm divide-y divide-neutral-100">
            {QUICK_LINKS.map((link) => {
              const IconComp = link.icon;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className="flex items-center gap-4 p-4 hover:bg-neutral-50 transition-colors"
                >
                  <IconComp className="h-5 w-5 text-neutral-400 shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-neutral-700"><L>{link.title}</L></p>
                    <p className="text-xs text-neutral-400"><L>{link.description}</L></p>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </div>

      {/* MORE FROM PIXORA promo card */}
      <p className="text-xs font-semibold uppercase tracking-widest text-neutral-400 mb-6">
        <L>More from Pixora</L>
      </p>
      <div className="bg-[#f7f7f7] rounded-xl overflow-hidden">
        <div className="md:flex">
          <div className="md:w-1/2 aspect-[4/3] md:aspect-auto bg-gradient-to-br from-brand-100 to-brand-50 flex items-center justify-center p-8">
            <div className="grid grid-cols-3 gap-2 max-w-xs">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div
                  key={i}
                  className="aspect-[3/4] rounded bg-white/80 shadow-sm"
                />
              ))}
            </div>
          </div>
          <div className="md:w-1/2 p-8 md:p-10 flex flex-col justify-center">
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-600 mb-3">
              Pixora Blog
            </p>
            <h3 className="text-xl font-semibold text-neutral-800 mb-3">
              Fresh templates and layouts for your website
            </h3>
            <p className="text-sm text-neutral-500 mb-4">
              We&apos;re excited to introduce beautiful new templates for Pixora Website! From classic portfolio layouts to fresh, colorful designs that make a statement, these new templates will help you showcase and elevate your work.
            </p>
            <p className="text-xs text-neutral-400">Dec 1st, 2026</p>
          </div>
        </div>
      </div>
    </div>
  );
}

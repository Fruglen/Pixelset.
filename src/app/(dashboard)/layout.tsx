import { redirect } from "next/navigation";
import { getCurrentSession, getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { isSupportOwner } from "@/lib/support";
import { SupportBubble } from "@/components/support-bubble";
import { headers } from "next/headers";
import { resolveDashLang } from "@/lib/dashboard-i18n";
import { DashLangProvider } from "@/components/dash-lang";
import { DashShellProvider } from "./shell-provider";
import { draftStatus } from "@/lib/site-publish";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  // the person actually signed in (a team member's own login, or the owner)
  const session = await getCurrentSession();
  const login = session ? await db.user.findUnique({ where: { id: session.userId }, select: { email: true } }) : null;
  const loginEmail = login?.email || user.email;
  // Build pack 2026-11-20: dashboard language from the account locale (auto follows the browser)
  const lang = resolveDashLang(user.locale, headers().get("accept-language"));

  // Calculate storage used for the gallery shell
  const storageUsed = await db.photo
    .aggregate({
      where: { collection: { userId: user.id } },
      _sum: { fileSize: true },
    })
    .then((r) => (r._sum.fileSize || 0) / (1024 * 1024 * 1024)); // Convert bytes to GB

  // Plan quota (simulated tiers)
  const PLAN_STORAGE: Record<string, number> = {
    FREE: 3,
    BASIC: 10,
    PLUS: 100,
    PRO: 1000,
    ULTIMATE: 10000,
    SUITE_ULTIMATE: 10000,
  };
  const storageLimit = PLAN_STORAGE[user.plan] ?? 3;

  // Studio unread count
  const website = await db.website.findUnique({ where: { userId: user.id } });
  const unreadStudio = await db.studioMessage.count({ where: { userId: user.id, read: false } });
  const unreadSite = website
    ? await db.siteMessage.count({ where: { websiteId: website.id, read: false, kind: "BOOKING" } })
    : 0;

  // Store new orders count
  const newOrders = await db.order.count({ where: { userId: user.id, status: "NEW" } });

  // Website status
  const websiteStatus = website ? await draftStatus(website.id) : null;

  return (
    <DashLangProvider lang={lang}>
      <DashShellProvider
        name={user.name}
        businessName={user.businessName}
        loginEmail={loginEmail}
        supportInbox={isSupportOwner(loginEmail)}
        storageUsed={storageUsed}
        storageLimit={storageLimit}
        lang={lang}
        unreadStudio={unreadStudio + unreadSite}
        newOrders={newOrders}
        hasWebsite={!!website}
        websiteSlug={website?.slug}
        websitePublished={website?.published ?? false}
        websiteHasChanges={(websiteStatus?.changes?.length ?? 0) > 0}
      >
        {children}
      </DashShellProvider>
      <SupportBubble email={loginEmail} />
    </DashLangProvider>
  );
}

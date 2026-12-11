import { notFound } from "next/navigation";
import { requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { brandFor } from "@/lib/brand";
import { appBaseUrl } from "@/lib/mailer";
import { cnameTargetFromBase, normalizeSocialLink, parseAppSettings, pickCover } from "@/lib/mobile-app-design";
import { GALLERY_LIMITS, planFor } from "@/lib/plans";
import { siteRootDomain } from "@/lib/site-domains";
import AppDetailClient from "./app-detail-client";

export const dynamic = "force-dynamic";

// GLE-218: Mobile Gallery App detail (inventory §7b): Photos / Design / App Settings.
// Studio builder: every control here is stored on MobileApp and drives /app/<slug>.
export default async function MobileAppDetailPage(
  props: { params: Promise<{ id: string }>; searchParams?: Promise<{ tab?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const user = (await requirePageUser());
  const app = await db.mobileApp.findFirst({
    where: { id: params.id, userId: user.id },
    include: {
      collection: {
        include: {
          photos: {
            where: { deletedAt: null, isPrivate: false },
            orderBy: { order: "asc" },
            select: { id: true, url: true, posterUrl: true, filename: true, setId: true },
          },
          sets: { orderBy: { order: "asc" }, select: { id: true, name: true } },
        },
      },
    },
  });
  if (!app) notFound();

  const [clients, contacts, brand, plan, website] = await Promise.all([
    db.mobileAppClient.findMany({ where: { userId: user.id, appId: app.id }, orderBy: { createdAt: "asc" } }),
    db.contact.findMany({ where: { userId: user.id }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }),
    brandFor(user.id),
    planFor(user.id),
    db.website.findUnique({ where: { userId: user.id }, select: { socialInstagram: true, socialFacebook: true, socialPinterest: true } }),
  ]);
  const limits = GALLERY_LIMITS[plan.gallery];
  const settings = parseAppSettings(app);

  const photos = app.collection.photos.map((p) => ({ id: p.id, url: p.posterUrl || p.url, filename: p.filename, setId: p.setId }));
  const galleryCover = pickCover(photos, "", app.collection.coverPhotoId);
  const tab = searchParams?.tab === "design" || searchParams?.tab === "settings" ? searchParams.tab : "photos";

  // A10: links already saved elsewhere in Pixora, offered as a one-tap import.
  const importable: Record<string, string> = {};
  const add = (k: "instagram" | "facebook" | "pinterest" | "website", v: string | null | undefined) => {
    const n = v ? normalizeSocialLink(k, v) : null;
    if (n && n.ok && n.url) importable[k] = n.url;
  };
  add("instagram", website?.socialInstagram);
  add("facebook", website?.socialFacebook);
  add("pinterest", website?.socialPinterest);
  add("website", user.marketingWebsite);

  return (
    <AppDetailClient
      initialTab={tab}
      app={{
        id: app.id,
        slug: app.slug,
        appName: app.appName,
        accentColor: app.accentColor,
        contactEmail: app.contactEmail,
        contactPhone: app.contactPhone,
        enabled: app.enabled,
        collectionId: app.collection.id,
        collectionName: app.collection.name,
        coverUrl: galleryCover?.url ?? "",
        galleryCoverId: galleryCover?.id ?? "",
      }}
      settings={settings}
      sets={app.collection.sets}
      photos={photos}
      brandName={user.businessName || user.name}
      brandLogoUrl={brand.logoUrl}
      canRemoveBranding={limits.removeBranding}
      canUseDomain={limits.customDomain}
      cnameTarget={cnameTargetFromBase(appBaseUrl())}
      rootDomain={siteRootDomain()}
      importableSocial={importable}
      clients={clients.map((c) => ({
        id: c.id,
        slug: c.slug,
        clientName: c.clientName,
        clientEmail: c.clientEmail,
        greeting: c.greeting,
        lastOpenedAt: c.lastOpenedAt ? c.lastOpenedAt.toISOString() : null,
      }))}
      contacts={contacts}
    />
  );
}

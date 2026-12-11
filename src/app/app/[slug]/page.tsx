import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { appPhotoSelection, greetingFor, resolveMobileApp, socialLink } from "@/lib/mobile-app";
import { GALLERY_LIMITS, planFor } from "@/lib/plans";
import AppExperience from "./app-experience";

export const dynamic = "force-dynamic";

async function getApp(slug: string) {
  return (await resolveMobileApp(slug))?.app ?? null;
}

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const app = await getApp(params.slug);
  if (!app || !app.enabled) return { title: "Gallery App" };
  return {
    title: app.appName,
    manifest: `/app/${params.slug}/manifest.webmanifest`,
    appleWebApp: { capable: true, title: app.appName, statusBarStyle: "black-translucent" },
    icons: { apple: `/api/app-icon/${app.slug}?size=180` },
  };
}

export async function generateViewport({ params }: { params: { slug: string } }) {
  const app = await getApp(params.slug);
  return { themeColor: app?.accentColor ?? "#1c1c1c" };
}

export default async function MobileAppPage({ params }: { params: { slug: string } }) {
  const resolved = await resolveMobileApp(params.slug);
  const app = resolved?.app;
  if (!resolved || !app || !app.enabled) notFound();
  const client = resolved.client;
  if (client) await db.mobileAppClient.update({ where: { id: client.id }, data: { lastOpenedAt: new Date() } });
  const greeting = greetingFor(client, app.collection.name);

  const collection = app.collection;
  // Night build (Pricing lane): the remove branding unlock also hides the
  // Powered by line in client mobile apps.
  const ownerPlan = await planFor(collection.userId);
  const hideBranding = GALLERY_LIMITS[ownerPlan.gallery].removeBranding;
  const coverOf = (id: string) => {
    const p = id ? collection.photos.find((x) => x.id === id && !x.isPrivate) : undefined;
    return p ? p.posterUrl || p.url : undefined;
  };
  // Gallery build 2026-12-11 (A06): the app's own cover pick, then the gallery cover, then the first photo.
  const cover =
    coverOf(app.coverPhotoId) ??
    (collection.coverPhotoId ? collection.photos.find((p) => p.id === collection.coverPhotoId)?.url : undefined) ??
    collection.photos[0]?.url ??
    "";
  const brand = app.user.businessName || app.user.name;

  // Mobile Gallery App (spec E12 / capture §S4): the guest
  // experience now lives entirely inside the app (cover -> grid -> lightbox
  // -> bottom tab bar) instead of linking out to the web gallery. Only
  // serializable data crosses into the client component.
  // Gallery build 2026-12-11 (A02): a hand picked set of up to 200 photos, or
  // the first 200 of the gallery when nothing was picked. Hidden photos never show.
  const photos = appPhotoSelection(
    collection.photos.filter((p) => !p.isPrivate && !p.hiddenByClient),
    app.photoIds
  ).map((p) => ({ id: p.id, url: p.posterUrl || p.url, filename: p.filename }));
  const site = app.user.website;
  const social = [
    { kind: "instagram", url: app.instagram || socialLink("instagram", site?.socialInstagram) },
    { kind: "facebook", url: app.facebook || socialLink("facebook", site?.socialFacebook) },
    { kind: "tiktok", url: app.tiktok },
    { kind: "website", url: app.websiteUrl },
  ].filter((s) => /^https?:\/\//.test(s.url));

  return (
    <AppExperience
      brand={brand}
      appName={app.appName}
      greeting={greeting}
      collectionName={collection.name}
      eventDate={collection.eventDate ? collection.eventDate.toISOString() : null}
      coverUrl={cover}
      accentColor={app.accentColor}
      contactEmail={app.contactEmail ?? ""}
      contactPhone={app.contactPhone ?? ""}
      gallerySlug={collection.slug}
      hideBranding={hideBranding}
      photos={photos}
      theme={app.theme}
      gridLayout={app.gridLayout}
      colorMode={app.colorMode}
      coverStyle={app.coverStyle}
      ctaLabel={app.ctaUrl ? app.ctaLabel || "Visit website" : ""}
      ctaUrl={app.ctaUrl}
      social={social}
      logoUrl={app.showLogo ? app.user.brandLogoUrl || "" : ""}
    />
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { greetingFor, resolveMobileApp } from "@/lib/mobile-app";
import { brandingVisible, parseAppSettings, pickCover, selectAppPhotos, SOCIAL_KEYS } from "@/lib/mobile-app-design";
import { GALLERY_LIMITS, planFor } from "@/lib/plans";
import AppExperience from "./app-experience";

export const dynamic = "force-dynamic";

async function getApp(slug: string) {
  return (await resolveMobileApp(slug))?.app ?? null;
}

export async function generateMetadata(props: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const params = await props.params;
  const app = await getApp(params.slug);
  if (!app || !app.enabled) return { title: "Gallery App" };
  return {
    title: app.appName,
    manifest: `/app/${params.slug}/manifest.webmanifest`,
    appleWebApp: { capable: true, title: app.appName, statusBarStyle: "black-translucent" },
    icons: { apple: `/api/app-icon/${app.slug}?size=180` },
  };
}

export async function generateViewport(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const app = await getApp(params.slug);
  return { themeColor: app?.accentColor ?? "#111111" };
}

export default async function MobileAppPage(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const resolved = await resolveMobileApp(params.slug);
  const app = resolved?.app;
  if (!resolved || !app || !app.enabled) notFound();
  const client = resolved.client;
  if (client) await db.mobileAppClient.update({ where: { id: client.id }, data: { lastOpenedAt: new Date() } });
  const greeting = greetingFor(client, app.collection.name);
  const settings = parseAppSettings(app);

  const collection = app.collection;
  // Night build (Pricing lane): the remove branding unlock is a plan check;
  // A11: on a paid plan the photographer can also switch the mark off per app.
  const ownerPlan = await planFor(collection.userId);
  const hideBranding = !brandingVisible(GALLERY_LIMITS[ownerPlan.gallery].removeBranding, settings.showBranding);
  const visible = collection.photos.filter((p) => !p.isPrivate);
  // A06: the app's own cover pick, else the gallery cover, else the first photo.
  const coverPhoto = pickCover(visible, settings.coverPhotoId, collection.coverPhotoId);
  const cover = coverPhoto ? coverPhoto.posterUrl || coverPhoto.url : "";
  const brand = app.user.businessName || app.user.name;

  // Mobile Gallery App (spec E12 / capture §S4): the guest
  // experience now lives entirely inside the app (cover -> grid -> lightbox
  // -> bottom tab bar) instead of linking out to the web gallery. Only
  // serializable data crosses into the client component.
  // A02: only the photographer's chosen photos, in their order, at most 200.
  const photos = selectAppPhotos(visible, app.photoIdsJson).map((p) => ({
    id: p.id,
    url: p.posterUrl || p.url,
    filename: p.filename,
    width: p.width ?? null,
    height: p.height ?? null,
  }));
  const social = SOCIAL_KEYS.filter((k) => settings.social[k]).map((k) => ({ key: k, url: settings.social[k] }));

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
      layout={settings.layout}
      theme={settings.theme}
      fontStyle={settings.fontStyle}
      coverStyle={settings.coverStyle}
      cta={settings.ctaLabel && settings.ctaUrl ? { label: settings.ctaLabel, url: settings.ctaUrl } : null}
      social={social}
      logoUrl={settings.logoUrl}
    />
  );
}

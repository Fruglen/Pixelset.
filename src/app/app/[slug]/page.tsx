import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { greetingFor, resolveMobileApp } from "@/lib/mobile-app";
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
  const cover =
    (collection.coverPhotoId
      ? collection.photos.find((p) => p.id === collection.coverPhotoId)?.url
      : undefined) ?? collection.photos[0]?.url ?? "";
  const brand = app.user.businessName || app.user.name;

  // Pixieset Mobile Gallery App parity (spec E12 / capture §S4): the guest
  // experience now lives entirely inside the app (cover -> grid -> lightbox
  // -> bottom tab bar) instead of linking out to the web gallery. Only
  // serializable data crosses into the client component.
  const photos = collection.photos
    .filter((p) => !p.isPrivate)
    .map((p) => ({ id: p.id, url: p.posterUrl || p.url, filename: p.filename }));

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
    />
  );
}

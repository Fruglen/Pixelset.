import { notFound } from "next/navigation";
import { requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import AppDetailClient from "./app-detail-client";

export const dynamic = "force-dynamic";

// GLE-218: Mobile Gallery App detail (inventory §7b): Photos / Design / App Settings.
export default async function MobileAppDetailPage({ params, searchParams }: { params: { id: string }; searchParams?: { tab?: string } }) {
  const user = (await requirePageUser());
  const app = await db.mobileApp.findFirst({
    where: { id: params.id, userId: user.id },
    include: {
      collection: {
        include: { photos: { where: { deletedAt: null }, orderBy: { order: "asc" }, select: { id: true, url: true, posterUrl: true, filename: true } } },
      },
    },
  });
  if (!app) notFound();

  const [clients, contacts] = await Promise.all([
    db.mobileAppClient.findMany({ where: { userId: user.id, appId: app.id }, orderBy: { createdAt: "asc" } }),
    db.contact.findMany({ where: { userId: user.id }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }),
  ]);

  const photos = app.collection.photos.map((p) => ({ id: p.id, url: p.posterUrl || p.url, filename: p.filename }));
  const cover = (app.collection.coverPhotoId ? photos.find((p) => p.id === app.collection.coverPhotoId) : undefined) ?? photos[0];
  const tab = searchParams?.tab === "design" || searchParams?.tab === "settings" ? searchParams.tab : "photos";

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
        coverUrl: cover?.url ?? "",
      }}
      photos={photos}
      brandName={user.businessName || user.name}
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

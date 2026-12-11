import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/auth";
import SettingsClient from "./settings-client";
import AccessGroupsSection from "./access-groups";
import MoreOptions from "./more-options";
import { dateInZone } from "@/lib/utils";
import { resendConnected } from "@/lib/mailer";
import { salesSchedule } from "@/lib/sales-emails";

export const dynamic = "force-dynamic";

export default async function SettingsTab(
  props: {
    params: Promise<{ id: string }>;
    searchParams?: Promise<{ view?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const user = (await requirePageUser());
  const collection = await db.collection.findFirst({
    where: { id: params.id, userId: user.id },
    include: {
      photos: { where: { deletedAt: null }, orderBy: { order: "asc" }, select: { id: true, url: true, mediaType: true, posterUrl: true } },
      sets: { orderBy: { order: "asc" }, select: { id: true, name: true, clientExclusive: true, downloadEnabled: true } },
    },
  });
  if (!collection) notFound();
  const priceSheets = await db.priceSheet.findMany({
    where: { userId: user.id },
    select: { id: true, name: true },
    orderBy: { createdAt: "asc" },
  });

  const [presets, contacts, tagRows] = await Promise.all([
    db.favoriteList.findMany({ where: { collectionId: collection.id, isPreset: true }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, instructions: true, selectionLimit: true } }),
    db.contact.findMany({ where: { userId: user.id }, orderBy: { name: "asc" }, take: 500, select: { id: true, name: true, email: true } }),
    db.collection.findMany({ where: { userId: user.id, tags: { not: "" } }, select: { tags: true } }),
  ]);
  const allTags = Array.from(new Set(tagRows.flatMap((t) => t.tags.split(",").filter(Boolean)))).sort();
  const view = searchParams?.view;

  return (
    <SettingsClient
      collection={{
        id: collection.id,
        name: collection.name,
        slug: collection.slug,
        eventDate: collection.eventDate ? collection.eventDate.toISOString().slice(0, 10) : "",
        status: collection.status,
        coverStyle: collection.coverStyle,
        coverPhotoId: collection.coverPhotoId,
        coverVideoUrl: collection.coverVideoUrl,
        focalX: collection.focalX,
        focalY: collection.focalY,
        fontPairing: collection.fontPairing,
        palette: collection.palette,
        gridStyle: collection.gridStyle,
        thumbSize: collection.thumbSize,
        gridSpacing: collection.gridSpacing,
        // GLE-123: stored secrets never reach the browser.
        password: "",
        hasPassword: !!collection.password,
        emailRegistration: collection.emailRegistration,
        watermark: collection.watermark,
        downloadEnabled: collection.downloadEnabled,
        pinEnabled: collection.pinEnabled,
        downloadPin: "",
        hasDownloadPin: !!collection.downloadPin,
        pinUseLimit: collection.pinUseLimit,
        pinUseCount: collection.pinUseCount,
        freeDownloadCap: collection.freeDownloadCap,
        downloadSizes: collection.downloadSizes,
        allowSingle: collection.allowSingle,
        allowZip: collection.allowZip,
        videoDownloadEnabled: collection.videoDownloadEnabled,
        // The date is shown as the photographer sees it in their own timezone.
        expiresAt: collection.expiresAt ? dateInZone(collection.expiresAt, user.timezone) : "",
        expired: !!collection.expiresAt && collection.expiresAt < new Date(),
        expiryReminderDays: collection.expiryReminderDays,
        expiryReminderSentAt: collection.expiryReminderSentAt ? collection.expiryReminderSentAt.toISOString() : "",
        coverImageUrl: collection.coverImageUrl,
        campaignOptIn: collection.campaignOptIn,
        expiryReminder: collection.expiryReminder,
        salesEmails: collection.salesEmails,
        salesSchedule: salesSchedule({ publishedAt: collection.publishedAt, expiresAt: collection.expiresAt, storeOn: collection.storeEnabled && !!collection.priceSheetId, sent: collection.salesEmailsSent }),
        storeEnabled: collection.storeEnabled,
        priceSheetId: collection.priceSheetId,
        slideshowEnabled: collection.slideshowEnabled,
        slideshowMusicUrl: collection.slideshowMusicUrl,
        coverAnimation: collection.coverAnimation,
        navStyle: collection.navStyle,
        seoIndexing: collection.seoIndexing,
        showOnHomepage: collection.showOnHomepage,
        clientOnlyDownloads: collection.clientOnlyDownloads,
        emailedDownloadAll: collection.emailedDownloadAll,
        zipPartSize: collection.zipPartSize,
        desktopOnlyZip: collection.desktopOnlyZip,
        favoritesEnabled: collection.favoritesEnabled,
        socialSharing: collection.socialSharing,
        galleryAssist: collection.galleryAssist,
        language: collection.language,
        tvCode: collection.tvCode, // GLE-145
      }}
      initialView={view === "design" ? "design" : view === "more" ? "more" : undefined}
      extraMore={
        <MoreOptions
          initial={{
            id: collection.id,
            customBg: collection.customBg,
            customText: collection.customText,
            customAccent: collection.customAccent,
            showFilenames: collection.showFilenames,
            clientCanHide: collection.clientCanHide,
            assistCards: collection.assistCards,
            signupPopup: collection.signupPopup,
            signupPopupDelay: collection.signupPopupDelay,
            favoriteLimit: collection.favoriteLimit,
            pinEnabled: collection.pinEnabled,
            pinSingle: collection.pinSingle,
            emailSingle: collection.emailSingle,
            singleSize: collection.singleSize,
            downloadCapTotal: collection.downloadCapTotal,
            downloadAllowedEmails: collection.downloadAllowedEmails,
            tags: collection.tags.split(",").filter(Boolean).join(", "),
            contactId: collection.contactId,
            expiryReminderDays2: collection.expiryReminderDays2,
            expiryReminderDays3: collection.expiryReminderDays3,
            expiryReminderText: collection.expiryReminderText,
            expiryReminderIncludePin: collection.expiryReminderIncludePin,
            expiryReminderIncludePassword: collection.expiryReminderIncludePassword,
          }}
          presets={presets}
          sets={collection.sets.map((s) => ({ id: s.id, name: s.name, downloadEnabled: s.downloadEnabled }))}
          contacts={contacts}
          allTags={allTags}
        />
      }
      photos={collection.photos}
      priceSheets={priceSheets}
      timezone={user.timezone}
      mailConnected={resendConnected()}
      extraDownload={<AccessGroupsSection collectionId={collection.id} slug={collection.slug} sets={collection.sets} />}
    />
  );
}

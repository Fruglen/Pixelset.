import { displayWeightVars } from "@/lib/brand";
import { parsePolicies, policySections } from "@/lib/gallery-policies";
import { storeExtraT } from "@/lib/gallery-i18n-extra";
import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { galleryT } from "@/lib/gallery-i18n";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { galleryGate, ownsFavoriteList, readGalleryAccess } from "@/lib/gallery-auth";
import { needsEmailVerification } from "@/lib/gallery-verify";
import { paletteById, fontById } from "@/lib/design";
import { brandFor } from "@/lib/brand";
import { photoWatermarked } from "@/lib/watermark";
import GalleryGate from "./gallery-gate";
import GalleryView, { type GalleryData } from "./gallery-view";
import { GALLERY_LIMITS, planFor } from "@/lib/plans";
import { activeBannerCoupons } from "@/lib/store";
import { qualityOptions, signedFilmUrl } from "@/lib/video-stream";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

// Final pass: the per gallery SEO toggle (Collection.seoIndexing) drives the
// robots meta. Default is noindex until the photographer opts in.
export async function generateMetadata(props: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const params = await props.params;
  const c = await db.collection.findUnique({
    where: { slug: params.slug },
    select: { name: true, seoIndexing: true, user: { select: { galleryFaviconUrl: true } } },
  });
  if (!c) return {};
  return {
    title: c.name,
    ...(c.user.galleryFaviconUrl ? { icons: { icon: c.user.galleryFaviconUrl } } : {}),
    robots: c.seoIndexing ? { index: true, follow: true } : { index: false, follow: false },
  };
}

export default async function GalleryPage(
  props: {
    params: Promise<{ slug: string }>;
    searchParams: Promise<{ qs?: string; list?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const collection = await db.collection.findUnique({
    where: { slug: params.slug },
    include: {
      user: { select: { id: true, businessName: true, name: true, watermarkText: true, previewSize: true, previewQuality: true, galleryPolicies: true } },
      accessGroups: true,
      sets: {
        orderBy: { order: "asc" },
        include: {
          photos: {
            where: { deletedAt: null },
            orderBy: { order: "asc" },
            // GLE-172: film chapters for the client player
            include: { chapters: { orderBy: { order: "asc" } } },
          },
        },
      },
      priceSheet: {
        include: {
          products: {
            where: { active: true },
            orderBy: { order: "asc" },
            include: { variants: { orderBy: { order: "asc" } } },
          },
        },
      },
    },
  });
  if (!collection) notFound();

  const viewer = await getCurrentUser();
  const isOwner = viewer?.id === collection.userId;
  const palette = paletteById(collection.palette);
  const font = fontById(collection.fontPairing);
  const themeVars: Record<string, string> = {
    "--g-bg": palette.bg,
    "--g-text": palette.text,
    "--g-accent": palette.accent,
    "--g-muted": palette.muted,
    "--g-display": font.display,
    "--g-body": font.body,
    // Pixora's own heading face is set heavy; a chosen pairing keeps its weight.
    ...displayWeightVars(font.display),
  };
  // G20: custom collection colours override the palette one by one.
  if (collection.customBg) themeVars["--g-bg"] = collection.customBg;
  if (collection.customText) {
    themeVars["--g-text"] = collection.customText;
    themeVars["--g-muted"] = `${collection.customText}33`;
  }
  if (collection.customAccent) themeVars["--g-accent"] = collection.customAccent;

  const brand = collection.user.businessName || collection.user.name;
  // Fix batch 2026-11-20: gallery interface language (never the photographer's content)
  const { t, tag: langTag, lang } = galleryT(collection.language);

  // --- Quick Share mode: curated selection, bypasses all gates ---
  const qsToken = searchParams.qs;
  let quickPhotoIds: string[] | null = null;
  if (qsToken) {
    const qs = await db.quickShare.findUnique({ where: { token: qsToken } });
    if (qs && qs.collectionId === collection.id) {
      quickPhotoIds = qs.photoIds.split(",").filter(Boolean);
    }
  }

  if (!quickPhotoIds) {
    // Status gates (owner always previews)
    // One access decision, shared with the /media route (GLE-115).
    const gate = isOwner ? null : galleryGate(collection, await readGalleryAccess(collection.id));
    if (!isOwner) {
      if (gate === "draft") {
        return (
          <GateShell themeVars={themeVars} brand={brand} lang={langTag}>
            <p className="text-sm opacity-70">{t("notAvailable")}</p>
          </GateShell>
        );
      }
      if (gate === "expired") {
        return (
          <GateShell themeVars={themeVars} brand={brand} lang={langTag}>
            <h1 className="gallery-display text-3xl mb-3">{collection.name}</h1>
            <p className="text-sm opacity-70">{t("expired", { brand })}</p>
          </GateShell>
        );
      }
      if (gate === "prerelease") {
        return (
          <GalleryGate
            mode="prerelease"
          optIn={collection.campaignOptIn}
            slug={collection.slug}
            collectionName={collection.name}
            brand={brand}
            themeVars={themeVars}
          lang={lang}
          />
        );
      }
    }

    if (gate === "password") {
      return (
        <GalleryGate
          mode="password"
          hasGroups={collection.accessGroups.length > 0}
          slug={collection.slug}
          collectionName={collection.name}
          brand={brand}
          themeVars={themeVars}
          lang={lang}
        />
      );
    }
    if (gate === "email") {
      return (
        <GalleryGate
          mode="email"
          optIn={collection.campaignOptIn}
          slug={collection.slug}
          collectionName={collection.name}
          brand={brand}
          themeVars={themeVars}
          lang={lang}
        />
      );
    }
  }

  const access = await readGalleryAccess(collection.id);
  // Phase 5B platform: a viewer who entered with an access group code sees only
  // that group's sets (none chosen = every non exclusive set) and gets the
  // group's own download rights. The download route enforces the same rules.
  const group = !isOwner && access.group ? collection.accessGroups.find((g) => g.id === access.group) ?? null : null;
  const groupSetIds = group ? group.setIds.split(",").filter(Boolean) : [];
  const offeredSizes = collection.downloadSizes.split(",").filter(Boolean);
  const groupSizes = group
    ? group.downloadSizes
        .split(",")
        .filter((s) => offeredSizes.includes(s))
    : null;
  // Preview renditions: the photographer's preview size and quality (cache key).
  const pv = `${collection.user.previewSize}-${collection.user.previewQuality}`;

  // GLE-115: what a non-owner receives instead of the original. Quick Share
  // visitors have no access cookie, so their token travels on the URL.
  const qsParam = quickPhotoIds && qsToken ? `qs=${encodeURIComponent(qsToken)}` : "";
  const visitorUrl = (p: { id: string; mediaType: string }, wm: boolean) => {
    if (p.mediaType !== "IMAGE") return "";
    if (wm) return `/api/wm/${p.id}?w=2048&v=${pv}${qsParam ? `&${qsParam}` : ""}`;
    return `/api/preview/${p.id}?w=2048&v=${pv}${qsParam ? `&${qsParam}` : ""}`;
  };
  // Only for photos that passed the set filters below. The cover fallback loads
  // a photo outside those filters, so it must keep using visitorUrl.
  const entitledVideoUrl = (p: { url: string }) =>
    qsParam && p.url.startsWith("/media/") ? `${p.url}?${qsParam}` : p.url;
  const visitorPoster = (p: { id: string; mediaType: string; posterUrl: string }) => {
    if (p.mediaType === "RAW") return `/api/preview/${p.id}?w=1024${qsParam ? `&${qsParam}` : ""}`;
    if (!p.posterUrl) return "";
    return qsParam && p.posterUrl.startsWith("/media/") ? `${p.posterUrl}?${qsParam}` : p.posterUrl;
  };

  // G12: films play through signed /api/video links, one per quality, so the
  // player can switch to the 720p data saver and AirPlay/Chromecast receivers
  // (which never carry this visitor's cookies) can fetch the film. Uploads are
  // already scaled to the plan's resolution, so the stored file is the top quality.
  const filmSources = (p: { id: string; width: number | null; height: number | null; renditions: string }) =>
    qualityOptions(p, true).map((o) => ({ q: o.q, label: o.label, url: signedFilmUrl(p.id, o.q) }));

  // Build visible photo data
  const hasExclusiveSets = collection.sets.some((s) => s.clientExclusive);
  const sets = collection.sets
    .filter((s) => {
      if (!s.clientExclusive) return true;
      if (isOwner) return true;
      return access.sets.includes(s.id);
    })
    .filter((s) => !group || groupSetIds.length === 0 || groupSetIds.includes(s.id))
    .map((s) => ({
      id: s.id,
      name: s.name,
      clientExclusive: s.clientExclusive,
      description: s.description, // G04
      downloadEnabled: s.downloadEnabled, // G51
      photos: s.photos
        .filter((p) => (isOwner ? true : !p.isPrivate))
        // G32: a photo a client hid is only shown to that client (and the owner).
        .filter((p) => isOwner || !p.hiddenByClient || p.hiddenByClient === access.email)
        .filter((p) => (quickPhotoIds ? quickPhotoIds.includes(p.id) : true))
        .map((p) => {
          const wm = p.mediaType !== "VIDEO" && photoWatermarked(collection.watermark, p.watermarkMode);
          return {
          id: p.id,
          embedUrl: p.mediaType === "EMBED" ? p.embedUrl : "", // G15
          hidden: !!p.hiddenByClient, // G32
          capturedAt: p.capturedAt ? p.capturedAt.toISOString() : null, // G69
          // GLE-115: visitors get the original only for videos they may view.
          // Image and RAW entries stay rendition URLs.
          url: p.mediaType === "VIDEO" && !p.isExternal ? filmSources(p)[0].url : isOwner ? p.url : p.mediaType === "VIDEO" ? entitledVideoUrl(p) : visitorUrl(p, wm),
          sources: p.mediaType === "VIDEO" && !p.isExternal ? filmSources(p) : undefined, // G12
          filename: p.filename,
          width: p.width,
          height: p.height,
          isPrivate: p.isPrivate,
          mediaType: p.mediaType,
          durationSec: p.durationSec,
          posterUrl: isOwner
            ? p.posterUrl || (p.mediaType === "RAW" ? `/api/preview/${p.id}?w=1024` : p.posterUrl)
            : visitorPoster(p),
          fileSize: p.fileSize,
          starred: p.starred,
          filmType: p.mediaType === "VIDEO" ? p.filmType : "", // GLE-143
          // GLE-172: chapter list + seek-bar markers in the client player
          chapters:
            p.mediaType === "VIDEO"
              ? p.chapters.map((c) => ({ id: c.id, title: c.title, startSeconds: c.startSeconds }))
              : [],
          // GLE-175: per-film download switch
          downloadDisabled: p.mediaType === "VIDEO" ? p.downloadDisabled : false,
          // Phase 5B: watermark rendered into the preview image server side
          wm,
          pv,
          maxW: collection.user.previewSize,
          // GLE-116: the client builds /api/wm URLs and must keep the token.
          qs: qsParam ? qsToken : undefined,
        };
        }),
    }))
    .filter((s) => s.photos.length > 0 || !quickPhotoIds);

  const allPhotos = sets.flatMap((s) => s.photos);
  const coverCandidates = allPhotos.filter((p) => p.mediaType !== "RAW" || p.posterUrl);
  const coverPhoto = collection.coverPhotoId
    ? allPhotos.find((p) => p.id === collection.coverPhotoId) ??
      // GLE-116: a visitor's cover must be a photo they may view. The lookup
      // outside the set filters is for the owner only.
      (!isOwner ? coverCandidates[0] ?? null : await db.photo.findUnique({ where: { id: collection.coverPhotoId } }).then((p) =>
        p
          ? {
              id: p.id,
              url: isOwner ? p.url : visitorUrl(p, p.mediaType !== "VIDEO" && photoWatermarked(collection.watermark, p.watermarkMode)),
              filename: p.filename,
              width: p.width,
              height: p.height,
              isPrivate: p.isPrivate,
              mediaType: p.mediaType,
              durationSec: p.durationSec,
              posterUrl: isOwner
                ? p.posterUrl || (p.mediaType === "RAW" ? `/api/preview/${p.id}?w=1024` : p.posterUrl)
                : visitorPoster(p),
              fileSize: p.fileSize,
              starred: p.starred,
              wm: !isOwner && p.mediaType !== "VIDEO" && photoWatermarked(collection.watermark, p.watermarkMode),
              pv,
              maxW: collection.user.previewSize,
            }
          : null
      ))
    : coverCandidates[0] ?? null;

  // Comments for visible photos
  const comments = await db.comment.findMany({
    where: { photoId: { in: allPhotos.map((p) => p.id) } },
    orderBy: { createdAt: "asc" },
  });

  // Favorite lists for this viewer. GLE-122: a typed email alone shows none of
  // them; the viewer must have confirmed it or created the list in this browser.
  const lists = access.email
    ? (
        await db.favoriteList.findMany({
          where: { collectionId: collection.id, clientEmail: access.email },
          include: { favorites: true },
          orderBy: { createdAt: "asc" },
        })
      ).filter((l) => ownsFavoriteList(l, access))
    : [];
  const needsVerification = !isOwner && (await needsEmailVerification(collection.id, access));

  // Storefront: assigned price sheet + store settings (Phase 4)
  // Plans build (P18): the studio's terms and policies, linked from every gallery.
  const galleryPolicies = parsePolicies(collection.user.galleryPolicies);
  const policyKeys = policySections(galleryPolicies);
  const policyX = storeExtraT(lang);
  let store: GalleryData["store"] = null;
  if (collection.storeEnabled && collection.priceSheet && collection.priceSheet.products.length > 0) {
    const { getStoreProfile } = await import("@/lib/store");
    const { parseFrames } = await import("@/lib/store-rates");
    const { effectiveVariantPriceCents, parsePackageItems } = await import("@/lib/store-pricing");
    const storeProfile = await getStoreProfile(collection.userId);
    const allProducts = collection.priceSheet.products;
    store = {
      products: allProducts.map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        description: p.description,
        // MARKUP products show the derived price (lab cost + markup), not the stored base.
        variants: p.variants.map((v) => ({
          id: v.id,
          name: v.name,
          priceCents: effectiveVariantPriceCents(p, v, storeProfile.rounding),
        })),
        frames: parseFrames(p.frameOptions),
        allPhotos: p.allPhotos,
        pickCount: p.pickCount,
        photoSlots: p.photoSlots,
        layoutIds: p.layoutIds,
        mockupScene: p.mockupScene,
        includes:
          p.category === "PACKAGE"
            ? parsePackageItems(p.packageItems).map((c) => {
                const cp = allProducts.find((x) => x.id === c.productId);
                const cv = cp?.variants.find((x) => x.id === c.variantId);
                return cp ? `${c.qty}× ${cp.name}${cv ? ` (${cv.name})` : ""}` : "An included product";
              })
            : undefined,
      })),
      // Store build (S08, S52): photos chosen for product previews, and the studio's public shop page.
      showcase: ((await db.storeShowcase.findUnique({ where: { collectionId: collection.id } }))?.photoIds ?? "").split(",").filter(Boolean),
      storeOpen: storeProfile.storeOpen,
      closedMessage: storeProfile.closedMessage,
      currency: storeProfile.currency,
      taxMode: storeProfile.taxMode,
      taxEnabled: storeProfile.taxEnabled,
      taxRate: storeProfile.taxRate,
      digitalLicense: storeProfile.digitalLicense,
      termsOfSale: storeProfile.termsOfSale,
      policiesUrl: policyKeys.length ? `/g/${collection.slug}/policies` : "",
      policiesRequired: policyKeys.length > 0 && galleryPolicies.requireAccept,
    };
  }

  // Night build (Pricing lane): the remove branding unlock hides the
  // Powered by footer on paid Client Gallery plans.
  const ownerPlan = await planFor(collection.userId);

  // Download fix 2026-12-10: on plans that cap downloads (Original is served
  // at 3600px), offering both Original and High Resolution gives the client
  // the same file twice under two names — collapse them to High Resolution.
  const capPx = GALLERY_LIMITS[ownerPlan.gallery].maxDownloadPx;
  let clientSizes = (groupSizes ?? offeredSizes).slice();
  if (capPx && clientSizes.includes("original")) {
    clientSizes = clientSizes.filter((s) => s !== "original");
    if (!clientSizes.includes("high3600")) clientSizes.unshift("high3600");
  }

  // Final pass: store coupon banners (Coupon.showBanner) for the top of the gallery.
  const banners = quickPhotoIds
    ? []
    : (await activeBannerCoupons(collection.userId)).map((b) => ({
        id: b.id,
        code: b.code,
        text: b.text.includes(b.code) ? b.text : `${b.text} Use code ${b.code}.`,
      }));

  // G48 / G49: what this client already downloaded, and how many downloads are left.
  const dlKey = access.email || (await cookies()).get("pxl_cid")?.value || "";
  const capsOn = !isOwner && (collection.freeDownloadCap !== null || collection.downloadCapTotal !== null);
  let downloadedIds: string[] = [];
  let downloadsLeft: number | null = null;
  if (capsOn) {
    const mine = dlKey
      ? await db.downloadLog.findMany({ where: { collectionId: collection.id, clientKey: dlKey }, select: { photoId: true } })
      : [];
    downloadedIds = Array.from(new Set(mine.map((l) => l.photoId).filter(Boolean)));
    const lefts: number[] = [];
    if (collection.freeDownloadCap !== null) lefts.push(Math.max(0, collection.freeDownloadCap - downloadedIds.length));
    if (collection.downloadCapTotal !== null) {
      const total = await db.downloadLog.count({ where: { collectionId: collection.id } });
      lefts.push(Math.max(0, collection.downloadCapTotal - total));
    }
    downloadsLeft = Math.min(...lefts);
  }
  // G32: only a client the photographer named may hide photos from guests.
  let canHide = false;
  if (collection.clientCanHide && !isOwner && !quickPhotoIds && access.email) {
    const { namedClientEmails } = await import("@/lib/gallery-verify");
    const named = await namedClientEmails(collection.id);
    collection.downloadAllowedEmails.split("\n").filter(Boolean).forEach((e) => named.add(e));
    canHide = named.has(access.email) && !needsVerification;
  }
  // G61: a favorite list opened from its share link (the gallery's own gates still apply).
  let sharedList: GalleryData["sharedList"] = null;
  if (searchParams.list && /^[A-Za-z0-9_-]{8,40}$/.test(searchParams.list) && collection.favoritesEnabled) {
    const sl = await db.favoriteList.findFirst({
      where: { shareToken: searchParams.list, collectionId: collection.id },
      include: { favorites: { select: { photoId: true } } },
    });
    if (sl) sharedList = { name: sl.name, by: sl.clientName.split(/\s+/)[0] || "", photoIds: sl.favorites.map((f) => f.photoId) };
  }
  // G57: lists the photographer prepared (name, instructions, limit).
  const presetLists = await db.favoriteList.findMany({
    where: { collectionId: collection.id, isPreset: true },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, instructions: true, selectionLimit: true },
  });

  const data: GalleryData = {
    showFilenames: collection.showFilenames,
    clientCanHide: collection.clientCanHide && !quickPhotoIds,
    pinSingle: collection.pinSingle || collection.clientOnlyDownloads,
    emailSingle: collection.emailSingle,
    singleSize: group ? "" : collection.singleSize,
    downloadsLeft,
    downloadCapTotal: collection.downloadCapTotal,
    downloadedIds,
    signupPopup: collection.signupPopup && !isOwner && !quickPhotoIds,
    signupPopupDelay: collection.signupPopupDelay,
    assistCards: collection.assistCards.split(",").filter(Boolean),
    favoriteLimit: collection.favoriteLimit,
    presetLists,
    canHide,
    sharedList,
    id: collection.id,
    slug: collection.slug,
    name: collection.name,
    hideBranding: GALLERY_LIMITS[ownerPlan.gallery].removeBranding,
    eventDate: collection.eventDate ? collection.eventDate.toISOString() : null,
    brand,
    brandLogoUrl: (await brandFor(collection.userId)).logoUrl,
    watermark: collection.watermark,
    watermarkText: collection.user.watermarkText || brand,
    coverStyle: collection.coverStyle,
    // Phase 5B: a separately uploaded cover image (JPEG, PNG, WEBP or an
    // animated GIF served untouched) wins over a collection photo.
    coverUrl: collection.coverImageUrl
      ? collection.coverImageUrl
      : coverPhoto?.mediaType === "VIDEO"
        ? (isOwner ? coverPhoto.url : coverPhoto.posterUrl)
        : coverPhoto?.mediaType === "RAW"
          ? coverPhoto.posterUrl
          : coverPhoto ? (coverPhoto.wm ? `/api/wm/${coverPhoto.id}?w=2048${qsParam ? `&${qsParam}` : ""}` : !isOwner ? coverPhoto.url : /\.gif$/i.test(coverPhoto.url) ? coverPhoto.url : `/api/preview/${coverPhoto.id}?w=2560&v=${pv}`) : "",
    // A visitor's video cover is its poster image, so it renders as an image.
    coverMediaType: collection.coverImageUrl ? "IMAGE" : coverPhoto?.mediaType === "VIDEO" && !isOwner ? "IMAGE" : coverPhoto?.mediaType ?? "IMAGE",
    coverVideoUrl: collection.coverVideoUrl,
    focalX: collection.focalX,
    focalY: collection.focalY,
    gridStyle: collection.gridStyle,
    thumbSize: collection.thumbSize,
    gridSpacing: collection.gridSpacing,
    downloadEnabled: collection.downloadEnabled && (!group || (group.canDownload && (groupSizes?.length ?? 0) > 0)),
    videoDownloadEnabled: collection.videoDownloadEnabled,
    pinEnabled: collection.pinEnabled,
    freeDownloadCap: collection.freeDownloadCap,
    downloadSizes: clientSizes,
    accessGroup: group ? { name: group.name, canDownload: group.canDownload } : null,
    hasAccessGroups: collection.accessGroups.length > 0,
    allowSingle: collection.allowSingle,
    allowZip: collection.allowZip && !quickPhotoIds,
    isOwner,
    collectionId: collection.id,
    campaignOptIn: collection.campaignOptIn,
    banners,
    favoritesEnabled: collection.favoritesEnabled,
    navStyle: collection.navStyle,
    socialSharing: collection.socialSharing,
    galleryAssist: collection.galleryAssist,
    emailedDownloadAll: collection.emailedDownloadAll,
    coverAnimation: collection.coverAnimation,
    language: lang,
    isQuickShare: !!quickPhotoIds,
    quickShareToken: quickPhotoIds ? qsToken ?? "" : "",
    store,
    slideshowEnabled: collection.slideshowEnabled && !quickPhotoIds,
    slideshowMusicUrl: collection.slideshowMusicUrl,
    hasExclusiveSets,
    // GLE-145: the TV pairing code is shown only to viewers who passed the gates above.
    tvCode: quickPhotoIds ? "" : collection.tvCode,
    viewerEmail: access.email,
    needsVerification,
    viewerName: access.name,
    sets,
    comments: comments.map((cm) => ({
      id: cm.id,
      photoId: cm.photoId,
      authorName: cm.authorName || cm.authorEmail || "Guest",
      body: cm.body,
      timecodeSec: cm.timecodeSec,
      createdAt: cm.createdAt.toISOString(),
    })),
    lists: lists.map((l) => ({
      id: l.id,
      name: l.name,
      selectionLimit: l.selectionLimit,
      instructions: l.instructions,
      shareToken: l.shareToken ?? "",
      submittedAt: l.submittedAt ? l.submittedAt.toISOString() : null,
      favorites: l.favorites.map((f) => ({ photoId: f.photoId, note: f.note })),
    })),
  };

  return (
    <div className="gallery-root" lang={langTag} style={themeVars as unknown as React.CSSProperties}>
      <GalleryView data={data} />
      {policyKeys.length > 0 && (
        <nav aria-label={policyX("policyTerms")} data-testid="gallery-policies" className="flex flex-wrap justify-center gap-x-5 px-4 pb-6 text-xs opacity-70">
          {policyKeys.map((k) => (
            <a key={k} href={`/g/${collection.slug}/policies#${k}`} className="underline min-h-[44px] inline-flex items-center">
              {policyX(k === "terms" ? "policyTerms" : k === "privacy" ? "policyPrivacy" : "policyRefunds")}
            </a>
          ))}
        </nav>
      )}
    </div>
  );
}

function GateShell({
  children,
  themeVars,
  brand,
  lang,
}: {
  children: React.ReactNode;
  themeVars: Record<string, string>;
  brand: string;
  lang: string;
}) {
  return (
    <div
      lang={lang}
      className="gallery-root flex flex-col items-center justify-center min-h-screen px-4"
      style={themeVars as unknown as React.CSSProperties}
    >
      <p className="gallery-display text-lg mb-8 opacity-80">{brand}</p>
      <div className="text-center max-w-sm">{children}</div>
    </div>
  );
}

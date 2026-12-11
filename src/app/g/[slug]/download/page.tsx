import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { galleryT } from "@/lib/gallery-i18n";
import DownloadAllForm from "./download-form";

export const dynamic = "force-dynamic";

// GLE-232 (E10): bulk download is a separate PAGE (opened in a new
// tab from the gallery header), not an in-page dialog: "DOWNLOAD PHOTOS",
// an email field (used to notify when the files are ready) and the download
// PIN, then a black NEXT button. NEXT hands off to the existing emailed
// download flow (/api/download?email=1), which validates the PIN server-side.
export default async function GalleryDownloadPage(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const collection = await db.collection.findUnique({
    where: { slug: params.slug },
    select: {
      name: true,
      slug: true,
      pinEnabled: true,
      downloadEnabled: true,
      allowZip: true,
      language: true,
      user: { select: { businessName: true, name: true } },
    },
  });
  if (!collection) notFound();
  const brand = collection.user.businessName || collection.user.name;
  const { t } = galleryT(collection.language);

  return (
    <main className="min-h-screen bg-white text-neutral-900 flex items-start justify-center px-4 py-16">
      <div className="w-full max-w-md">
        <h1 className="text-sm font-semibold tracking-[0.2em] uppercase mb-3">{t("downloadAll")}</h1>
        {!collection.downloadEnabled || !collection.allowZip ? (
          <p className="text-sm text-neutral-600">{t("downloadsDisabled")}</p>
        ) : (
          <DownloadAllForm
            slug={collection.slug}
            pinEnabled={collection.pinEnabled}
            strings={{
              body: t("dlAllBody", { brand }),
              yourEmail: t("yourEmail"),
              pinLabel: t("pinLabel"),
              next: t("nextBtn"),
              queuedTitle: t("downloadAll"),
              queuedBody: t("zipPreparing"),
              invalidPin: "",
              genericError: t("preparing"),
            }}
          />
        )}
        <p className="mt-8 text-xs text-neutral-400">{collection.name} · {brand}</p>
      </div>
    </main>
  );
}

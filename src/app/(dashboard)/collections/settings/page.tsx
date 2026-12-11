import Link from "next/link";
import { requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { cnameTarget } from "@/lib/site-domains";
import { galleryDomainToken } from "@/lib/gallery-domain";
import { GALLERY_LIMITS, parsePlan } from "@/lib/plans";
import { WATERMARK_POSITIONS } from "@/lib/watermark";
import { TIMEZONES } from "@/lib/utils";
import { DEFAULT_TEMPLATES, GALLERY_EMAIL_TEMPLATE_ROWS } from "@/lib/emails";
import PresetsClient from "../presets/presets-client";
import PreviewQualitySection from "../../settings/gallery/preview-quality";
import { GalleryAccountSettings } from "./gallery-account";
import { BrandingTab } from "./branding-tab";
import { WatermarkTab } from "./watermark-tab";
import { EmailTemplatesTab } from "./email-templates-tab";
import { PreferencesTab } from "./preferences-tab";
import { IntegrationsTab } from "./integrations-tab";
import { readNotificationPrefs } from "@/lib/account-prefs";

export const dynamic = "force-dynamic";

// Run 3 wave A (GLE-211): Client Gallery > Settings as the six tabs,
// each its own view, linkable via ?tab=.
const TABS = [
  { id: "branding", label: "Branding" },
  { id: "watermark", label: "Watermark" },
  { id: "presets", label: "Presets" },
  { id: "email-templates", label: "Email Templates" },
  { id: "preferences", label: "Preferences" },
  { id: "integrations", label: "Integrations" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export default async function ClientGallerySettingsPage(props: { searchParams: Promise<{ tab?: string }> }) {
  const searchParams = await props.searchParams;
  const user = (await requirePageUser());
  const tab: TabId = (TABS.find((t) => t.id === searchParams.tab)?.id ?? "branding") as TabId;
  const limits = GALLERY_LIMITS[parsePlan(user.plan).gallery];

  let body: React.ReactNode = null;
  if (tab === "branding") {
    body = (
      <BrandingTab
        initial={{ businessName: user.businessName, logoUrl: user.brandLogoUrl, faviconUrl: user.galleryFaviconUrl }}
        brandingOn={!limits.removeBranding}
      />
    );
  } else if (tab === "watermark") {
    const [defaultPreset, collections] = await Promise.all([
      user.galleryDefaultPresetId ? db.preset.findFirst({ where: { id: user.galleryDefaultPresetId, userId: user.id } }) : null,
      db.collection.findMany({ where: { userId: user.id, deletedAt: null }, select: { id: true } }),
    ]);
    let defaults: Record<string, unknown> = {};
    try {
      defaults = defaultPreset ? JSON.parse(defaultPreset.settings) : {};
    } catch {}
    body = (
      <WatermarkTab
        initial={{
          enabled: defaults.watermark === true,
          mode: user.watermarkMode === "image" ? "image" : "text",
          text: user.watermarkText || user.businessName || user.name,
          imageUrl: user.watermarkImageUrl,
          position: user.watermarkPosition,
          opacity: user.watermarkOpacity,
          scale: user.watermarkScale,
        }}
        defaultPresetId={defaultPreset?.id ?? ""}
        collectionIds={collections.map((c) => c.id)}
        positions={WATERMARK_POSITIONS}
      />
    );
  } else if (tab === "presets") {
    const presets = await db.preset.findMany({ where: { userId: user.id }, orderBy: { name: "asc" } });
    body = <PresetsClient embedded presets={presets.map((p) => ({ id: p.id, name: p.name, settings: p.settings }))} />;
  } else if (tab === "email-templates") {
    const [custom, galleryTemplates] = await Promise.all([
      db.emailTemplate.findMany({ where: { userId: user.id, key: { in: GALLERY_EMAIL_TEMPLATE_ROWS.map((r) => r.key) } } }),
      db.galleryEmailTemplate.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } }),
    ]);
    const byKey = new Map(custom.map((c) => [c.key, c]));
    body = (
      <EmailTemplatesTab
        rows={GALLERY_EMAIL_TEMPLATE_ROWS.map((r) => {
          const def = DEFAULT_TEMPLATES.find((d) => d.key === r.key)!;
          const c = byKey.get(r.key);
          return { key: r.key, label: r.label, tokens: def.tokens, subject: c?.subject ?? def.subject, body: c?.body ?? def.body, customized: !!c };
        })}
        custom={galleryTemplates.map((t) => ({ id: t.id, name: t.name, subject: t.subject, body: t.body }))}
      />
    );
  } else if (tab === "preferences") {
    const [presets, sheets] = await Promise.all([
      db.preset.findMany({ where: { userId: user.id }, orderBy: { name: "asc" }, select: { id: true, name: true, settings: true } }),
      db.priceSheet.findMany({ where: { userId: user.id }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    ]);
    const token = galleryDomainToken(user.id);
    const domainName = user.galleryDomain || "yourdomain.com";
    body = (
      <>
        <PreferencesTab
          presets={presets}
          defaultPresetId={user.galleryDefaultPresetId}
          priceSheets={sheets}
          galleryNotifications={readNotificationPrefs(user.notificationPrefs).gallery}
        />
        <div className="mt-10 space-y-6">
          <GalleryAccountSettings
            sections={["timezone", "domain"]}
            initial={{
              homeSlug: user.galleryHomeSlug ?? "",
              homeTitle: user.galleryHomeTitle,
              gaId: user.galleryGaId,
              defaultPresetId: user.galleryDefaultPresetId,
              domain: user.galleryDomain,
              domainStatus: user.galleryDomainStatus,
              domainNote: user.galleryDomainNote,
              logoUrl: user.brandLogoUrl,
              timezone: user.timezone,
            }}
            timezones={TIMEZONES.includes(user.timezone) ? TIMEZONES : [user.timezone, ...TIMEZONES]}
            presets={[]}
            collections={[]}
            domainHelp={{ cname: cnameTarget(), txtName: `_pixora.${domainName}`, txtValue: `pixora-verify=${token}` }}
            domainAllowed={limits.customDomain}
          />
          <PreviewQualitySection initial={{ previewSize: user.previewSize, previewQuality: user.previewQuality }} />
        </div>
      </>
    );
  } else {
    body = <IntegrationsTab gaId={user.galleryGaId} fbPixelId={user.galleryFbPixelId} />;
  }

  return (
    <div>
      <h1 className="text-2xl font-semibold text-neutral-900 mb-5">Settings</h1>
      <div className="border-b border-neutral-200 flex gap-6 overflow-x-auto mb-6">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={`/collections/settings?tab=${t.id}`}
            className={`pb-2.5 text-sm whitespace-nowrap ${tab === t.id ? "tab-active" : "tab-inactive"}`}
          >
            {t.label}
          </Link>
        ))}
      </div>
      {body}
    </div>
  );
}

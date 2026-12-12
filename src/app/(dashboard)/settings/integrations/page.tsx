import Link from "next/link";
import { requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { processorStatus } from "@/lib/processors";
import { stripeTaxReady } from "@/lib/store-tax";
import { appleReady } from "@/lib/apple-auth";
import { googleOAuthConfigured } from "@/lib/google-calendar";
import { hubspotConnected, quickbooksConnected } from "@/lib/accounting";
import { resendConnected } from "@/lib/mailer";
import { b2Enabled, b2Missing } from "@/lib/storage";
import { DomainHelper } from "./domain-helper";
import { entriReady } from "@/lib/entri";

export const dynamic = "force-dynamic";

// Plans build 2026-12-11 (P22): every connection in one place, each with an
// honest state: on, ready to switch on, or waiting for a key on the server.
type State = "on" | "ready" | "needs-key" | "manual";
interface Item {
  name: string;
  what: string;
  state: State;
  note?: string;
  href?: string;
  action?: string;
}

const BADGE: Record<State, { text: string; cls: string }> = {
  on: { text: "Connected", cls: "bg-ok-50 text-ok-800" },
  ready: { text: "Ready to set up", cls: "bg-sky-50 text-sky-800" },
  "needs-key": { text: "Not connected yet", cls: "bg-amber-50 text-amber-800" },
  manual: { text: "Works by link", cls: "bg-neutral-100 text-neutral-700" },
};

export default async function IntegrationsPage() {
  const user = await requirePageUser();
  const [site, studio] = await Promise.all([
    db.website.findFirst({ where: { userId: user.id }, select: { gaId: true, fbPixelId: true, instagramToken: true, customDomain: true } }).catch(() => null),
    db.studioProfile.findFirst({ where: { userId: user.id }, select: { googleRefreshToken: true } }).catch(() => null),
  ]);
  const pay = processorStatus();
  const whcc = !!process.env.WHCC_API_KEY;
  const prodigi = !!process.env.PRODIGI_API_KEY;
  const google = googleOAuthConfigured();
  const groups: { title: string; items: Item[] }[] = [
    {
      title: "Payments and tax",
      items: [
        { name: "Stripe", what: "Card, Apple Pay and Google Pay for invoices, bookings and store orders.", state: pay.stripe ? "on" : "needs-key", note: pay.stripe ? "" : "Needs STRIPE_SECRET_KEY on the server.", href: "/studio/settings", action: "Payment settings" },
        { name: "PayPal", what: "PayPal at checkout.", state: pay.paypal ? "on" : "needs-key", note: pay.paypal ? "" : "Needs PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET.", href: "/studio/settings", action: "Payment settings" },
        { name: "Stripe Tax", what: "Works out sales tax for each client's address and keeps a tax report.", state: stripeTaxReady() ? "on" : "needs-key", note: stripeTaxReady() ? "" : "Needs Stripe plus STRIPE_TAX_ENABLED=1.", href: "/store/taxes", action: "Tax settings" },
      ],
    },
    {
      title: "Print labs",
      items: [
        { name: "WHCC", what: "Store orders are sent to the lab after payment, with tracking updates.", state: whcc ? "on" : "needs-key", note: whcc ? "" : "Lab not connected yet. Needs a WHCC account and WHCC_API_KEY.", href: "/store/settings", action: "Lab settings" },
        { name: "Prodigi", what: "Worldwide print lab for orders outside the United States.", state: prodigi ? "on" : "needs-key", note: prodigi ? "" : "Lab not connected yet. Needs PRODIGI_API_KEY.", href: "/store/settings", action: "Lab settings" },
        { name: "Any other lab", what: "A print-ready order sheet is emailed to the lab you choose.", state: "ready", href: "/store/settings", action: "Lab settings" },
      ],
    },
    {
      title: "Calendar and meetings",
      items: [
        { name: "Google Calendar", what: "Two-way sync so bookings never clash with your own diary.", state: studio?.googleRefreshToken ? "on" : google ? "ready" : "needs-key", note: google ? "" : "Needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.", href: "/studio/calendar", action: "Calendar" },
        { name: "Zoom and Google Meet", what: "Paste your meeting link on a session type and it goes out in every confirmation and reminder.", state: "manual", href: "/studio/sessions", action: "Session types" },
        { name: "Calendar feed (Apple, Outlook)", what: "Subscribe to your bookings from any calendar app.", state: "ready", href: "/studio/calendar", action: "Calendar" },
      ],
    },
    {
      title: "Marketing and tracking",
      items: [
        { name: "Google Analytics", what: "Visitor numbers for your website and galleries. Loads only for visitors who allow analytics.", state: site?.gaId ? "on" : "ready", href: "/website/settings", action: "Website settings" },
        { name: "Meta Pixel", what: "Measure ads from Facebook and Instagram. Loads only for visitors who allow analytics.", state: site?.fbPixelId ? "on" : "ready", href: "/website/settings", action: "Website settings" },
        { name: "Instagram feed", what: "Show your latest posts on your website.", state: site?.instagramToken || process.env.INSTAGRAM_ACCESS_TOKEN ? "on" : "ready", href: "/website", action: "Website" },
      ],
    },
    {
      title: "Accounting and contacts",
      items: [
        { name: "QuickBooks Online", what: "Send invoices and customers across, or download import files.", state: quickbooksConnected() ? "on" : "ready", note: quickbooksConnected() ? "" : "Import files work now. Live sync needs QuickBooks keys.", href: "/reports", action: "Exports" },
        { name: "HubSpot", what: "Keep contacts in step, or download a contacts file.", state: hubspotConnected() ? "on" : "ready", note: hubspotConnected() ? "" : "Contact files work now. Live sync needs a HubSpot key.", href: "/reports", action: "Exports" },
        { name: "API and Zapier-style tools", what: "Your own API token for uploads and automation from Lightroom scripts or other tools.", state: "ready", href: "/settings/security", action: "Create a token" },
      ],
    },
    {
      title: "Sign-in, email and storage",
      items: [
        { name: "Sign in with Apple", what: "Sign in to Pixora with your Apple ID.", state: user.appleSub ? "on" : appleReady() ? "ready" : "needs-key", note: appleReady() ? "" : "Needs the four APPLE_ keys on the server.", href: "/settings/security", action: "Security" },
        { name: "Email delivery (Resend)", what: "Invites, receipts and campaigns sent from your own address.", state: resendConnected() ? "on" : "needs-key", note: resendConnected() ? "" : "Needs RESEND_API_KEY.", href: "/settings/emails", action: "Email settings" },
        { name: "One-click domains (Entri)", what: "Connect a domain you own without copying records, or buy a new one inside Pixora.", state: entriReady() ? "on" : "needs-key", note: entriReady() ? "" : "Needs ENTRI_APPLICATION_ID and ENTRI_SECRET. Until then the copy-and-paste steps below work.", href: "/website/settings", action: "Website domain" },
        { name: "Cloud storage (Backblaze B2)", what: "Where your photo and video files are kept.", state: b2Enabled() ? "on" : "needs-key", note: b2Enabled() ? "" : `Files are kept on the server disk until all four B2 settings are added. Missing on the server: ${b2Missing().join(", ")}.` },
      ],
    },
  ];
  return (
    <div className="space-y-6 max-w-3xl">
      <p className="text-sm text-neutral-600">
        Everything Pixora connects to. &quot;Not connected yet&quot; means the connection is built and waiting for a key on the server; nothing pretends to work until it does.
      </p>
      {groups.map((g) => (
        <section key={g.title} className="card p-5">
          <h2 className="font-medium">{g.title}</h2>
          <ul className="mt-2 divide-y divide-neutral-100">
            {g.items.map((it) => (
              <li key={it.name} className="py-3 flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-medium text-sm flex items-center gap-2 flex-wrap">
                    {it.name}
                    <span className={`text-[11px] rounded px-2 py-0.5 ${BADGE[it.state].cls}`}>{BADGE[it.state].text}</span>
                  </p>
                  <p className="text-sm text-neutral-600">{it.what}</p>
                  {it.note ? <p className="text-xs text-neutral-500 mt-0.5">{it.note}</p> : null}
                </div>
                {it.href ? (
                  <Link href={it.href} className="btn-secondary min-h-[44px] inline-flex items-center shrink-0">
                    {it.action}
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <DomainHelper />
    </div>
  );
}

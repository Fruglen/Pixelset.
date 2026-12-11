import type { Metadata } from "next";
import Link from "next/link";
import { CookieChoicesButton, CookieNotice } from "@/components/cookie-consent";

export const metadata: Metadata = {
  title: "Privacy and your data, Pixora",
  description: "What Pixora stores, who helps us store it, the cookies we use, and how to get or delete your data.",
};

// Plans build 2026-12-11 (P21): one plain page that says what happens to
// data in Pixora: for photographers, for their clients, and the data
// processing terms between a photographer and Pixora. The contact address
// comes from PRIVACY_CONTACT_EMAIL (falls back to MAIL_FROM).
const SERVICES: { name: string; what: string; when: string }[] = [
  { name: "Render", what: "Runs the Pixora servers and database.", when: "Always" },
  { name: "Backblaze B2", what: "Stores photo and video files.", when: "When cloud storage is switched on" },
  { name: "Stripe", what: "Takes card payments and plan subscriptions, and works out sales tax. Card numbers go straight to Stripe and never touch Pixora.", when: "When a payment is made" },
  { name: "PayPal", what: "Takes PayPal payments.", when: "When a client chooses PayPal" },
  { name: "Resend", what: "Delivers emails such as gallery invites and receipts.", when: "When an email is sent" },
  { name: "Print labs (WHCC, Prodigi)", what: "Print and ship store orders. They receive the photos in the order and the delivery address.", when: "When a lab order is placed" },
  { name: "Google", what: "Calendar sync, fonts, and Google Analytics if a photographer adds it.", when: "When connected or allowed" },
  { name: "Meta", what: "Meta Pixel, only if a photographer adds it and the visitor allows analytics.", when: "When allowed" },
  { name: "Apple", what: "Sign in with Apple, for photographers who choose it.", when: "When used to sign in" },
];

export default function PrivacyPage() {
  const contact = process.env.PRIVACY_CONTACT_EMAIL || (process.env.MAIL_FROM || "").replace(/^.*<|>.*$/g, "") || "";
  return (
    <main className="min-h-screen bg-white text-neutral-900">
      <div className="mx-auto max-w-3xl px-4 py-10 sm:py-14 text-[15px] leading-relaxed">
        <p className="text-sm">
          <Link href="/" className="underline">
            Pixora
          </Link>
        </p>
        <h1 className="font-display text-3xl sm:text-4xl mt-3">Privacy and your data</h1>
        <p className="mt-4 text-neutral-700">
          Pixora is a tool photographers use to share galleries, run a website and manage their studio. This page says, in plain words, what is stored, who
          helps us store it, which cookies are used, and how to get a copy of your data or have it deleted.
        </p>

        <nav aria-label="On this page" className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {[
            ["#photographers", "For photographers"],
            ["#clients", "For clients and visitors"],
            ["#cookies", "Cookies"],
            ["#rights", "Your rights"],
            ["#processing", "Data processing terms"],
            ["#services", "Services we use"],
          ].map(([href, label]) => (
            <a key={href} href={href} className="underline min-h-[44px] inline-flex items-center">
              {label}
            </a>
          ))}
        </nav>

        <section id="photographers" className="mt-8">
          <h2 className="font-display text-2xl">For photographers</h2>
          <p className="mt-3">
            We store what you put into your account: your name, email and business details, your photos and videos, your website, your clients and their
            bookings, contracts, invoices and orders. We use it to run your account and for nothing else. We do not sell it, and we do not use your photos to
            train anything.
          </p>
          <p className="mt-3">
            Your password is stored as a one-way hash, so nobody at Pixora can read it. You can add two-step sign-in in Settings, Security. You can download
            everything, or delete your account and everything in it, yourself, at any time in Settings, Privacy and data.
          </p>
        </section>

        <section id="clients" className="mt-8">
          <h2 className="font-display text-2xl">For clients and visitors</h2>
          <p className="mt-3">
            When you open a gallery, book a session or buy from a photographer&apos;s store, your photographer decides what is collected and why. Pixora stores it
            for them. That is usually your name and email, the photos you mark as favourites, your orders and delivery address, and messages you send. Your
            photographer is the one to ask for a copy, a correction or deletion. They have tools in Pixora to do each of those.
          </p>
          <p className="mt-3">Marketing emails from a photographer are only sent if you agreed, and every one has an unsubscribe link that works at once.</p>
        </section>

        <section id="cookies" className="mt-8">
          <h2 className="font-display text-2xl">Cookies</h2>
          <p className="mt-3">
            <strong>Needed cookies</strong> keep you signed in, remember that you entered a gallery password, and keep your shopping cart. The site cannot work
            without them, so they are always on. They are not used to follow you around.
          </p>
          <p className="mt-3">
            <strong>Analytics cookies</strong> are only used if a photographer has added Google Analytics or a Meta Pixel to their gallery or website, and only
            after you choose &quot;Allow analytics&quot;. If you choose &quot;Only what is needed&quot;, those scripts are never loaded. Your choice is remembered for six months.
          </p>
          <p className="mt-3">
            Change your mind at any time: <CookieChoicesButton className="underline font-medium min-h-[44px]" />
          </p>
        </section>

        <section id="rights" className="mt-8">
          <h2 className="font-display text-2xl">Your rights</h2>
          <ul className="mt-3 list-disc pl-5 space-y-2">
            <li>
              <strong>Get a copy.</strong> Photographers: Settings, Privacy and data, Download my data. It is a ZIP of everything in the account, in open formats.
            </li>
            <li>
              <strong>Delete.</strong> Photographers: Settings, Privacy and data, Delete my account. It removes the account, every gallery and every file straight
              away, and cancels the paid plan.
            </li>
            <li>
              <strong>Correct.</strong> Everything in an account can be edited by its owner.
            </li>
            <li>
              <strong>Object or complain.</strong> You can write to us, and you can complain to your local data protection authority.
            </li>
          </ul>
          {contact ? (
            <p className="mt-3">
              Privacy questions: <a className="underline" href={`mailto:${contact}`}>{contact}</a>
            </p>
          ) : null}
        </section>

        <section id="processing" className="mt-8">
          <h2 className="font-display text-2xl">Data processing terms</h2>
          <p className="mt-3">
            These terms apply between a photographer (the &quot;controller&quot;, who decides why client data is collected) and Pixora (the &quot;processor&quot;, who stores
            and handles it for them). They are part of using Pixora, so there is nothing to sign.
          </p>
          <ol className="mt-3 list-decimal pl-5 space-y-2">
            <li>Pixora handles client data only to provide the service to the photographer, and only on the photographer&apos;s instructions given through the product.</li>
            <li>People at Pixora who can reach client data are bound to keep it confidential.</li>
            <li>Pixora protects the data: encrypted connections, hashed passwords, encrypted secrets, signed sessions, access limited by account.</li>
            <li>Pixora uses the services listed below to run the product, tells photographers before adding a new one, and holds each to the same duties.</li>
            <li>Pixora helps the photographer answer requests from their clients, with export, edit and delete tools in the product.</li>
            <li>If client data is ever accessed by someone who should not have it, Pixora tells the affected photographers without delay.</li>
            <li>When an account is deleted, its data and files are deleted at once. Backups roll off within 30 days.</li>
            <li>Pixora gives photographers the information they need to show they meet their own duties.</li>
          </ol>
        </section>

        <section id="services" className="mt-8">
          <h2 className="font-display text-2xl">Services we use</h2>
          <ul className="mt-3 divide-y divide-neutral-200 border-y border-neutral-200">
            {SERVICES.map((s) => (
              <li key={s.name} className="py-3">
                <p className="font-medium">{s.name}</p>
                <p className="text-neutral-700">{s.what}</p>
                <p className="text-sm text-neutral-500">{s.when}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <CookieNotice />
    </main>
  );
}

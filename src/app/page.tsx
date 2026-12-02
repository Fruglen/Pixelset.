import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { PIXORA_WORDMARK } from "@/lib/brand-assets";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Pixora — Client Galleries, Websites & Studio Management for Photographers",
  description:
    "Deliver stunning client galleries, build your photography website, and manage your studio — all in one platform built for professional photographers.",
};

export default async function Home() {
  const user = await getCurrentUser();
  if (user) redirect("/dashboard");

  return (
    <div className="min-h-screen bg-white text-ink">
      <header className="border-b border-neutral-200">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link href="/" aria-label="Pixora home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={PIXORA_WORDMARK} alt="Pixora" className="h-8 w-auto" />
          </Link>
          <nav className="flex items-center gap-5 text-sm">
            <Link href="/pricing" className="text-neutral-500 hover:text-neutral-900">
              Pricing
            </Link>
            <Link href="/login" className="text-neutral-500 hover:text-neutral-900">
              Log in
            </Link>
            <Link href="/signup" className="btn-primary !py-1.5">
              Get started free
            </Link>
          </nav>
        </div>
      </header>

      <section className="max-w-6xl mx-auto px-6 py-20 text-center">
        <h1 className="font-display text-5xl md:text-6xl leading-tight mb-6">
          Everything photographers need
          <br />
          to run their business
        </h1>
        <p className="text-lg text-neutral-600 max-w-2xl mx-auto mb-8">
          Deliver stunning client galleries, build your photography website, and manage bookings, contracts &amp;
          invoices — all in one platform built for creative professionals.
        </p>
        <div className="flex justify-center gap-4">
          <Link href="/signup" className="btn-primary text-base px-6 py-2.5">
            Start free trial
          </Link>
          <Link href="/pricing" className="btn-secondary text-base px-6 py-2.5">
            See pricing
          </Link>
        </div>
      </section>

      <section className="bg-neutral-50 py-20">
        <div className="max-w-6xl mx-auto px-6">
          <h2 className="font-display text-3xl text-center mb-12">The complete photography platform</h2>
          <div className="grid md:grid-cols-3 gap-8">
            <div className="bg-white rounded-xl border border-neutral-200 p-6">
              <div className="w-12 h-12 rounded-lg bg-neutral-100 flex items-center justify-center mb-4 text-2xl">
                🖼
              </div>
              <h3 className="font-semibold text-lg mb-2">Client Gallery</h3>
              <p className="text-neutral-600 text-sm">
                Beautiful, mobile-first galleries your clients will love. Download protection, password gates,
                favorites, and seamless print ordering.
              </p>
            </div>
            <div className="bg-white rounded-xl border border-neutral-200 p-6">
              <div className="w-12 h-12 rounded-lg bg-neutral-100 flex items-center justify-center mb-4 text-2xl">
                🌐
              </div>
              <h3 className="font-semibold text-lg mb-2">Website Builder</h3>
              <p className="text-neutral-600 text-sm">
                Showcase your portfolio with a stunning website. Customizable themes, SEO ready, and seamlessly
                integrated with your galleries.
              </p>
            </div>
            <div className="bg-white rounded-xl border border-neutral-200 p-6">
              <div className="w-12 h-12 rounded-lg bg-neutral-100 flex items-center justify-center mb-4 text-2xl">
                📅
              </div>
              <h3 className="font-semibold text-lg mb-2">Studio Manager</h3>
              <p className="text-neutral-600 text-sm">
                Contracts, invoices, booking calendars, and questionnaires. Everything you need to run your studio
                professionally.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="py-20">
        <div className="max-w-6xl mx-auto px-6">
          <div className="grid md:grid-cols-2 gap-12 items-center">
            <div>
              <h2 className="font-display text-3xl mb-4">Built for photographers, by photographers</h2>
              <p className="text-neutral-600 mb-6">
                We understand the demands of running a photography business. Pixora combines everything you need into
                one seamless workflow — no more juggling multiple tools.
              </p>
              <ul className="space-y-3 text-sm">
                <li className="flex gap-2">
                  <span className="text-green-600">✓</span>
                  <span>Unlimited photo &amp; video storage</span>
                </li>
                <li className="flex gap-2">
                  <span className="text-green-600">✓</span>
                  <span>Custom domain support</span>
                </li>
                <li className="flex gap-2">
                  <span className="text-green-600">✓</span>
                  <span>Client-proof delivery with download tracking</span>
                </li>
                <li className="flex gap-2">
                  <span className="text-green-600">✓</span>
                  <span>E-signatures and contract management</span>
                </li>
                <li className="flex gap-2">
                  <span className="text-green-600">✓</span>
                  <span>Automated invoicing with payment reminders</span>
                </li>
              </ul>
            </div>
            <div className="bg-neutral-100 rounded-2xl aspect-video flex items-center justify-center">
              <span className="text-neutral-400 text-sm">Gallery preview placeholder</span>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-neutral-900 text-white py-20">
        <div className="max-w-3xl mx-auto px-6 text-center">
          <h2 className="font-display text-3xl mb-4">Ready to elevate your photography business?</h2>
          <p className="text-neutral-400 mb-8">
            Join thousands of photographers who trust Pixora to deliver their best work. Start your free trial
            today — no credit card required.
          </p>
          <Link href="/signup" className="inline-block bg-white text-neutral-900 font-medium px-6 py-3 rounded-md hover:bg-neutral-100">
            Get started free
          </Link>
        </div>
      </section>

      <footer className="border-t border-neutral-200 py-8">
        <div className="max-w-6xl mx-auto px-6 flex flex-col md:flex-row items-center justify-between gap-4 text-sm text-neutral-500">
          <p>© {new Date().getFullYear()} Pixora. All rights reserved.</p>
          <nav className="flex gap-6">
            <Link href="/pricing" className="hover:text-neutral-900">
              Pricing
            </Link>
            <Link href="/login" className="hover:text-neutral-900">
              Log in
            </Link>
            <Link href="/signup" className="hover:text-neutral-900">
              Sign up
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

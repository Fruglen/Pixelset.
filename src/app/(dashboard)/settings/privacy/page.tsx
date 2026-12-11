import Link from "next/link";
import { getCurrentSession, requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parsePlan } from "@/lib/plans";
import { DeleteAccountCard } from "./privacy-client";

export const dynamic = "force-dynamic";

// Plans build 2026-12-11 (P21): get a copy of everything, delete everything,
// and read how the data is handled, in one place.
export default async function PrivacySettingsPage() {
  const user = await requirePageUser();
  const session = await getCurrentSession();
  const login = session ? await db.user.findUnique({ where: { id: session.userId }, select: { email: true, teamOwnerId: true, totpEnabledAt: true } }) : null;
  const [galleries, photos, clients] = await Promise.all([
    db.collection.count({ where: { userId: user.id } }),
    db.photo.count({ where: { collection: { userId: user.id } } }),
    db.contact.count({ where: { userId: user.id } }).catch(() => 0),
  ]);
  const billing = parsePlan(user.plan).billing;
  const isOwner = !!login && !login.teamOwnerId && session?.role === "OWNER";
  return (
    <div className="space-y-6 max-w-2xl">
      <div className="card p-5">
        <h2 className="font-medium">Download my data</h2>
        <p className="text-sm text-neutral-600 mt-1">
          One ZIP file with everything in your account in open formats: galleries, clients, bookings, contracts, invoices, orders and settings. Add the original
          photo files if you want those too (that file can be very large).
        </p>
        <div className="flex gap-2 mt-3 flex-wrap">
          <a className="btn-primary min-h-[44px] inline-flex items-center" href="/api/export/account">
            Download my data
          </a>
          <a className="btn-secondary min-h-[44px] inline-flex items-center" href="/api/export/account?files=1">
            Download with photo files
          </a>
        </div>
      </div>

      <div className="card p-5">
        <h2 className="font-medium">How your data is handled</h2>
        <p className="text-sm text-neutral-600 mt-1">
          What Pixora stores, the services that help run it, the cookie choices your visitors get, and the data processing terms that apply between you and
          Pixora. Share the link with a client who asks.
        </p>
        <Link href="/legal/privacy" target="_blank" className="btn-secondary min-h-[44px] inline-flex items-center mt-3">
          Read privacy and data processing
        </Link>
      </div>

      <DeleteAccountCard
        isOwner={isOwner}
        email={login?.email ?? user.email}
        needsCode={!!login?.totpEnabledAt}
        counts={{ galleries, photos, clients }}
        paidPlan={billing.status === "ACTIVE" && billing.processor === "stripe"}
      />
    </div>
  );
}

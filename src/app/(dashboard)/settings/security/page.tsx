import { headers } from "next/headers";
import { getCurrentSession, requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { planFor } from "@/lib/plans";
import { planSwitchAllowed } from "@/lib/billing";
import { clientIp } from "@/lib/ip-guard";
import { VOLUME_TIERS } from "@/lib/pricing";
import { AppleCard, IpAllowlistCard, SessionsCard, TwoStepCard, VolumeCard } from "./security-client";
import { appleReady } from "@/lib/apple-auth";
import { recoveryCodesLeft } from "@/lib/totp";

export const dynamic = "force-dynamic";

// Night build (Pricing lane): account security settings. Home of the Studio
// Manager Volume plan features from the research: IP whitelisting (enforced
// at sign-in while a Volume plan is active), unlimited login sessions and
// no bandwidth restrictions (both already true for every account here).
export default async function SecuritySettingsPage({ searchParams }: { searchParams?: { apple?: string } }) {
  const user = (await requirePageUser());
  const plan = await planFor(user.id);
  const currentSession = await getCurrentSession();
  const sessions = await db.session.findMany({
    where: { userId: user.id, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
  });

  // Two-step sign-in and Apple belong to the login that is signed in (a team member has their own).
  const login = currentSession ? await db.user.findUnique({ where: { id: currentSession.userId }, select: { totpEnabledAt: true, totpRecovery: true, appleSub: true } }) : null;

  return (
    <div className="space-y-6">
      <TwoStepCard enabled={!!login?.totpEnabledAt} since={login?.totpEnabledAt?.toISOString() ?? null} recoveryLeft={login?.totpEnabledAt ? recoveryCodesLeft(login.totpRecovery) : 0} />
      <AppleCard ready={appleReady()} linked={!!login?.appleSub} notice={searchParams?.apple ?? ""} />
      {/* Launch (Dec 30): Volume plans cannot be bought on the live site, so
          the picker and the allowlist it unlocks only show on test servers or
          for an account that already has one. */}
      {(planSwitchAllowed() || !!plan.billing.volume) && (
        <>
          <VolumeCard initial={plan.billing.volume} options={VOLUME_TIERS} />
          <IpAllowlistCard
            initialEntries={plan.security.ipAllowlist}
            enforced={!!plan.billing.volume}
            currentIp={clientIp(headers())}
          />
        </>
      )}
      <SessionsCard
        sessions={sessions.map((s) => ({
          id: s.id,
          createdAt: s.createdAt.toISOString(),
          expiresAt: s.expiresAt.toISOString(),
          current: s.id === currentSession?.id,
          device: s.device,
          ip: s.ip,
        }))}
      />
    </div>
  );
}

import { headers } from "next/headers";
import { getCurrentSession, requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { planFor } from "@/lib/plans";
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
export default async function SecuritySettingsPage(props: { searchParams?: Promise<{ apple?: string }> }) {
  const searchParams = await props.searchParams;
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
      <VolumeCard initial={plan.billing.volume} options={VOLUME_TIERS} />
      <IpAllowlistCard
        initialEntries={plan.security.ipAllowlist}
        enforced={!!plan.billing.volume}
        currentIp={clientIp(await headers())}
      />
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

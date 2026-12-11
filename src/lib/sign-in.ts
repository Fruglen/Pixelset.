import { db } from "./db";
import { createSession } from "./auth";
import { clientIp, loginIpAllowed } from "./ip-guard";
import { setPendingSignIn } from "./totp";

// Plans build 2026-12-11 (P13, P15): the one path every way of signing in
// ends on (password, Apple), so the IP allow list and two-step sign-in can
// never be skipped by choosing a different door.

export const IP_BLOCKED = "This account only allows sign-in from approved IP addresses. Ask the account owner to add this address in Settings > Security.";

async function roleFor(user: { id: string; teamOwnerId: string | null }): Promise<string> {
  if (!user.teamOwnerId) return "OWNER";
  // Team member logins bind their TeamMember role to the session; the data
  // account stays the owner's (getCurrentUser resolves teamOwnerId).
  const member = await db.teamMember.findFirst({ where: { loginUserId: user.id } });
  return member?.role ?? "ASSISTANT";
}

/** The first step (password or Apple) is done. Either sign in, or ask for the code. */
export async function finishFirstStep(
  user: { id: string; teamOwnerId: string | null; totpEnabledAt: Date | null },
  headers: Headers
): Promise<{ ok: true } | { twoFactor: true } | { error: string; status: number }> {
  if (!(await loginIpAllowed(user.id, clientIp(headers)))) return { error: IP_BLOCKED, status: 403 };
  if (user.totpEnabledAt) {
    setPendingSignIn(user.id);
    return { twoFactor: true };
  }
  await createSession(user.id, await roleFor(user));
  return { ok: true };
}

/** The code was right: open the session. */
export async function finishSecondStep(userId: string): Promise<boolean> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, teamOwnerId: true } });
  if (!user) return false;
  await createSession(user.id, await roleFor(user));
  return true;
}

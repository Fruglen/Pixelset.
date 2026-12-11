import { db } from "./db";
import { createSession } from "./auth";
import { maybeAlertNewLogin } from "./login-alert";

// P13/P14 account build: the last part of every password sign-in, shared by
// the one-step login and the second step of two-step sign-in.
export async function finishLogin(user: { id: string; teamOwnerId: string | null }) {
  // Team member logins bind their TeamMember role to the session; the data
  // account stays the owner's (getCurrentUser resolves teamOwnerId).
  let role = "OWNER";
  if (user.teamOwnerId) {
    const member = await db.teamMember.findFirst({ where: { loginUserId: user.id } });
    role = member?.role ?? "ASSISTANT";
  }
  const session = await createSession(user.id, role);
  // Fire and forget: a slow mail service must not hold up the dashboard.
  void maybeAlertNewLogin(user.id, session.id, session.device, session.ip);
  return session;
}

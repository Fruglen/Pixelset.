import { db } from "./db";
import { getCurrentSession } from "./auth";

// P13/P21 account build: the login the current browser is signed in as. For
// the studio owner that is the account itself; for a team member it is their
// own login (getCurrentUser would return the owner's account instead).
export async function currentLogin() {
  const session = await getCurrentSession();
  if (!session) return null;
  const login = await db.user.findUnique({ where: { id: session.userId } });
  if (!login) return null;
  return { session, login, isOwner: !login.teamOwnerId };
}

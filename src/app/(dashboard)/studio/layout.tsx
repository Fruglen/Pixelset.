import { getCurrentUser } from "@/lib/auth";
import { runStudioReminders } from "@/lib/studio-flow";

export const dynamic = "force-dynamic";

// GLE-208: Studio Manager layout simplified.
// The shell now provides the sidebar navigation.
// This layout only handles background tasks.

export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) return <>{children}</>;

  // Phase 5B: time based sends (session reminders, invoice reminder schedules) run
  // lazily on every Studio page load, and from /api/cron/studio when a scheduler calls it.
  await runStudioReminders(user.id).catch(() => null);

  return <>{children}</>;
}

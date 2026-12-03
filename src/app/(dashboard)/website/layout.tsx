import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

// GLE-206: Website layout simplified.
// The shell now provides the builder chrome.

export default async function WebsiteLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) return <>{children}</>;

  return <>{children}</>;
}

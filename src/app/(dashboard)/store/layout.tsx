import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

// GLE-207: Store layout simplified.
// The shell now provides the tabs navigation.

export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) return <>{children}</>;

  return <>{children}</>;
}

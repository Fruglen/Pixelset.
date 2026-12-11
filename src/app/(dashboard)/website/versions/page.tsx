import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { listDrafts } from "@/lib/site-drafts";
import { draftStatus } from "@/lib/site-publish";
import { VersionsClient } from "./versions-client";

export const dynamic = "force-dynamic";

// Website batch 2 (W15): named draft versions.
export default async function VersionsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const website = await db.website.findUnique({ where: { userId: user.id } });
  if (!website) redirect("/website");
  const [{ drafts, activeId }, status] = await Promise.all([listDrafts(website.id), draftStatus(website.id)]);
  return (
    <div className="max-w-3xl">
      <h1 className="text-xl font-medium text-neutral-900">Draft versions</h1>
      <p className="text-sm text-neutral-500 mt-1 mb-6">
        Keep more than one version of your site in progress, for example a spring redesign next to small fixes. Switching
        saves your current work into the version you were on first. Visitors only see a version once you publish it.
      </p>
      <VersionsClient
        initial={drafts.map((d) => ({ ...d, createdAt: d.createdAt.toISOString(), updatedAt: d.updatedAt.toISOString() }))}
        activeId={activeId}
        unpublished={status.changes.length}
      />
    </div>
  );
}

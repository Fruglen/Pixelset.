import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { listTrash, TRASH_DAYS } from "@/lib/site-trash";
import { blockDef } from "@/lib/blocks";
import { TrashClient } from "./trash-client";

export const dynamic = "force-dynamic";

// Website batch 2 (W65): deleted pages and blocks wait here for 30 days.
export default async function TrashPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const website = await db.website.findUnique({ where: { userId: user.id } });
  if (!website) redirect("/website");
  const trash = await listTrash(website.id);
  return (
    <div className="max-w-3xl">
      <h1 className="text-xl font-medium text-neutral-900">Trash</h1>
      <p className="text-sm text-neutral-500 mt-1 mb-6">
        Pages and blocks you delete stay here for {TRASH_DAYS} days, then they are removed for good. Restoring puts them back in
        your draft; publish to put them live again.
      </p>
      <TrashClient
        pages={trash.pages}
        blocks={trash.blocks.map((b) => ({ ...b, name: blockDef(b.type)?.name ?? b.type }))}
      />
    </div>
  );
}

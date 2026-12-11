import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/auth";
import PresetsClient from "./presets-client";
import { GallerySubnav } from "../subnav";

export const dynamic = "force-dynamic";

export default async function PresetsPage() {
  const user = (await requirePageUser());
  const presets = await db.preset.findMany({
    where: { userId: user.id },
    orderBy: { name: "asc" },
  });
  return (
    <>
      <GallerySubnav />
      <PresetsClient presets={presets.map((p) => ({ id: p.id, name: p.name, settings: p.settings }))} />
    </>
  );
}

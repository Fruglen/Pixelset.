import { requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { PAID_TIERS, planFor, tierLabel } from "@/lib/plans";
import { PLAN_PRICE_CENTS } from "@/lib/pricing";
import { geminiConfigured } from "@/lib/gemini";
import { aiToolsConfigured } from "@/lib/ai-tools";
import { ownerThumb } from "@/lib/utils";
import EditorClient from "./editor-client";
import EditorAddonWall from "./editor-addon";
import Workspace from "./workspace";
import type { EditorPhotoInfo, Project } from "./editor-store";

export const dynamic = "force-dynamic";

// Photos the editor can work on: images, and RAW originals through their
// generated JPEG preview (edits save as JPEG copies, the RAW file is never
// touched). RAW files without a preview and videos stay out.
const EDITABLE = { deletedAt: null, OR: [{ mediaType: "IMAGE" }, { mediaType: "RAW", posterUrl: { not: "" } }] };

export default async function EditorPage(props: { searchParams?: Promise<{ project?: string; pro?: string }> }) {
  const searchParams = await props.searchParams;
  const user = (await requirePageUser());
  const plan = await planFor(user.id);

  // Night build (Photo Editor): the editor is the paid add on from the
  // research (about $12 a month stand alone). On the Free gallery plan it
  // sits behind the add on wall; every paid gallery plan includes it.
  // Night build (Pricing lane): the wall now activates the real add-on
  // state in the billing system (simulated while billing is parked), and
  // an account with the add-on active skips the wall.
  if (plan.gallery === "free" && !plan.billing.addOns.editor) {
    return <EditorAddonWall planLabel={tierLabel("gallery", plan.gallery)} paidTiers={PAID_TIERS} priceLabel={`$${(PLAN_PRICE_CENTS / 100).toFixed(PLAN_PRICE_CENTS % 100 ? 2 : 0)}`} />;
  }

  // Pro mode: the older canvas editor with Photopea layers, kept as it was.
  if (searchParams?.pro === "1") {
    const collections = await db.collection.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      include: {
        photos: {
          where: EDITABLE,
          orderBy: { order: "asc" },
          select: { id: true, url: true, filename: true, setId: true, mediaType: true, posterUrl: true },
        },
        // Phase 5B: every collection and set is a possible export destination
        sets: { orderBy: { order: "asc" }, select: { id: true, name: true } },
      },
    });
    return (
      <EditorClient
        aiConnected={geminiConfigured()}
        aiToolsConnected={aiToolsConfigured()}
        collections={collections
          .filter((c) => c.photos.length > 0)
          .map((c) => ({
            id: c.id,
            name: c.name,
            photos: c.photos.map((p) => ({
              id: p.id,
              url: p.mediaType === "RAW" ? p.posterUrl : p.url,
              filename: p.filename,
              setId: p.setId,
              raw: p.mediaType === "RAW",
            })),
          }))}
        destinations={collections.map((c) => ({ id: c.id, name: c.name, sets: c.sets }))}
      />
    );
  }

  // Workspace: every gallery is a possible destination; galleries with
  // editable photos are projects.
  const collections = await db.collection.findMany({
    where: { userId: user.id, deletedAt: null },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      sets: { orderBy: { order: "asc" }, select: { id: true, name: true } },
      _count: { select: { photos: { where: EDITABLE } } },
    },
  });
  const destinations: Project[] = collections.map((c) => ({ id: c.id, name: c.name, photoCount: c._count.photos, sets: c.sets }));
  const projects = destinations.filter((p) => p.photoCount > 0);
  const wanted = searchParams?.project ?? "";
  const project = projects.find((p) => p.id === wanted) ?? projects[0] ?? null;

  let photos: EditorPhotoInfo[] = [];
  if (project) {
    const rows = await db.photo.findMany({
      where: { collectionId: project.id, ...EDITABLE },
      orderBy: [{ set: { order: "asc" } }, { order: "asc" }],
      select: { id: true, url: true, filename: true, setId: true, mediaType: true, posterUrl: true, width: true, height: true, capturedAt: true },
    });
    photos = rows.map((p) => {
      const url = p.mediaType === "RAW" ? p.posterUrl : p.url;
      return {
        id: p.id,
        filename: p.filename,
        src: `/api/editor/photo/${p.id}`,
        thumb: ownerThumb({ id: p.id, url }),
        width: p.width,
        height: p.height,
        capturedAt: p.capturedAt ? p.capturedAt.toISOString() : null,
        setId: p.setId,
      };
    });
  }

  return (
    <Workspace
      key={project?.id ?? "none"}
      projects={projects}
      destinations={destinations}
      projectId={project?.id ?? null}
      photos={photos}
      aiConnected={geminiConfigured()}
    />
  );
}

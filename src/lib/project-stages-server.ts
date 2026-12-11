// M75: database side of project stages and types.
import { db } from "./db";
import { DEFAULT_STAGES, resolveStages, type ProjectTypeDef, type StageDef } from "./project-stages";

/** The photographer's stages (built-in ones until they customise). */
export async function getStages(userId: string): Promise<StageDef[]> {
  const rows = await db.projectStage.findMany({ where: { userId }, orderBy: { order: "asc" } });
  return resolveStages(rows);
}

/** First edit: copy the built-in stages into rows the photographer can change. */
export async function ensureCustomStages(userId: string): Promise<void> {
  const count = await db.projectStage.count({ where: { userId } });
  if (count > 0) return;
  await db.projectStage.createMany({
    data: DEFAULT_STAGES.map((s) => ({ userId, key: s.key, label: s.label, color: s.color, order: s.order })),
    skipDuplicates: true,
  });
}

/** Replace the stage rows with this list (keys, labels, colours, order). */
export async function saveStages(userId: string, stages: StageDef[]): Promise<void> {
  await ensureCustomStages(userId);
  await db.$transaction(
    stages.map((s) =>
      db.projectStage.upsert({
        where: { userId_key: { userId, key: s.key } },
        create: { userId, key: s.key, label: s.label, color: s.color, order: s.order },
        update: { label: s.label, color: s.color, order: s.order },
      })
    )
  );
}

export async function getProjectTypes(userId: string): Promise<ProjectTypeDef[]> {
  const rows = await db.projectType.findMany({ where: { userId }, orderBy: [{ order: "asc" }, { createdAt: "asc" }] });
  return rows.map((t) => ({ id: t.id, name: t.name, color: t.color, order: t.order }));
}

/** The type id if it belongs to this photographer, null to clear, undefined if invalid. */
export async function ownedTypeId(userId: string, raw: unknown): Promise<string | null | undefined> {
  if (raw === null || raw === "") return null;
  if (typeof raw !== "string") return undefined;
  const t = await db.projectType.findFirst({ where: { id: raw, userId }, select: { id: true } });
  return t ? t.id : undefined;
}

import { PrismaClient } from "@prisma/client";

const url = process.env.NEON_DATABASE_URL || process.env.DATABASE_URL;

// GLE-213: photos are soft-deleted (Photo.deletedAt) into Trash > Photos.
// Every top-level photo read hides trashed photos unless the query names
// deletedAt itself (Trash lists `deletedAt: { not: null }`; a query that
// must see both passes `deletedAt: undefined`). Nested `photos` relation
// reads filter explicitly where they matter.
const PHOTO_READS = new Set(["findMany", "findFirst", "findFirstOrThrow", "findUnique", "findUniqueOrThrow", "count", "aggregate", "groupBy", "updateMany"]);

function makeClient() {
  const base = url ? new PrismaClient({ datasources: { db: { url } } }) : new PrismaClient();
  return base.$extends({
    query: {
      photo: {
        async $allOperations({ operation, args, query }) {
          if (PHOTO_READS.has(operation)) {
            const a = (args ?? {}) as { where?: Record<string, unknown> };
            if (!a.where || !("deletedAt" in a.where)) {
              a.where = { ...(a.where ?? {}), deletedAt: null };
            }
            return query(a as typeof args);
          }
          return query(args);
        },
      },
    },
  });
}

type DB = ReturnType<typeof makeClient>;
const globalForPrisma = globalThis as unknown as { prismaX?: DB };

export const db: DB = globalForPrisma.prismaX ?? makeClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prismaX = db;

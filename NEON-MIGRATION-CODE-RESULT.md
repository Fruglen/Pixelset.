# Pixora — Neon/Postgres Migration, CODE PHASE result

Run: Sun Nov 22, 2026 (~11:30–12:05 CT), per Glen's order "Start working on all of this now."
Scope was the code switch only. No Render env vars were touched by this run.

## Files changed (3, pushed)

1. **prisma/schema.prisma** — datasource provider `sqlite` → `postgresql`. The `url = env("DATABASE_URL")` line is unchanged; nothing else in the 1,620-line schema was touched.
2. **src/lib/db.ts** — the PrismaClient now prefers `NEON_DATABASE_URL`, falling back to `DATABASE_URL`: it reads `process.env.NEON_DATABASE_URL || process.env.DATABASE_URL` and passes `{ datasources: { db: { url } } }` only when a URL is set (no options object otherwise, so default behavior is untouched). The global singleton pattern is unchanged.
3. **package.json** — the `start` script now begins with `export DATABASE_URL=${NEON_DATABASE_URL:-$DATABASE_URL};` so the whole start chain (`prisma db push` → `prisma db seed` → `next start`) targets Neon whenever `NEON_DATABASE_URL` is present, and behaves exactly as before when it is absent. Rest of the script byte-identical; package.json re-validated as JSON.

Edits were made with Claude Code (opus) under the karpathy/ponytail rules and verified by hand afterward (including a byte-length check on the start script, whose `${...}` text the tooling redacts in display).

## Build result

- `npx prisma validate` — schema valid under the postgresql provider.
- `npx prisma generate` — Prisma Client v5.22.0 generated cleanly (engines already present locally; no downloads needed).
- `npx next build` (serialized under flock /tmp/pixelset-build.lock) — **exit 0**, full route table compiled, no type errors.

## Local Postgres smoke (scratch DB `pixora_migration_test`, local PostgreSQL 16)

- `npx prisma db push` — **clean sync, all 76 model tables created** in Postgres. Zero schema incompatibilities surfaced (no SQLite-specific types, no native `@db.` types, no raw SQL anywhere in the app — the wholesale-rewrite stop condition never came close).
- `npx prisma db seed` — completed (exit 0); demo user `demo@pixelset.app` present in the Postgres DB.
- **NEON-preference proof:** app booted with `DATABASE_URL` set to the OLD SQLite file value and `NEON_DATABASE_URL` set to the scratch Postgres. `GET /login` → 200; `POST /api/auth/login` with demo@pixelset.app / demo1234 → HTTP 200 `{"ok":true}` + session cookie. Any query against the SQLite value would have thrown under the Postgres provider, so this proves the runtime reads NEON first. No DB errors in the server log.
- **Fallback proof:** app booted with only `DATABASE_URL` (Postgres) and no NEON var: `/login` 200, demo login `{"ok":true}`.
- Both test servers were stopped afterward. The scratch DB/role (`pixora_migration_test` / `pixora_test`) were left in place locally for re-tests; the openreply database was not touched.

## Push confirmation

- Route: `/opt/hatch/bin/github push-files` → Fruglen / "Pixelset." / main.
- Message: `Pixora: switch Prisma datasource to Postgres (Neon), env-wired`
- Paths (exactly 3): `prisma/schema.prisma`, `src/lib/db.ts`, `package.json`
- Result: ok — new main head **ae9a05bdb86c6227def3fc6acb441890ae8244b6**.

## What this means for the Render DATABASE_URL flip (read before flipping)

- **The flip is now safe and effectively a cleanup.** Because `NEON_DATABASE_URL` is already set on the "Pixelset." service and Auto-Deploy is on, the deploy triggered by this push boots with the new start script, which exports `DATABASE_URL` from `NEON_DATABASE_URL` before `prisma db push` — so the pushed code goes live on Neon at that deploy, with tables created and seed run against Neon. Flipping `DATABASE_URL` to the same Neon string afterward changes nothing functionally; do it for tidiness whenever convenient. No second code push is needed either way.
- **No data migrates.** The old SQLite file's contents are NOT carried over; Neon starts from `prisma db push` + seed (demo data). That matches reality: the free-tier SQLite DB reset on every redeploy anyway, so there is no durable production data to lose. Flagging it plainly in case anything in the current live DB is wanted — if so, say the word BEFORE the pushed deploy is verified live and it can be exported from the running service first.
- **One manual-ops caveat:** outside `npm start`, direct Prisma CLI calls (`npx prisma db push`, `npm run db:push`, `npm run seed`) still read only `DATABASE_URL`. Until the flip, running those by hand against the service env would point the Postgres client at the SQLite file value and fail. The start chain is unaffected. The flip removes this caveat.
- **Post-flip verification still owed (next step, not done here):** after the pushed deploy lands, smoke the live service (login page 200, demo login), then confirm data persists across a second redeploy — that is the proof the Neon move is complete.
- Seed-on-every-start is pre-existing behavior (the old start script did the same against SQLite) and was left unchanged.

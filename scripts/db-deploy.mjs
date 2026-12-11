#!/usr/bin/env node
// Safe database deploy, run before the server starts.
//
// Before Dec 2026 the server ran `prisma db push` on every boot, which changes
// the live database to whatever the schema file says with no history and no
// review. This replaces it with versioned migrations in prisma/migrations.
//
// First run against a database that was built by `db push` (it has tables but
// no _prisma_migrations history): if the database already matches the 0_init
// migration exactly, mark 0_init as applied without running it. If it does not
// match, stop and print the difference instead of guessing, so nothing is
// dropped or rewritten by accident.
//
// Every later run: `prisma migrate deploy`, which only applies new, reviewed
// migration files and never resets data.

import { execFileSync, spawnSync } from "node:child_process";

const prisma = ["prisma"];
const env = { ...process.env, DATABASE_URL: process.env.NEON_DATABASE_URL || process.env.DATABASE_URL };
if (!env.DATABASE_URL) {
  console.error("db-deploy: DATABASE_URL is not set.");
  process.exit(1);
}

function run(args, opts = {}) {
  return spawnSync("npx", [...prisma, ...args], { env, encoding: "utf8", ...opts });
}

function sql(query) {
  const res = run(["db", "execute", "--stdin", "--url", env.DATABASE_URL], { input: query });
  return res.status === 0;
}

// Does the database have app tables, and does it have migration history?
// `prisma db execute` gives no rows back, so ask through a failing cast instead:
// each check raises an error only when the condition is false.
const hasHistory = sql(
  `DO $$ BEGIN IF to_regclass('public."_prisma_migrations"') IS NULL THEN RAISE EXCEPTION 'none'; END IF; END $$;`
);
const hasTables = sql(
  `DO $$ BEGIN IF to_regclass('public."User"') IS NULL THEN RAISE EXCEPTION 'none'; END IF; END $$;`
);

if (hasTables && !hasHistory) {
  console.log("db-deploy: existing database with no migration history. Checking it matches the schema...");
  const check = run(["migrate", "diff", "--from-url", env.DATABASE_URL, "--to-schema-datamodel", "prisma/schema.prisma", "--exit-code"]);
  if (check.status === 0) {
    console.log("db-deploy: database matches. Marking 0_init as already applied (no data is changed).");
    execFileSync("npx", [...prisma, "migrate", "resolve", "--applied", "0_init"], { env, stdio: "inherit" });
  } else {
    console.error("db-deploy: the live database differs from prisma/schema.prisma. Refusing to change it automatically.");
    console.error(check.stdout || "");
    console.error(check.stderr || "");
    process.exit(1);
  }
}

execFileSync("npx", [...prisma, "migrate", "deploy"], { env, stdio: "inherit" });
console.log("db-deploy: done.");

# Pixora

Pixora is an all-in-one studio for photographers: client galleries with a
print and download store, a website builder, studio management (contacts,
bookings, invoices, contracts, questionnaires), mobile gallery apps and
email campaigns, under one account.

## Stack

- Next.js 14 (App Router), TypeScript, Tailwind
- Prisma on Postgres (Neon in production)
- Backblaze B2 for photo storage (S3 API, served through presigned links)
- Resend for email; Stripe and PayPal turn on when their keys are set

## Run it locally

```bash
npm ci
export DATABASE_URL=postgresql://USER@127.0.0.1:5432/pixora
export SESSION_SECRET=any-long-random-string
npm run db:deploy        # applies prisma/migrations
npx prisma db seed       # optional sample studio
npm run build
COOKIE_INSECURE=1 npx next start   # COOKIE_INSECURE only for plain http on your own machine
```

## Database changes

Schema changes ship as versioned migrations in `prisma/migrations`.
Make a change in `prisma/schema.prisma`, then run `npm run db:migrate -- --name what-changed`
against a development database and commit the new folder. On start,
`scripts/db-deploy.mjs` applies pending migrations and refuses to touch a
database whose tables don't match, so it never drops data on its own.
A database that was built before migrations existed is adopted only when it
matches one of the snapshots in `prisma/baselines` exactly.

## Checks

```bash
npm run typecheck
npm test                                   # unit tests
BASE=http://127.0.0.1:3000 npm run test:e2e   # against a running, seeded app
```

GitHub runs all of these on every push (`.github/workflows/checks.yml`).

## Docs

- `docs/security/`: the November 2026 security audit and its fixes
- `docs/history/`: build notes and earlier work logs

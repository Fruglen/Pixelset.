-- Owner-readable (encrypted) copies of the gallery password and download PIN
ALTER TABLE "Collection" ADD COLUMN IF NOT EXISTS "passwordEnc" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS "downloadPinEnc" TEXT NOT NULL DEFAULT '';

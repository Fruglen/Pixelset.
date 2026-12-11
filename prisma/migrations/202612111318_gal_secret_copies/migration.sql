-- Owner-readable (encrypted) copies of the gallery password and download PIN
ALTER TABLE "Collection" ADD COLUMN "passwordEnc" TEXT NOT NULL DEFAULT '',
ADD COLUMN "downloadPinEnc" TEXT NOT NULL DEFAULT '';

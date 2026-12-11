-- AlterTable
ALTER TABLE "Coupon" ADD COLUMN IF NOT EXISTS     "buyProductId" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "buyQty" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN IF NOT EXISTS     "categories" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "getProductId" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "perCollectionLimit" INTEGER,
ADD COLUMN IF NOT EXISTS     "priceSheetIds" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "productIds" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "scope" TEXT NOT NULL DEFAULT 'ORDER',
ADD COLUMN IF NOT EXISTS     "startsAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "LabOrder" ADD COLUMN IF NOT EXISTS     "checkedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS     "costCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS     "provider" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "trackingUrl" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS     "atCost" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS     "labColorCorrection" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "labHoldUntil" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS     "labPackaging" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "pickup" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS     "pickupReadyAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS     "platformFeeCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS     "shipTo" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "taxCalcId" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "taxSource" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "taxTxnId" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS     "designId" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "photoIds" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "printFileUrl" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS     "labSku" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "layoutIds" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "mockupScene" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "photoSlots" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "ProductVariant" ADD COLUMN IF NOT EXISTS     "labOptions" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "labSku" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "ShippingMethod" ADD COLUMN IF NOT EXISTS     "countries" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "kind" TEXT NOT NULL DEFAULT 'SHIP',
ADD COLUMN IF NOT EXISTS     "pickupAddress" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "pickupNote" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "StoreProfile" ADD COLUMN IF NOT EXISTS     "labColorCorrection" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS     "labPackaging" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "labProvider" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "labShipSpeed" TEXT NOT NULL DEFAULT 'economy',
ADD COLUMN IF NOT EXISTS     "shipCountries" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "studioAddress" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS     "appleSub" TEXT,
ADD COLUMN IF NOT EXISTS     "galleryPolicies" JSONB,
ADD COLUMN IF NOT EXISTS     "referralCode" TEXT,
ADD COLUMN IF NOT EXISTS     "referredById" TEXT,
ADD COLUMN IF NOT EXISTS     "totpEnabledAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS     "totpRecovery" TEXT NOT NULL DEFAULT '[]',
ADD COLUMN IF NOT EXISTS     "totpSecret" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE IF NOT EXISTS "StoreDesign" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL DEFAULT 'COLLAGE',
    "layoutId" TEXT NOT NULL,
    "dataJson" TEXT NOT NULL DEFAULT '{}',
    "printFileUrl" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreDesign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "StoreShowcase" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,
    "photoIds" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreShowcase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Referral" (
    "id" TEXT NOT NULL,
    "referrerId" TEXT NOT NULL,
    "referredUserId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SIGNED_UP',
    "creditCents" INTEGER NOT NULL DEFAULT 0,
    "creditedAt" TIMESTAMP(3),
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Referral_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "DomainOrder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'CONNECT',
    "target" TEXT NOT NULL DEFAULT 'SITE',
    "status" TEXT NOT NULL DEFAULT 'STARTED',
    "provider" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DomainOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "StoreDesign_userId_idx" ON "StoreDesign"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "StoreDesign_collectionId_idx" ON "StoreDesign"("collectionId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "StoreShowcase_collectionId_key" ON "StoreShowcase"("collectionId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "StoreShowcase_userId_idx" ON "StoreShowcase"("userId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Referral_referredUserId_key" ON "Referral"("referredUserId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Referral_referrerId_idx" ON "Referral"("referrerId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DomainOrder_userId_idx" ON "DomainOrder"("userId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "User_appleSub_key" ON "User"("appleSub");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "User_referralCode_key" ON "User"("referralCode");

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StoreDesign_userId_fkey') THEN
    ALTER TABLE "StoreDesign" ADD CONSTRAINT "StoreDesign_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;


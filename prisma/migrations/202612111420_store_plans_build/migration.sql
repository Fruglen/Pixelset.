-- AlterTable
ALTER TABLE "Coupon" ADD COLUMN     "buyProductId" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "buyQty" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "categories" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "getProductId" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "perCollectionLimit" INTEGER,
ADD COLUMN     "priceSheetIds" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "productIds" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "scope" TEXT NOT NULL DEFAULT 'ORDER',
ADD COLUMN     "startsAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "LabOrder" ADD COLUMN     "checkedAt" TIMESTAMP(3),
ADD COLUMN     "costCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "provider" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "trackingUrl" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "atCost" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "labColorCorrection" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "labHoldUntil" TIMESTAMP(3),
ADD COLUMN     "labPackaging" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "pickup" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pickupReadyAt" TIMESTAMP(3),
ADD COLUMN     "platformFeeCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "shipTo" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "taxCalcId" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "taxSource" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "taxTxnId" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "designId" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "photoIds" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "printFileUrl" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "labSku" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "layoutIds" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "mockupScene" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "photoSlots" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "ProductVariant" ADD COLUMN     "labOptions" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "labSku" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "ShippingMethod" ADD COLUMN     "countries" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'SHIP',
ADD COLUMN     "pickupAddress" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "pickupNote" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "StoreProfile" ADD COLUMN     "labColorCorrection" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "labPackaging" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "labProvider" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "labShipSpeed" TEXT NOT NULL DEFAULT 'economy',
ADD COLUMN     "shipCountries" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "studioAddress" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "appleSub" TEXT,
ADD COLUMN     "galleryPolicies" JSONB,
ADD COLUMN     "referralCode" TEXT,
ADD COLUMN     "referredById" TEXT,
ADD COLUMN     "totpEnabledAt" TIMESTAMP(3),
ADD COLUMN     "totpRecovery" TEXT NOT NULL DEFAULT '[]',
ADD COLUMN     "totpSecret" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "StoreDesign" (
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
CREATE TABLE "StoreShowcase" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,
    "photoIds" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreShowcase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Referral" (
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
CREATE TABLE "DomainOrder" (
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
CREATE INDEX "StoreDesign_userId_idx" ON "StoreDesign"("userId");

-- CreateIndex
CREATE INDEX "StoreDesign_collectionId_idx" ON "StoreDesign"("collectionId");

-- CreateIndex
CREATE UNIQUE INDEX "StoreShowcase_collectionId_key" ON "StoreShowcase"("collectionId");

-- CreateIndex
CREATE INDEX "StoreShowcase_userId_idx" ON "StoreShowcase"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Referral_referredUserId_key" ON "Referral"("referredUserId");

-- CreateIndex
CREATE INDEX "Referral_referrerId_idx" ON "Referral"("referrerId");

-- CreateIndex
CREATE INDEX "DomainOrder_userId_idx" ON "DomainOrder"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "User_appleSub_key" ON "User"("appleSub");

-- CreateIndex
CREATE UNIQUE INDEX "User_referralCode_key" ON "User"("referralCode");

-- AddForeignKey
ALTER TABLE "StoreDesign" ADD CONSTRAINT "StoreDesign_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- AlterTable
ALTER TABLE "AlbumDesign" ADD COLUMN     "optionsJson" TEXT NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "Coupon" ADD COLUMN     "appliesTo" TEXT NOT NULL DEFAULT 'ORDER',
ADD COLUMN     "buyQty" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "categories" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "collectionIds" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "getPercent" INTEGER NOT NULL DEFAULT 100,
ADD COLUMN     "getQty" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "perClientLimit" INTEGER,
ADD COLUMN     "priceSheetIds" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "productIds" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "startsAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "LabOrder" ADD COLUMN     "holdUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "atCost" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "delivery" TEXT NOT NULL DEFAULT 'SHIP';

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "colorCorrect" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "design" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "photoIds" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "renderUrl" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "PriceSheet" ADD COLUMN     "colorCorrection" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "designOptions" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "labSku" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "photoCount" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "ShippingMethod" ADD COLUMN     "countries" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'SHIP',
ADD COLUMN     "pickupDetails" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "StoreProfile" ADD COLUMN     "labAccounts" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "shipFrom" TEXT NOT NULL DEFAULT '';


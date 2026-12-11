-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "giftCardCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "paidCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "processorRef" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "tipCents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "GiftCard" ADD COLUMN     "expiresAt" TIMESTAMP(3),
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'GIFT';

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "creditCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "paymentMethods" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "processorRef" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "refundedCents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "InvoiceInstallment" ADD COLUMN     "processorRef" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "refundedCents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "paidAt" TIMESTAMP(3),
ADD COLUMN     "paymentRef" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "processor" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "refundedCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "stripeSessionId" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "PaymentLink" ADD COLUMN     "allowTips" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "allPhotos" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pickCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "StoreProfile" ADD COLUMN     "minOrderCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "paypalPayments" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "StudioProfile" ADD COLUMN     "terminalLocationId" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "tipsEnabled" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "StripeEvent" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DONE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StripeEvent_pkey" PRIMARY KEY ("id")
);


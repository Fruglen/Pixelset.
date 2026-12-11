-- Invoices: currency, named tax rates, payment terms, scheduled send, header fields.
-- Additive only and safe to run twice.
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "currency" TEXT NOT NULL DEFAULT 'USD';
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "taxLines" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "paymentTerms" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "scheduledSendAt" TIMESTAMP(3);
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "headerFields" TEXT NOT NULL DEFAULT '{}';

ALTER TABLE "InvoiceInstallment" ADD COLUMN IF NOT EXISTS "remindersSent" TEXT NOT NULL DEFAULT '[]';

ALTER TABLE "StudioPayment" ADD COLUMN IF NOT EXISTS "currency" TEXT NOT NULL DEFAULT 'USD';

ALTER TABLE "StudioProfile" ADD COLUMN IF NOT EXISTS "invoiceCurrency" TEXT NOT NULL DEFAULT 'USD';
ALTER TABLE "StudioProfile" ADD COLUMN IF NOT EXISTS "invoiceTerms" TEXT NOT NULL DEFAULT '';
ALTER TABLE "StudioProfile" ADD COLUMN IF NOT EXISTS "invoiceFieldsJson" TEXT NOT NULL DEFAULT '[]';

CREATE TABLE IF NOT EXISTS "StudioTaxRate" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "ratePct" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudioTaxRate_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "StudioTaxRate_userId_idx" ON "StudioTaxRate"("userId");

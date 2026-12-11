-- M83: studio can switch off pay-later, bank debit, Link and other Stripe methods
ALTER TABLE "StudioProfile" ADD COLUMN IF NOT EXISTS "payMethodsOff" TEXT NOT NULL DEFAULT '';

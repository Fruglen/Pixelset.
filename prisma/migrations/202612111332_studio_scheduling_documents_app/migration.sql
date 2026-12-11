-- AlterTable
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS     "offerExpiresAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS     "offeredAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS     "zoomMeetingId" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS     "marketingOptIn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS     "marketingOptInAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS     "businessSignatureImage" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "businessSignedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS     "businessSignerName" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "fieldValues" TEXT NOT NULL DEFAULT '{}',
ADD COLUMN IF NOT EXISTS     "fieldsJson" TEXT NOT NULL DEFAULT '[]',
ADD COLUMN IF NOT EXISTS     "requireBusinessSignature" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ContractTemplate" ADD COLUMN IF NOT EXISTS     "fieldsJson" TEXT NOT NULL DEFAULT '[]',
ADD COLUMN IF NOT EXISTS     "requireBusinessSignature" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "MobileApp" ADD COLUMN IF NOT EXISTS     "customDomain" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "fontStyle" TEXT NOT NULL DEFAULT 'CLASSIC',
ADD COLUMN IF NOT EXISTS     "layout" TEXT NOT NULL DEFAULT 'GRID',
ADD COLUMN IF NOT EXISTS     "photoIdsJson" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "showBranding" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS     "socialJson" TEXT NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS     "archivedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS     "typeId" TEXT;

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN IF NOT EXISTS     "cancelReason" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "cancelledAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS     "quantities" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "SessionType" ADD COLUMN IF NOT EXISTS     "scheduleId" TEXT,
ADD COLUMN IF NOT EXISTS     "waitlistAutoOffer" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS     "waitlistCap" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS     "waitlistHoldHours" INTEGER NOT NULL DEFAULT 24;

-- AlterTable
ALTER TABLE "StudioProfile" ADD COLUMN IF NOT EXISTS     "acceptAvailabilityRequests" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS     "calendarFeedToken" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "customVariablesJson" TEXT NOT NULL DEFAULT '[]',
ADD COLUMN IF NOT EXISTS     "googleMeetLinks" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS     "marketingOptInText" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "zoomEmail" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "zoomRefreshToken" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE IF NOT EXISTS "AvailabilitySchedule" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "availability" TEXT NOT NULL DEFAULT '',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AvailabilitySchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "StudioBlockOff" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudioBlockOff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AvailabilityRequest" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionTypeId" TEXT,
    "contactId" TEXT,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "preferredJson" TEXT NOT NULL DEFAULT '[]',
    "message" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "bookingId" TEXT NOT NULL DEFAULT '',
    "respondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AvailabilityRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "StudioEmailTemplate" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "subject" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL DEFAULT '',
    "category" TEXT NOT NULL DEFAULT 'GENERAL',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudioEmailTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProjectStage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '',
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectStage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProjectType" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '',
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "QuestionnaireLink" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "questionnaireId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "submissions" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuestionnaireLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AvailabilitySchedule_userId_idx" ON "AvailabilitySchedule"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "StudioBlockOff_userId_idx" ON "StudioBlockOff"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AvailabilityRequest_userId_idx" ON "AvailabilityRequest"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "StudioEmailTemplate_userId_idx" ON "StudioEmailTemplate"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectStage_userId_idx" ON "ProjectStage"("userId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ProjectStage_userId_key_key" ON "ProjectStage"("userId", "key");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectType_userId_idx" ON "ProjectType"("userId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "QuestionnaireLink_token_key" ON "QuestionnaireLink"("token");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "QuestionnaireLink_userId_idx" ON "QuestionnaireLink"("userId");

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SessionType_scheduleId_fkey') THEN
    ALTER TABLE "SessionType" ADD CONSTRAINT "SessionType_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "AvailabilitySchedule"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Project_typeId_fkey') THEN
    ALTER TABLE "Project" ADD CONSTRAINT "Project_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "ProjectType"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;


-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "offerExpiresAt" TIMESTAMP(3),
ADD COLUMN     "offeredAt" TIMESTAMP(3),
ADD COLUMN     "zoomMeetingId" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Contact" ADD COLUMN     "marketingOptIn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "marketingOptInAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "businessSignatureImage" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "businessSignedAt" TIMESTAMP(3),
ADD COLUMN     "businessSignerName" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "fieldValues" TEXT NOT NULL DEFAULT '{}',
ADD COLUMN     "fieldsJson" TEXT NOT NULL DEFAULT '[]',
ADD COLUMN     "requireBusinessSignature" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ContractTemplate" ADD COLUMN     "fieldsJson" TEXT NOT NULL DEFAULT '[]',
ADD COLUMN     "requireBusinessSignature" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "MobileApp" ADD COLUMN     "coverPhotoId" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "coverStyle" TEXT NOT NULL DEFAULT 'FULL',
ADD COLUMN     "ctaLabel" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "ctaUrl" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "customDomain" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "fontStyle" TEXT NOT NULL DEFAULT 'CLASSIC',
ADD COLUMN     "layout" TEXT NOT NULL DEFAULT 'GRID',
ADD COLUMN     "logoUrl" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "photoIdsJson" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "showBranding" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "socialJson" TEXT NOT NULL DEFAULT '{}',
ADD COLUMN     "theme" TEXT NOT NULL DEFAULT 'LIGHT';

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "typeId" TEXT;

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN     "cancelReason" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "quantities" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "SessionType" ADD COLUMN     "scheduleId" TEXT,
ADD COLUMN     "waitlistAutoOffer" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "waitlistCap" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "waitlistHoldHours" INTEGER NOT NULL DEFAULT 24;

-- AlterTable
ALTER TABLE "StudioProfile" ADD COLUMN     "acceptAvailabilityRequests" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "calendarFeedToken" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "customVariablesJson" TEXT NOT NULL DEFAULT '[]',
ADD COLUMN     "googleMeetLinks" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "marketingOptInText" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "zoomEmail" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "zoomRefreshToken" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "AvailabilitySchedule" (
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
CREATE TABLE "StudioBlockOff" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudioBlockOff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AvailabilityRequest" (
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
CREATE TABLE "StudioEmailTemplate" (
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
CREATE TABLE "ProjectStage" (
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
CREATE TABLE "ProjectType" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '',
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuestionnaireLink" (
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
CREATE INDEX "AvailabilitySchedule_userId_idx" ON "AvailabilitySchedule"("userId");

-- CreateIndex
CREATE INDEX "StudioBlockOff_userId_idx" ON "StudioBlockOff"("userId");

-- CreateIndex
CREATE INDEX "AvailabilityRequest_userId_idx" ON "AvailabilityRequest"("userId");

-- CreateIndex
CREATE INDEX "StudioEmailTemplate_userId_idx" ON "StudioEmailTemplate"("userId");

-- CreateIndex
CREATE INDEX "ProjectStage_userId_idx" ON "ProjectStage"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectStage_userId_key_key" ON "ProjectStage"("userId", "key");

-- CreateIndex
CREATE INDEX "ProjectType_userId_idx" ON "ProjectType"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "QuestionnaireLink_token_key" ON "QuestionnaireLink"("token");

-- CreateIndex
CREATE INDEX "QuestionnaireLink_userId_idx" ON "QuestionnaireLink"("userId");

-- AddForeignKey
ALTER TABLE "SessionType" ADD CONSTRAINT "SessionType_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "AvailabilitySchedule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "ProjectType"("id") ON DELETE SET NULL ON UPDATE CASCADE;


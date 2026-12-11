-- CreateTable
CREATE TABLE "EditorPhoto" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,
    "photoId" TEXT NOT NULL,
    "flag" TEXT NOT NULL DEFAULT 'NONE',
    "rating" INTEGER NOT NULL DEFAULT 0,
    "label" TEXT NOT NULL DEFAULT '',
    "inEdit" BOOLEAN NOT NULL DEFAULT false,
    "recipe" JSONB,
    "analysis" JSONB,
    "styleId" TEXT,
    "reference" BOOLEAN NOT NULL DEFAULT false,
    "editedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EditorPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EditorStyle" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'gallery',
    "target" JSONB NOT NULL,
    "look" JSONB NOT NULL,
    "samples" INTEGER NOT NULL DEFAULT 0,
    "description" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EditorStyle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EditorPreset" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "recipe" JSONB NOT NULL,
    "groups" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EditorPreset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EditorDelivery" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,
    "setId" TEXT NOT NULL DEFAULT '',
    "photoIds" JSONB NOT NULL,
    "publishAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "notifyEmail" TEXT NOT NULL DEFAULT '',
    "message" TEXT NOT NULL DEFAULT '',
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EditorDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EditorAiUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "EditorAiUsage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EditorPhoto_photoId_key" ON "EditorPhoto"("photoId");

-- CreateIndex
CREATE INDEX "EditorPhoto_userId_idx" ON "EditorPhoto"("userId");

-- CreateIndex
CREATE INDEX "EditorPhoto_collectionId_idx" ON "EditorPhoto"("collectionId");

-- CreateIndex
CREATE INDEX "EditorStyle_userId_idx" ON "EditorStyle"("userId");

-- CreateIndex
CREATE INDEX "EditorPreset_userId_idx" ON "EditorPreset"("userId");

-- CreateIndex
CREATE INDEX "EditorDelivery_userId_idx" ON "EditorDelivery"("userId");

-- CreateIndex
CREATE INDEX "EditorDelivery_collectionId_idx" ON "EditorDelivery"("collectionId");

-- CreateIndex
CREATE INDEX "EditorDelivery_status_publishAt_idx" ON "EditorDelivery"("status", "publishAt");

-- CreateIndex
CREATE UNIQUE INDEX "EditorAiUsage_userId_month_key" ON "EditorAiUsage"("userId", "month");


-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('OPERATOR', 'OWNER', 'SUPERVISOR');

-- CreateEnum
CREATE TYPE "BuildStatus" AS ENUM ('IN_PROGRESS', 'PAUSED', 'COMPLETED');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'OPERATOR',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "belts" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "belts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "machine_models" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "machine_models_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "items" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'pcs',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bom_entries" (
    "id" TEXT NOT NULL,
    "machineModelId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantityPerUnit" DECIMAL(12,3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bom_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "build_records" (
    "id" TEXT NOT NULL,
    "beltId" TEXT NOT NULL,
    "machineModelId" TEXT NOT NULL,
    "status" "BuildStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "targetQuantity" INTEGER,
    "quantityCompleted" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "build_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "build_status_events" (
    "id" TEXT NOT NULL,
    "buildRecordId" TEXT NOT NULL,
    "fromStatus" "BuildStatus",
    "toStatus" "BuildStatus" NOT NULL,
    "note" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT NOT NULL,

    CONSTRAINT "build_status_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "build_item_usages" (
    "id" TEXT NOT NULL,
    "buildRecordId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantityUsed" DECIMAL(12,3) NOT NULL,
    "note" TEXT,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedById" TEXT NOT NULL,

    CONSTRAINT "build_item_usages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "belts_code_key" ON "belts"("code");

-- CreateIndex
CREATE UNIQUE INDEX "belts_position_key" ON "belts"("position");

-- CreateIndex
CREATE UNIQUE INDEX "machine_models_code_key" ON "machine_models"("code");

-- CreateIndex
CREATE UNIQUE INDEX "items_code_key" ON "items"("code");

-- CreateIndex
CREATE UNIQUE INDEX "bom_entries_machineModelId_itemId_key" ON "bom_entries"("machineModelId", "itemId");

-- CreateIndex
CREATE INDEX "build_records_beltId_status_idx" ON "build_records"("beltId", "status");

-- CreateIndex
CREATE INDEX "build_records_status_startedAt_idx" ON "build_records"("status", "startedAt");

-- CreateIndex
CREATE INDEX "build_records_startedAt_idx" ON "build_records"("startedAt");

-- CreateIndex
CREATE INDEX "build_status_events_buildRecordId_occurredAt_idx" ON "build_status_events"("buildRecordId", "occurredAt");

-- CreateIndex
CREATE INDEX "build_item_usages_buildRecordId_idx" ON "build_item_usages"("buildRecordId");

-- CreateIndex
CREATE INDEX "build_item_usages_itemId_recordedAt_idx" ON "build_item_usages"("itemId", "recordedAt");

-- AddForeignKey
ALTER TABLE "bom_entries" ADD CONSTRAINT "bom_entries_machineModelId_fkey" FOREIGN KEY ("machineModelId") REFERENCES "machine_models"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bom_entries" ADD CONSTRAINT "bom_entries_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "build_records" ADD CONSTRAINT "build_records_beltId_fkey" FOREIGN KEY ("beltId") REFERENCES "belts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "build_records" ADD CONSTRAINT "build_records_machineModelId_fkey" FOREIGN KEY ("machineModelId") REFERENCES "machine_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "build_records" ADD CONSTRAINT "build_records_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "build_status_events" ADD CONSTRAINT "build_status_events_buildRecordId_fkey" FOREIGN KEY ("buildRecordId") REFERENCES "build_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "build_status_events" ADD CONSTRAINT "build_status_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "build_item_usages" ADD CONSTRAINT "build_item_usages_buildRecordId_fkey" FOREIGN KEY ("buildRecordId") REFERENCES "build_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "build_item_usages" ADD CONSTRAINT "build_item_usages_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "build_item_usages" ADD CONSTRAINT "build_item_usages_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A belt can run only one build at a time. A build that is PAUSED is shelved
-- (e.g. waiting on a missing component) and releases the belt, so only
-- IN_PROGRESS builds occupy it. This also makes resuming a paused build fail
-- if another build has since started on that belt.
CREATE UNIQUE INDEX "build_records_one_in_progress_per_belt"
  ON "build_records" ("beltId")
  WHERE "status" = 'IN_PROGRESS';

-- A completed build must have a completion timestamp; a non-completed one must not.
ALTER TABLE "build_records" ADD CONSTRAINT "build_records_completed_at_matches_status"
  CHECK (("status" = 'COMPLETED') = ("completedAt" IS NOT NULL));

ALTER TABLE "build_records" ADD CONSTRAINT "build_records_quantity_completed_non_negative"
  CHECK ("quantityCompleted" >= 0);

ALTER TABLE "build_records" ADD CONSTRAINT "build_records_target_quantity_positive"
  CHECK ("targetQuantity" IS NULL OR "targetQuantity" > 0);

ALTER TABLE "bom_entries" ADD CONSTRAINT "bom_entries_quantity_positive"
  CHECK ("quantityPerUnit" > 0);

ALTER TABLE "build_item_usages" ADD CONSTRAINT "build_item_usages_quantity_positive"
  CHECK ("quantityUsed" > 0);

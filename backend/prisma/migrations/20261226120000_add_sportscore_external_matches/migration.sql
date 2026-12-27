CREATE TYPE "MatchSource" AS ENUM ('SIMULATED', 'EXTERNAL');

ALTER TABLE "Match"
  ADD COLUMN "source" "MatchSource" NOT NULL DEFAULT 'SIMULATED',
  ADD COLUMN "externalProvider" TEXT,
  ADD COLUMN "externalId" TEXT,
  ADD COLUMN "scheduledAt" TIMESTAMP(3),
  ADD COLUMN "lastSyncedAt" TIMESTAMP(3),
  ADD COLUMN "externalScore" JSONB;

CREATE UNIQUE INDEX "Match_externalProvider_externalId_key"
  ON "Match"("externalProvider", "externalId");
CREATE INDEX "Match_source_status_scheduledAt_idx"
  ON "Match"("source", "status", "scheduledAt");

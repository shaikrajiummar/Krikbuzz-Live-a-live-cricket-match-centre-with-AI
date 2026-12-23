-- Add prediction choices and lifecycle without deleting existing records.
CREATE TYPE "PredictionBucket" AS ENUM ('0-5', '6-10', '11+');
CREATE TYPE "PredictionStatus" AS ENUM ('OPEN', 'LOCKED', 'SETTLED', 'VOID');

ALTER TABLE "Prediction"
  ALTER COLUMN "predictedRuns" SET DEFAULT 0,
  ADD COLUMN "bucket" "PredictionBucket",
  ADD COLUMN "status" "PredictionStatus" NOT NULL DEFAULT 'OPEN',
  ADD COLUMN "overRuns" INTEGER,
  ADD COLUMN "correct" BOOLEAN,
  ADD COLUMN "settledAt" TIMESTAMP(3);

UPDATE "Prediction"
SET "bucket" = CASE
  WHEN "predictedRuns" <= 5 THEN '0-5'::"PredictionBucket"
  WHEN "predictedRuns" <= 10 THEN '6-10'::"PredictionBucket"
  ELSE '11+'::"PredictionBucket"
END;

ALTER TABLE "Prediction" ALTER COLUMN "bucket" SET NOT NULL;

ALTER TABLE "Prediction"
  ADD CONSTRAINT "Prediction_overNumber_check" CHECK ("overNumber" BETWEEN 1 AND 20),
  ADD CONSTRAINT "Prediction_points_check" CHECK ("points" >= 0),
  ADD CONSTRAINT "Prediction_overRuns_check" CHECK ("overRuns" IS NULL OR "overRuns" >= 0);

CREATE INDEX "Prediction_inningsId_status_overNumber_idx"
  ON "Prediction"("inningsId", "status", "overNumber");

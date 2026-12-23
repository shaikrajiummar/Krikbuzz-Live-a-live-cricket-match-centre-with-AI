-- DropIndex
DROP INDEX "Innings_matchId_number_key";

-- AlterTable
ALTER TABLE "Ball" ADD COLUMN     "delivery" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "score" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "Innings" ADD COLUMN     "cycle" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Match" ADD COLUMN     "sequence" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "simulatorLeaseUntil" TIMESTAMP(3),
ADD COLUMN     "simulatorOwner" TEXT,
ADD COLUMN     "state" JSONB;

-- CreateIndex
CREATE UNIQUE INDEX "Innings_matchId_cycle_number_key" ON "Innings"("matchId", "cycle", "number");

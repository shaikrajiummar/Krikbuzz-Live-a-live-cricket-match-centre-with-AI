-- AlterTable
ALTER TABLE "Ball" ADD COLUMN     "matchId" TEXT NOT NULL;

-- CreateIndex
CREATE INDEX "Ball_matchId_overNumber_idx" ON "Ball"("matchId", "overNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Ball_matchId_seq_key" ON "Ball"("matchId", "seq");

-- AddForeignKey
ALTER TABLE "Ball" ADD CONSTRAINT "Ball_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE;

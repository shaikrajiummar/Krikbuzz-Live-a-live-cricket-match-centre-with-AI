CREATE TYPE "MatchPredictionKind" AS ENUM ('MATCH_WINNER', 'FIRST_INNINGS_TOTAL');

CREATE TABLE "MatchPrediction" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "matchId" TEXT NOT NULL,
  "kind" "MatchPredictionKind" NOT NULL,
  "inningsNumber" INTEGER NOT NULL DEFAULT 0,
  "selection" TEXT NOT NULL,
  "status" "PredictionStatus" NOT NULL DEFAULT 'OPEN',
  "correct" BOOLEAN,
  "points" INTEGER NOT NULL DEFAULT 0,
  "settledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MatchPrediction_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MatchPrediction_userId_matchId_kind_inningsNumber_key"
  ON "MatchPrediction"("userId", "matchId", "kind", "inningsNumber");
CREATE INDEX "MatchPrediction_matchId_kind_status_idx"
  ON "MatchPrediction"("matchId", "kind", "status");
CREATE INDEX "MatchPrediction_matchId_points_idx"
  ON "MatchPrediction"("matchId", "points");

ALTER TABLE "MatchPrediction" ADD CONSTRAINT "MatchPrediction_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MatchPrediction" ADD CONSTRAINT "MatchPrediction_matchId_fkey"
  FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE;

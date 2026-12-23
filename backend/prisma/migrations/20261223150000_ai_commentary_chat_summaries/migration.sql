CREATE TYPE "CommentaryStatus" AS ENUM ('PENDING', 'PROCESSING', 'AI', 'FALLBACK');
CREATE TYPE "SummaryStatus" AS ENUM ('PENDING', 'PROCESSING', 'AI', 'FALLBACK');

ALTER TABLE "Ball"
  ADD COLUMN "commentaryStatus" "CommentaryStatus" NOT NULL DEFAULT 'FALLBACK',
  ADD COLUMN "commentaryAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "commentaryClaimedAt" TIMESTAMP(3);

ALTER TABLE "InningsSummary"
  ALTER COLUMN "content" SET DEFAULT '',
  ADD COLUMN "highlights" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "facts" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "status" "SummaryStatus" NOT NULL DEFAULT 'FALLBACK',
  ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "claimedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "InningsSummary_inningsId_key" ON "InningsSummary"("inningsId");

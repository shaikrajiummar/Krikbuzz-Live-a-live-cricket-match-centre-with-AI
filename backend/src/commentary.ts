import { z } from "zod";
import { prisma } from "./db.js";
import { generateStructured } from "./ai.js";
import { broadcastMatchEvent } from "./websocket.js";
import { safeErrorLabel } from "./safe-error.js";
import { logEvent } from "./logger.js";

const commentaryBatchSchema = z.object({ items: z.array(z.object({ seq: z.number().int().positive(), line: z.string().trim().min(1).max(220) })).min(1).max(8) });
type StoredDelivery = { id: string; matchId: string; seq: number; delivery: unknown; commentary: string | null; commentaryAttempts: number };
const commentaryBatchSize = 8;
const commentaryIntervalMs = 10_000;
let busy = false;
let timer: ReturnType<typeof setInterval> | null = null;
let lastBatchAt = 0;

function factualLine(line: string, delivery: Record<string, unknown>) {
  if (/(?:mph|kph|km\/h|shot|drive|pull|cut|sweep|flick|towards?\s+(?:the\s+)?(?:off|leg|boundary|stands)|review|catch dropped)/i.test(line)) return false;
  const numbers = [...line.matchAll(/\b\d+(?:\.\d+)?\b/g)].map(([value]) => value);
  const allowed = new Set([delivery.runs, delivery.batterRuns].filter((value) => typeof value === "number").map(String));
  return numbers.every((value) => allowed.has(value));
}

export async function processCommentaryBatch(): Promise<number> {
  const claimed = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string; matchId: string }>>`
      SELECT "id", "matchId" FROM "Ball"
      WHERE "commentaryStatus" = 'PENDING'::"CommentaryStatus"
      ORDER BY "createdAt" ASC, "seq" ASC
      LIMIT ${commentaryBatchSize} FOR UPDATE SKIP LOCKED`;
    if (!rows.length) return [] as string[];
    const matchId = rows[0]!.matchId;
    const ids = rows.filter((row) => row.matchId === matchId).map((row) => row.id);
    await tx.ball.updateMany({ where: { id: { in: ids }, commentaryStatus: "PENDING" }, data: { commentaryStatus: "PROCESSING", commentaryAttempts: { increment: 1 }, commentaryClaimedAt: new Date() } });
    return ids;
  }, { maxWait: 10_000, timeout: 30_000 });
  if (!claimed.length) return 0;
  const rows = await prisma.ball.findMany({ where: { id: { in: claimed }, commentaryStatus: "PROCESSING" }, orderBy: { seq: "asc" } }) as StoredDelivery[];
  if (!rows.length) return 0;
  const fallback = () => Promise.all(rows.map(async (row) => {
    await prisma.ball.updateMany({ where: { id: row.id, commentaryStatus: "PROCESSING" }, data: { commentaryStatus: "FALLBACK", commentaryClaimedAt: null } });
    broadcastMatchEvent(row.matchId, { type: "commentary_update", matchId: row.matchId, ballSeq: row.seq, commentary: row.commentary ?? "Delivery recorded.", source: "fallback" });
  }));
  try {
    const result = await generateStructured(`Write concise factual cricket commentary for each delivery. Use only the supplied facts. Do not infer shot direction, speed, fielding action, or events. Return one item for every seq, in order. Input: ${JSON.stringify(rows.map((row) => ({ seq: row.seq, delivery: row.delivery })))}`, commentaryBatchSchema, 900, "commentary");
    const bySeq = new Map(result.items.map((item) => [item.seq, item.line]));
    if (bySeq.size !== rows.length || rows.some((row) => !bySeq.has(row.seq) || !factualLine(bySeq.get(row.seq)!, row.delivery as Record<string, unknown>))) throw new Error("Invalid commentary batch");
    for (const row of rows) {
      const commentary = bySeq.get(row.seq)!;
      await prisma.ball.updateMany({ where: { id: row.id, commentaryStatus: "PROCESSING" }, data: { commentary, commentaryStatus: "AI", commentaryClaimedAt: null } });
      broadcastMatchEvent(row.matchId, { type: "commentary_update", matchId: row.matchId, ballSeq: row.seq, commentary, source: "ai" });
    }
  } catch {
    await fallback();
  }
  return rows.length;
}

export function startCommentaryWorker() {
  logEvent("info", "worker.started", { worker: "commentary", intervalMs: 500, minAiBatchIntervalMs: commentaryIntervalMs, batchSize: commentaryBatchSize });
  void prisma.ball.updateMany({ where: { commentaryStatus: "PROCESSING" }, data: { commentaryStatus: "PENDING", commentaryClaimedAt: null } }).catch((error) => logEvent("error", "commentary.recovery.failed", { errorCode: safeErrorLabel(error) }));
  const run = async () => {
    if (busy) return;
    if (Date.now() - lastBatchAt < commentaryIntervalMs) return;
    busy = true;
    lastBatchAt = Date.now();
    try { await processCommentaryBatch(); } catch (error) { logEvent("error", "commentary.worker.tick_failed", { errorCode: safeErrorLabel(error) }); }
    finally { busy = false; }
  };
  void run();
  timer = setInterval(() => { void run(); }, 500);
  timer.unref();
  return () => { if (timer) clearInterval(timer); timer = null; };
}

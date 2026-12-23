import { z } from "zod";
import type { Prisma } from "./generated/prisma/client.js";
import { prisma } from "./db.js";
import { initialInnings, nextCycleState, teamsFromJson, type InningsState } from "./scoring.js";

export const predictionBucketSchema = z.enum(["0-5", "6-10", "11+"]);
export const predictionBodySchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(20),
  bucket: predictionBucketSchema,
}).strict();

export class PredictionError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export type PredictionWindow = { cycle: number; innings: number; over: number; open: boolean };
type Tx = Prisma.TransactionClient;

function nextState(match: { state: unknown; teams: unknown }): InningsState {
  const teams = teamsFromJson(match.teams);
  const saved = match.state && typeof match.state === "object" ? match.state as Partial<InningsState> : null;
  const state = saved && (saved.innings === 1 || saved.innings === 2) && typeof saved.cycle === "number" && typeof saved.legalBalls === "number"
    ? saved as InningsState : initialInnings(teams);
  return nextCycleState(state, teams);
}

async function windowForState(tx: Tx, matchId: string, state: InningsState): Promise<PredictionWindow> {
  const overIndex = Math.floor(state.legalBalls / 6);
  let started = state.legalBalls % 6 !== 0;
  if (!started) {
    const inning = await tx.innings.findUnique({ where: { matchId_cycle_number: { matchId, cycle: state.cycle, number: state.innings } }, select: { id: true } });
    if (inning) started = Boolean(await tx.ball.findFirst({ where: { inningsId: inning.id, overNumber: overIndex }, select: { id: true } }));
  }
  const over = overIndex + (started ? 2 : 1); // API overs are one-based; ball notation remains 0.1 through 19.6.
  return { cycle: state.cycle, innings: state.innings, over, open: over <= 20 && !state.result };
}

export async function currentPredictionWindow(matchId: string): Promise<PredictionWindow> {
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { state: true, teams: true } });
  if (!match) throw new PredictionError(404, "Match not found");
  return prisma.$transaction((tx) => windowForState(tx, matchId, nextState(match)));
}

export async function submitPrediction(matchId: string, userId: string, choice: z.infer<typeof predictionBodySchema>) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Match" WHERE "id" = ${matchId} FOR UPDATE`;
    const match = await tx.match.findUnique({ where: { id: matchId }, select: { state: true, teams: true } });
    if (!match) throw new PredictionError(404, "Match not found");
    const state = nextState(match);
    const window = await windowForState(tx, matchId, state);
    if (!window.open) throw new PredictionError(409, "No prediction over is available");
    if (choice.innings !== window.innings || choice.over !== window.over) throw new PredictionError(409, `Prediction is open for innings ${window.innings}, over ${window.over}`);
    const inning = await tx.innings.upsert({
      where: { matchId_cycle_number: { matchId, cycle: window.cycle, number: window.innings } }, update: {},
      create: { matchId, cycle: window.cycle, number: window.innings, battingTeam: state.battingTeam },
    });
    const existing = await tx.prediction.findUnique({ where: { userId_inningsId_overNumber: { userId, inningsId: inning.id, overNumber: choice.over } } });
    if (existing) throw new PredictionError(409, "You already predicted this over");
    try {
      const bucket = choice.bucket === "0-5" ? "ZERO_TO_FIVE" : choice.bucket === "6-10" ? "SIX_TO_TEN" : "ELEVEN_PLUS";
      return await tx.prediction.create({ data: { userId, inningsId: inning.id, overNumber: choice.over, bucket, status: "OPEN" } });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") throw new PredictionError(409, "You already predicted this over");
      throw error;
    }
  }, { timeout: 15_000 });
}

export async function personalPredictionStatus(matchId: string, userId: string) {
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { state: true, teams: true } });
  if (!match) throw new PredictionError(404, "Match not found");
  const window = await currentPredictionWindow(matchId);
  const history = await prisma.prediction.findMany({
    where: { userId, innings: { matchId } }, orderBy: [{ innings: { cycle: "desc" } }, { innings: { number: "desc" } }, { overNumber: "desc" }], take: 50,
    include: { innings: { select: { cycle: true, number: true } } },
  });
  const current = history.find((prediction) => prediction.innings.cycle === window.cycle && prediction.innings.number === window.innings && prediction.overNumber === window.over);
  const leaderboard = await leaderboardRows(matchId);
  return { window, prediction: current ? publicPrediction(current) : null, history: history.map(publicPrediction), currentUserRank: leaderboard.rows.find((row) => row.userId === userId)?.rank ?? null };
}

function publicPrediction<T extends { bucket: string; innings?: { cycle: number; number: number } }>(prediction: T) {
  const { innings, ...fields } = prediction;
  return { ...fields, ...(innings ? { cycle: innings.cycle, innings: innings.number } : {}), bucket: prediction.bucket === "ZERO_TO_FIVE" ? "0-5" : prediction.bucket === "SIX_TO_TEN" ? "6-10" : "11+" };
}

async function leaderboardRows(matchId: string) {
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { state: true, teams: true } });
  if (!match) throw new PredictionError(404, "Match not found");
  const state = (() => {
    const teams = teamsFromJson(match.teams);
    const saved = match.state && typeof match.state === "object" ? match.state as Partial<InningsState> : null;
    return saved && (saved.innings === 1 || saved.innings === 2) && typeof saved.cycle === "number" ? saved as InningsState : initialInnings(teams);
  })();
  const grouped = await prisma.prediction.findMany({
    where: { status: "SETTLED", innings: { matchId, cycle: state.cycle } },
    include: { user: { select: { id: true, name: true } } },
  });
  const totals = new Map<string, { name: string; points: number; settledPredictions: number; correctPredictions: number }>();
  for (const prediction of grouped) {
    const current = totals.get(prediction.userId) ?? { name: prediction.user.name, points: 0, settledPredictions: 0, correctPredictions: 0 };
    current.points += prediction.points;
    current.settledPredictions += 1;
    if (prediction.correct) current.correctPredictions += 1;
    totals.set(prediction.userId, current);
  }
  const compareText = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
  const rows = [...totals].map(([userId, value]) => ({ userId, ...value }))
    .sort((a, b) => b.points - a.points || b.correctPredictions - a.correctPredictions || compareText(a.name.toLowerCase(), b.name.toLowerCase()) || compareText(a.userId, b.userId))
    .map((row, index) => ({ userId: row.userId, rank: index + 1, name: row.name, totalPoints: row.points, totalSettledPredictions: row.settledPredictions, correctPredictions: row.correctPredictions }));
  return { cycle: state.cycle, rows };
}

export async function getLeaderboard(matchId: string) {
  const result = await leaderboardRows(matchId);
  return { matchId, cycle: result.cycle, leaderboard: result.rows.map((row) => ({ rank: row.rank, name: row.name, totalPoints: row.totalPoints, totalSettledPredictions: row.totalSettledPredictions, correctPredictions: row.correctPredictions })) };
}

export function predictionPoints(predictionBucket: string, overRuns: number) {
  const bucket = predictionBucket === "ZERO_TO_FIVE" || predictionBucket === "0-5" ? 0 : predictionBucket === "SIX_TO_TEN" || predictionBucket === "6-10" ? 1 : 2;
  const actual = overRuns <= 5 ? 0 : overRuns <= 10 ? 1 : 2;
  return { points: bucket === actual ? 10 : Math.abs(bucket - actual) === 1 ? 3 : 0, correct: bucket === actual };
}

export async function lockAndSettleOver(tx: Tx, input: { matchId: string; inningsId: string; cycle: number; innings: number; over: number; complete: boolean; inningsEnded: boolean }) {
  const changed = await tx.prediction.updateMany({ where: { inningsId: input.inningsId, overNumber: input.over, status: "OPEN" }, data: { status: "LOCKED" } });
  let settled = false;
  if (input.complete) {
    const rows = await tx.ball.findMany({ where: { inningsId: input.inningsId, overNumber: input.over - 1 }, select: { delivery: true } });
    const runs = rows.reduce((total, row) => total + Number((row.delivery as { runs?: number }).runs ?? 0), 0);
    const predictions = await tx.prediction.findMany({ where: { inningsId: input.inningsId, overNumber: input.over, status: "LOCKED" }, select: { id: true, bucket: true } });
    for (const prediction of predictions) {
      const result = predictionPoints(prediction.bucket, runs);
      const update = await tx.prediction.updateMany({ where: { id: prediction.id, status: "LOCKED" }, data: { status: "SETTLED", overRuns: runs, correct: result.correct, points: result.points, settledAt: new Date() } });
      settled ||= update.count === 1;
    }
  }
  let voided = false;
  if (input.inningsEnded) {
    const result = await tx.prediction.updateMany({
      where: { innings: { matchId: input.matchId, cycle: input.cycle, number: input.innings }, status: { in: ["OPEN", "LOCKED"] } },
      data: { status: "VOID", points: 0 },
    });
    voided = result.count > 0;
  }
  return { locked: changed.count > 0, settled, voided, complete: input.complete };
}

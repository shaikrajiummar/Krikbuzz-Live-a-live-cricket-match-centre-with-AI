import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import { prisma } from "./db.js";
import { authenticate, requireRole } from "./auth.js";
import { initialInnings, scoreView, teamsFromJson } from "./scoring.js";
import { recoverState, simulateDelivery } from "./simulator.js";
import { PredictionError, externalPersonalPredictionStatus, externalPredictionMarkets, getLeaderboard, personalPredictionStatus, predictionBodySchema, submitExternalPrediction, submitPrediction } from "./predictions.js";
import { askMatch, chatHistory, FeatureError, moderateAndStoreChat, summaries } from "./ai-features.js";
import { externalScoreView } from "./sportscore-view.js";
import { externalScorecards } from "./external-scorecard.js";

const idSchema = z.string().min(1).max(80).regex(/^[a-zA-Z0-9_-]+$/);
const sendError = (res: Response, status: number, error: string) => res.status(status).json({ error });
const handle = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => { void fn(req, res).catch(next); };
const predictionHandle = (fn: (req: Request, res: Response) => Promise<unknown>) => handle(async (req, res) => {
  try { return await fn(req, res); }
  catch (error) { if (error instanceof PredictionError) return sendError(res, error.status, error.message); throw error; }
});

async function readMatch(id: string) {
  const match = await prisma.match.findUnique({ where: { id } });
  if (!match) return null;
  if (match.source === "EXTERNAL") return { match, teams: match.teams, state: null };
  const teams = teamsFromJson(match.teams);
  const state = recoverState(match.state) ?? initialInnings(teams);
  return { match, teams, state };
}

function publicBall(ball: { seq: number; matchId: string; innings: { number: number; cycle: number }; overNumber: number; ballInOver: number; delivery: unknown; score: unknown; commentary: string | null; commentaryStatus: string; createdAt: Date }) {
  const saved = (ball.score && typeof ball.score === "object" ? ball.score : {}) as Record<string, unknown>;
  const score = { ...saved };
  delete score.state;
  return { seq: ball.seq, matchId: ball.matchId, innings: ball.innings.number, cycle: ball.innings.cycle, over: `${ball.overNumber}.${ball.ballInOver}`, delivery: ball.delivery, score, commentary: ball.commentary, commentarySource: ball.commentaryStatus === "AI" ? "ai" : "fallback", createdAt: ball.createdAt };
}

export const matchesRouter = Router();
matchesRouter.get("/", handle(async (_req, res) => {
  // The customer match list contains provider-backed fixtures only. The seeded demo
  // remains available by ID for contract tests and the simulator assignment.
  const matches = await prisma.match.findMany({ where: { source: "EXTERNAL" }, orderBy: { scheduledAt: "desc" } });
  return res.json({ matches: matches.map((match) => {
    if (match.source === "EXTERNAL") return { id: match.id, format: match.format, status: match.status, sequence: match.sequence, teams: match.teams, score: externalScoreView(match.externalScore), source: match.source, externalScore: match.externalScore, scheduledAt: match.scheduledAt, lastSyncedAt: match.lastSyncedAt, stale: !match.lastSyncedAt || Date.now() - match.lastSyncedAt.getTime() > Number(process.env.SPORTSCORE_POLL_INTERVAL_SECONDS || 60) * 2000, createdAt: match.createdAt };
    const teams = teamsFromJson(match.teams);
    const state = recoverState(match.state) ?? initialInnings(teams);
    return { id: match.id, format: match.format, status: match.status, sequence: match.sequence, teams: match.teams, score: scoreView(state), createdAt: match.createdAt };
  }) });
}));

matchesRouter.get("/:id/leaderboard", predictionHandle(async (req, res) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return sendError(res, 400, "Invalid match ID");
  return res.json(await getLeaderboard(id.data));
}));

const featureHandle = (fn: (req: Request, res: Response) => Promise<unknown>) => handle(async (req, res) => {
  try { return await fn(req, res); } catch (error) { if (error instanceof FeatureError) return sendError(res, error.status, error.message); throw error; }
});
matchesRouter.post("/:id/ask", featureHandle(async (req, res) => {
  const id = idSchema.safeParse(req.params.id); if (!id.success) return sendError(res, 400, "Invalid match ID");
  const body = z.object({ question: z.string() }).safeParse(req.body); if (!body.success) return sendError(res, 400, "Question is required");
  return res.json(await askMatch(id.data, body.data.question));
}));
matchesRouter.post("/:id/chat", authenticate, featureHandle(async (req, res) => {
  const id = idSchema.safeParse(req.params.id); if (!id.success) return sendError(res, 400, "Invalid match ID");
  const body = z.object({ text: z.string() }).safeParse(req.body); if (!body.success) return sendError(res, 400, "Message is required");
  const userId = (req as Request & { user?: { id: string } }).user?.id; if (!userId) return sendError(res, 401, "Authentication required");
  if (!await prisma.match.findUnique({ where: { id: id.data }, select: { id: true } })) return sendError(res, 404, "Match not found");
  return res.status(201).json({ message: await moderateAndStoreChat(id.data, userId, body.data.text) });
}));
matchesRouter.get("/:id/chat", featureHandle(async (req, res) => {
  const id = idSchema.safeParse(req.params.id); if (!id.success) return sendError(res, 400, "Invalid match ID");
  if (!await prisma.match.findUnique({ where: { id: id.data }, select: { id: true } })) return sendError(res, 404, "Match not found");
  const limit = z.coerce.number().int().min(1).max(100).default(50).safeParse(req.query.limit); if (!limit.success) return sendError(res, 400, "Invalid limit");
  const before = req.query.before === undefined ? undefined : z.string().datetime().safeParse(req.query.before); if (before && !before.success) return sendError(res, 400, "Invalid cursor");
  return res.json(await chatHistory(id.data, before && before.success ? before.data : undefined, limit.data));
}));
matchesRouter.get("/:id/summaries", featureHandle(async (req, res) => {
  const id = idSchema.safeParse(req.params.id); if (!id.success) return sendError(res, 400, "Invalid match ID");
  if (!await prisma.match.findUnique({ where: { id: id.data }, select: { id: true } })) return sendError(res, 404, "Match not found");
  return res.json(await summaries(id.data));
}));

matchesRouter.post("/:id/predictions", authenticate, requireRole("FAN"), predictionHandle(async (req, res) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return sendError(res, 400, "Invalid match ID");
  const body = predictionBodySchema.safeParse(req.body);
  if (!body.success) return sendError(res, 400, "Prediction must include innings, a one-based over from 1 to 20, and bucket 0-5, 6-10, or 11+");
  const userId = (req as Request & { user?: { id: string } }).user?.id;
  if (!userId) return sendError(res, 401, "Authentication required");
  const match = await prisma.match.findUnique({ where: { id: id.data }, select: { source: true, externalScore: true } });
  if (match?.source === "EXTERNAL") return sendError(res, 409, "Predictions require validated delivery data; this provider supplies score snapshots only");
  const prediction = await submitPrediction(id.data, userId, body.data);
  const bucket = prediction.bucket === "ZERO_TO_FIVE" ? "0-5" : prediction.bucket === "SIX_TO_TEN" ? "6-10" : "11+";
  return res.status(201).json({ prediction: { ...prediction, bucket } });
}));

matchesRouter.get("/:id/predictions/markets", predictionHandle(async (req, res) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return sendError(res, 400, "Invalid match ID");
  const match = await prisma.match.findUnique({ where: { id: id.data }, select: { id: true, source: true, status: true, format: true, scheduledAt: true, teams: true, externalScore: true } });
  if (!match) return sendError(res, 404, "Match not found");
  if (match.source !== "EXTERNAL") return res.json({ matchId: match.id, markets: null });
  return res.json({ matchId: match.id, markets: externalPredictionMarkets(match) });
}));

matchesRouter.post("/:id/predictions/winner", authenticate, requireRole("FAN"), predictionHandle(async (req, res) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return sendError(res, 400, "Invalid match ID");
  const body = z.object({ selection: z.string().min(1).max(32) }).strict().safeParse(req.body);
  if (!body.success) return sendError(res, 400, "A match outcome is required");
  const userId = (req as Request & { user?: { id: string } }).user?.id;
  if (!userId) return sendError(res, 401, "Authentication required");
  return res.status(201).json({ prediction: await submitExternalPrediction(id.data, userId, "MATCH_WINNER", body.data.selection) });
}));

matchesRouter.post("/:id/predictions/first-innings-total", authenticate, requireRole("FAN"), predictionHandle(async (req, res) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return sendError(res, 400, "Invalid match ID");
  const body = z.object({ bucket: z.string().min(1).max(32) }).strict().safeParse(req.body);
  if (!body.success) return sendError(res, 400, "A first-innings run range is required");
  const userId = (req as Request & { user?: { id: string } }).user?.id;
  if (!userId) return sendError(res, 401, "Authentication required");
  return res.status(201).json({ prediction: await submitExternalPrediction(id.data, userId, "FIRST_INNINGS_TOTAL", body.data.bucket) });
}));

matchesRouter.get("/:id/predictions", authenticate, requireRole("FAN"), predictionHandle(async (req, res) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return sendError(res, 400, "Invalid match ID");
  const userId = (req as Request & { user?: { id: string } }).user?.id;
  if (!userId) return sendError(res, 401, "Authentication required");
  const match = await prisma.match.findUnique({ where: { id: id.data }, select: { source: true } });
  if (!match) return sendError(res, 404, "Match not found");
  if (match.source === "EXTERNAL") return res.json({ available: false, reason: "Next-over predictions require validated delivery data.", window: { cycle: 1, innings: 1, over: 1, open: false }, prediction: null, ...await externalPersonalPredictionStatus(id.data, userId) });
  return res.json(await personalPredictionStatus(id.data, userId));
}));

matchesRouter.get("/:id/balls", handle(async (req, res) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return sendError(res, 400, "Invalid match ID");
  const parsedSince = z.coerce.number().int().nonnegative().safe().safeParse(req.query.since ?? 0);
  if (!parsedSince.success) return sendError(res, 400, "since must be a non-negative integer");
  const match = await prisma.match.findUnique({ where: { id: id.data }, select: { sequence: true } });
  if (!match) return sendError(res, 404, "Match not found");
  if (parsedSince.data > match.sequence) return sendError(res, 400, "since is ahead of the match sequence");
  const balls = await prisma.ball.findMany({ where: { matchId: id.data, seq: { gt: parsedSince.data } }, include: { innings: { select: { number: true, cycle: true } } }, orderBy: { seq: "asc" } });
  return res.json({ balls: balls.map(publicBall) });
}));

matchesRouter.get("/:id/scorecard", handle(async (req, res) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return sendError(res, 400, "Invalid match ID");
  const found = await readMatch(id.data);
  if (!found) return sendError(res, 404, "Match not found");
  if (found.match.source === "EXTERNAL") {
    const ext = found.match.externalScore as Record<string, unknown> | null;
    const teamData = found.match.teams && typeof found.match.teams === "object" ? found.match.teams as Record<string, unknown> : {};
    const scorecards = externalScorecards(ext ?? {}, teamData);
    return res.json({ matchId: id.data, scorecards, source: "EXTERNAL", lastSyncedAt: found.match.lastSyncedAt });
  }
  const innings = await prisma.innings.findMany({ where: { matchId: id.data }, include: { balls: { orderBy: { seq: "asc" } } }, orderBy: [{ cycle: "asc" }, { number: "asc" }] });
  const scorecards = innings.map((inn) => {
    const batters = new Map<string, { runs: number; balls: number; fours: number; sixes: number; out: boolean }>();
    const bowlers = new Map<string, { runs: number; balls: number; wickets: number }>();
    let runs = 0; let wickets = 0; let legalBalls = 0; let wides = 0; let noBalls = 0; let byes = 0; let legByes = 0;
    for (const ball of inn.balls) {
      const d = ball.delivery as { kind?: string; batter?: string; bowler?: string; batterRuns?: number; runs?: number; legal?: boolean; extras?: { wides?: number; noBalls?: number; byes?: number; legByes?: number }; wicket?: { kind?: string; batter?: string } | null };
      const batterName = d.batter ?? "Unknown"; const bowlerName = d.bowler ?? "Unknown";
      const batter = batters.get(batterName) ?? { runs: 0, balls: 0, fours: 0, sixes: 0, out: false };
      const bowler = bowlers.get(bowlerName) ?? { runs: 0, balls: 0, wickets: 0 };
      const batterRuns = d.batterRuns ?? ball.batterRuns;
      batter.runs += batterRuns; if (d.kind !== "wide") batter.balls += 1;
      if (batterRuns === 4) batter.fours += 1; if (batterRuns === 6) batter.sixes += 1;
      batters.set(batterName, batter);
      const ex = d.extras ?? {};
      const conceded = batterRuns + (ex.wides ?? 0) + (ex.noBalls ?? 0);
      bowler.runs += conceded; bowler.balls += d.legal ? 1 : 0;
      runs += d.runs ?? (batterRuns + (ex.wides ?? 0) + (ex.noBalls ?? 0) + (ex.byes ?? 0) + (ex.legByes ?? 0)); wickets += d.wicket ? 1 : 0; legalBalls += d.legal ? 1 : 0;
      wides += ex.wides ?? 0; noBalls += ex.noBalls ?? 0; byes += ex.byes ?? 0; legByes += ex.legByes ?? 0;
      if (d.wicket) {
        const dismissed = d.wicket.batter ?? batterName;
        const dismissedLine = batters.get(dismissed) ?? { runs: 0, balls: 0, fours: 0, sixes: 0, out: false };
        dismissedLine.out = true; batters.set(dismissed, dismissedLine);
        if (d.wicket.kind !== "runOut") bowler.wickets += 1;
      }
      bowlers.set(bowlerName, bowler);
    }
    return { cycle: inn.cycle, innings: inn.number, battingTeam: inn.battingTeam, runs, wickets, legalBalls, overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`, extras: { wides, noBalls, byes, legByes }, batters: [...batters].map(([name, line]) => ({ name, ...line })), bowlers: [...bowlers].map(([name, line]) => ({ name, ...line })) };
  });
  return res.json({ matchId: id.data, scorecards });
}));

matchesRouter.get("/:id", handle(async (req, res) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return sendError(res, 400, "Invalid match ID");
  const found = await readMatch(id.data);
  if (!found) return sendError(res, 404, "Match not found");
  if (found.match.source === "EXTERNAL") {
    const ext = found.match.externalScore as Record<string, unknown> | null;
    return res.json({ match: { id: found.match.id, format: found.match.format, status: found.match.status, sequence: found.match.sequence, teams: found.match.teams, source: found.match.source, externalScore: found.match.externalScore, scheduledAt: found.match.scheduledAt, lastSyncedAt: found.match.lastSyncedAt, stale: !found.match.lastSyncedAt || Date.now() - found.match.lastSyncedAt.getTime() > Number(process.env.SPORTSCORE_POLL_INTERVAL_SECONDS || 60) * 2000, createdAt: found.match.createdAt }, score: externalScoreView(ext), deliveryCoverage: false, deliveryCoverageReason: "SportScore reports innings and scorecard snapshots for this match, not a validated delivery stream. Predictions and ball commentary stay closed to avoid settling guessed data." });
  }
  if (!found.state) return sendError(res, 500, "Match state is unavailable");
  return res.json({ match: { id: found.match.id, format: found.match.format, status: found.match.status, sequence: found.match.sequence, teams: found.match.teams, createdAt: found.match.createdAt }, score: scoreView(found.state) });
}));

matchesRouter.post("/:id/simulate", authenticate, requireRole("ADMIN"), handle(async (req, res) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return sendError(res, 400, "Invalid match ID");
  const match = await prisma.match.findUnique({ where: { id: id.data }, select: { source: true } });
  if (match?.source === "EXTERNAL") return sendError(res, 409, "External matches cannot be simulated");
  const ball = await simulateDelivery(id.data);
  if (!ball) return sendError(res, 404, "Match not found");
  return res.status(201).json({ ball });
}));

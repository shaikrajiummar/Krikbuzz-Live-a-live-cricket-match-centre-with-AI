import { Router } from "express";
import { z } from "zod";
import { authenticate, requireRole } from "./auth.js";
import { prisma } from "./db.js";
import { simulateDelivery } from "./simulator.js";
import { connectedClientCount } from "./websocket.js";
import { teamsFromJson } from "./scoring.js";
import { getRecentErrors } from "./logger.js";
import { sportScoreStatus, synchronizeSportScore } from "./sportscore.js";
import { aiProviderStatus } from "./ai.js";

const idSchema = z.string().min(1).max(80).regex(/^[a-zA-Z0-9_-]+$/);
class AdminOperationError extends Error { constructor(readonly status: number, message: string) { super(message); } }
const deliverySchema = z.object({
  kind: z.enum(["ball", "wide", "noBall", "bye", "legBye"]),
  batterRuns: z.number().int().min(0).max(6),
  extraRuns: z.number().int().min(0).max(5),
  wicket: z.object({ kind: z.enum(["bowled", "caught", "lbw", "stumped", "runOut", "hitWicket"]), batter: z.string().optional() }).optional(),
});
export const adminRouter = Router();
adminRouter.use(authenticate, requireRole("ADMIN"));
adminRouter.get("/sportscore", (_req, res) => res.json(sportScoreStatus()));
adminRouter.post("/sportscore/refresh", async (_req, res) => {
  try { return res.json({ result: await synchronizeSportScore(true), status: sportScoreStatus() }); }
  catch (error) { return res.status(503).json({ error: error instanceof Error ? error.message : "SportScore refresh failed", status: sportScoreStatus() }); }
});

adminRouter.get("/overview", async (_req, res, next) => {
  try {
    const [matches, completedMatches, users, predictions, chatMessages, demo, pendingCommentary, fallbackCommentary, pendingSummaries, fallbackSummaries] = await Promise.all([
      prisma.match.count({ where: { status: "LIVE" } }), prisma.match.count({ where: { status: "COMPLETED" } }),
      prisma.user.count(), prisma.prediction.count(), prisma.chatMessage.count(),
      prisma.match.findUnique({ where: { id: "demo" }, select: { status: true, sequence: true } }),
      prisma.ball.count({ where: { commentaryStatus: { in: ["PENDING", "PROCESSING"] } } }),
      prisma.ball.count({ where: { commentaryStatus: "FALLBACK" } }),
      prisma.inningsSummary.count({ where: { status: { in: ["PENDING", "PROCESSING"] } } }),
      prisma.inningsSummary.count({ where: { status: "FALLBACK" } }),
    ]);
    const ai = aiProviderStatus();
    const primary = ai.providers.find((provider) => provider.name === ai.primaryProvider);
    return res.json({ activeMatches: matches, completedMatches, users, predictions, chatMessages, connectedClients: connectedClientCount(), simulator: { running: true, demoStatus: demo?.status ?? "MISSING", sequence: demo?.sequence ?? 0 }, ai: { configured: primary?.configured ?? false, model: primary?.model ?? "not configured", ...ai, pendingCommentary, fallbackCommentary, pendingSummaries, fallbackSummaries }, recentErrors: getRecentErrors(), database: "connected" });
  } catch (error) { return next(error); }
});

adminRouter.get("/matches", async (_req, res, next) => {
  try { return res.json({ matches: await prisma.match.findMany({ orderBy: { createdAt: "desc" } }) }); }
  catch (error) { return next(error); }
});
adminRouter.post("/matches", async (req, res, next) => {
  const parsed = z.object({ id: idSchema, homeName: z.string().trim().min(1).max(80), awayName: z.string().trim().min(1).max(80) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Provide a valid match ID and both team names" });
  if (parsed.data.id === "demo") return res.status(409).json({ error: "The continuously running demo match cannot be replaced" });
  try {
    const demo = await prisma.match.findUnique({ where: { id: "demo" }, select: { teams: true } });
    if (!demo) return res.status(503).json({ error: "Demo team configuration is unavailable" });
    const teams = teamsFromJson(demo.teams);
    const match = await prisma.match.create({ data: { id: parsed.data.id, format: "T20", status: "SCHEDULED", teams: { home: { code: "IND", name: parsed.data.homeName, players: teams.IND.players }, away: { code: "AUS", name: parsed.data.awayName, players: teams.AUS.players } } } });
    return res.status(201).json({ match, oversPerInnings: 20 });
  } catch (error) { if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") return res.status(409).json({ error: "Match ID already exists" }); return next(error); }
});
adminRouter.post("/matches/:id/deliveries", async (req, res, next) => {
  const id = idSchema.safeParse(req.params.id); const delivery = deliverySchema.safeParse(req.body);
  if (!id.success || !delivery.success) return res.status(400).json({ error: "Invalid match ID or delivery" });
  if (id.data === "demo") return res.status(409).json({ error: "Manual deliveries are disabled for the continuously running demo match" });
  try {
    const match = await prisma.match.findUnique({ where: { id: id.data }, select: { source: true } });
    if (match?.source === "EXTERNAL") return res.status(409).json({ error: "External match scores cannot be edited" });
    const ball = await simulateDelivery(id.data, undefined, delivery.data);
    return ball ? res.status(201).json({ ball }) : res.status(404).json({ error: "Match not found" });
  } catch (error) { if (error instanceof RangeError) return res.status(400).json({ error: error.message }); return next(error); }
});

adminRouter.get("/users", async (req, res, next) => {
  const role = req.query.role === undefined ? undefined : z.enum(["FAN", "ADMIN"]).safeParse(req.query.role);
  if (role && !role.success) return res.status(400).json({ error: "Invalid role filter" });
  const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100) : "";
  try {
    const users = await prisma.user.findMany({ where: { ...(role?.success ? { role: role.data } : {}), ...(search ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { email: { contains: search, mode: "insensitive" } }] } : {}) }, select: { id: true, name: true, email: true, role: true, createdAt: true, _count: { select: { predictions: true, chatMessages: true } } }, orderBy: { createdAt: "desc" }, take: 200 });
    return res.json({ users });
  } catch (error) { return next(error); }
});
adminRouter.patch("/users/:id/role", async (req, res, next) => {
  const body = z.object({ role: z.enum(["FAN", "ADMIN"]) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "Role must be FAN or ADMIN" });
  if ((req.params.id as string) === (req as typeof req & { user?: { id: string } }).user?.id) return res.status(409).json({ error: "You cannot change your own role" });
  try {
    const user = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "User" WHERE "role" = ${"ADMIN"}::"Role" FOR UPDATE`;
      const target = await tx.user.findUnique({ where: { id: req.params.id as string }, select: { id: true, role: true } });
      if (!target) throw new AdminOperationError(404, "User not found");
      if (target.role === "ADMIN" && body.data.role === "FAN" && await tx.user.count({ where: { role: "ADMIN" } }) <= 1) throw new AdminOperationError(409, "The last administrator cannot be removed");
      return tx.user.update({ where: { id: target.id }, data: { role: body.data.role }, select: { id: true, name: true, email: true, role: true } });
    });
    return res.json({ user });
  } catch (error) { if (error instanceof AdminOperationError) return res.status(error.status).json({ error: error.message }); return next(error); }
});

adminRouter.get("/moderation", async (req, res, next) => {
  const matchId = typeof req.query.matchId === "string" ? req.query.matchId : undefined;
  try {
    const messages = await prisma.chatMessage.findMany({ where: matchId ? { matchId } : {}, include: { user: { select: { name: true, email: true } } }, orderBy: { createdAt: "desc" }, take: 200 });
    return res.json({ messages: messages.map((message) => ({ id: message.id, matchId: message.matchId, name: message.user.name, email: message.user.email, text: message.body, status: "approved", createdAt: message.createdAt })) });
  } catch (error) { return next(error); }
});
adminRouter.delete("/moderation/:id", async (req, res, next) => {
  try { await prisma.chatMessage.delete({ where: { id: req.params.id as string } }); return res.status(204).end(); }
  catch (error) { return next(error); }
});

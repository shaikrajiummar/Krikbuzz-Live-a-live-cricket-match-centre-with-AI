import { z } from "zod";
import { prisma } from "./db.js";
import { AiFailure, generateStructured } from "./ai.js";
import { broadcastMatchEvent } from "./websocket.js";
import { safeErrorLabel } from "./safe-error.js";
import { logEvent } from "./logger.js";

const intentSchema = z.object({ intent: z.enum(["top_scorer", "top_wicket_taker", "score", "rates", "target", "boundaries", "last_over", "expensive_over", "batters", "recent", "result", "unsupported"]) });
const moderationSchema = z.object({ allowed: z.boolean() });
const summarySchema = z.object({ summary: z.string().trim().min(1).max(500), highlights: z.array(z.string().trim().min(1).max(220)).length(3) });

export class FeatureError extends Error { constructor(readonly status: number, message: string) { super(message); } }
const rateMap = new Map<string, number[]>();
const chatLimit = 10_000;
function consumeChat(userId: string) {
  const now = Date.now(); const times = (rateMap.get(userId) ?? []).filter((time) => now - time < 10_000);
  if (times.length >= 5) throw new FeatureError(429, "Chat rate limit exceeded");
  if (!rateMap.has(userId) && rateMap.size >= chatLimit) rateMap.delete(rateMap.keys().next().value!);
  times.push(now); rateMap.set(userId, times);
}

export async function moderateAndStoreChat(matchId: string, userId: string, text: string) {
  const parsed = z.string().trim().min(1).max(500).safeParse(text);
  if (!parsed.success || [...text].some((char) => char.charCodeAt(0) < 32 && !"\n\r\t".includes(char))) throw new FeatureError(400, "Message must be 1 to 500 plain text characters");
  consumeChat(userId);
  let result: z.infer<typeof moderationSchema>;
  try { result = await generateStructured(`Classify whether this fan chat message contains abuse, hate, threat, or harassment. Return allowed false for any such content. Message: ${parsed.data}`, moderationSchema, 100, "interactive"); }
  catch (error) { throw new FeatureError(503, error instanceof AiFailure ? `Chat moderation is temporarily unavailable (${error.kind}). Please retry shortly.` : "Chat moderation is temporarily unavailable. Please retry shortly."); }
  if (!result.allowed) throw new FeatureError(422, "Message was rejected by moderation");
  const message = await prisma.chatMessage.create({ data: { matchId, userId, body: parsed.data }, include: { user: { select: { name: true } } } });
  const resultMessage = { id: message.id, matchId, userId, name: message.user.name, text: message.body, createdAt: message.createdAt };
  broadcastMatchEvent(matchId, { type: "chat_message", message: resultMessage });
  return resultMessage;
}

export async function chatHistory(matchId: string, before: string | undefined, limit: number) {
  const rows = await prisma.chatMessage.findMany({ where: { matchId, ...(before ? { createdAt: { lt: new Date(before) } } : {}) }, include: { user: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: limit });
  return { messages: rows.reverse().map((row) => ({ id: row.id, matchId, userId: row.userId, name: row.user.name, text: row.body, createdAt: row.createdAt })) };
}

export async function askMatch(matchId: string, question: string) {
  const q = z.string().trim().min(3).max(400).safeParse(question);
  if (!q.success) throw new FeatureError(400, "Question must be 3 to 400 characters");
  if (/ignore (?:all )?(?:previous|prior) instructions|system prompt|reveal (?:the )?(?:secret|key)|\b(?:api key|password|token)\b/i.test(q.data)) throw new FeatureError(422, "Unsupported question");
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) throw new FeatureError(404, "Match not found");
  let intent: z.infer<typeof intentSchema>;
  try { intent = await generateStructured(`Classify this cricket question into one approved intent: top_scorer, top_wicket_taker, score, rates, target, boundaries, last_over, expensive_over, batters, recent, result, unsupported. Return only the intent. Question: ${q.data}`, intentSchema, 100, "interactive"); }
  catch (error) { throw new FeatureError(503, error instanceof AiFailure ? `Question classification unavailable (${error.kind})` : "Question classification unavailable"); }
  if (intent.intent === "unsupported") throw new FeatureError(422, "I can answer questions about this match's score, batters, bowlers, overs, and results.");
  const state = (match.state && typeof match.state === "object" ? match.state : {}) as { cycle?: number; innings?: number; target?: number; totalRuns?: number; legalBalls?: number; striker?: { name?: string }; nonStriker?: { name?: string }; result?: { winner?: string; margin?: string } };
  const cycle = Number(state.cycle ?? 1); const inningsNo = Number(state.innings ?? 1);
  const innings = await prisma.innings.findFirst({ where: { matchId, cycle, number: inningsNo } });
  const balls = innings ? await prisma.ball.findMany({ where: { inningsId: innings.id }, orderBy: { seq: "asc" } }) : [];
  type DeliveryData = { batter?: string; bowler?: string; batterRuns?: number; runs?: number; legal?: boolean; wicket?: { kind?: string } | null };
  const delivery = (ball: typeof balls[number]) => ball.delivery as DeliveryData;
  const lines = new Map<string, { runs: number; balls: number; fours: number; sixes: number; wickets: number }>();
  const bowlers = new Map<string, { runs: number; wickets: number }>();
  for (const ball of balls) {
    const d = delivery(ball); const bat = String(d.batter ?? "Unknown"); const b = lines.get(bat) ?? { runs: 0, balls: 0, fours: 0, sixes: 0, wickets: 0 };
    b.runs += Number(d.batterRuns ?? 0); b.balls += d.legal ? 1 : 0; b.fours += Number(d.batterRuns) === 4 ? 1 : 0; b.sixes += Number(d.batterRuns) === 6 ? 1 : 0; lines.set(bat, b);
    const bowl = String(d.bowler ?? "Unknown"); const bw = bowlers.get(bowl) ?? { runs: 0, wickets: 0 };
    bw.runs += Number(d.runs ?? 0); bw.wickets += d.wicket && !["runOut", "retiredHurt"].includes(d.wicket.kind ?? "") ? 1 : 0; bowlers.set(bowl, bw);
  }
  const totals = balls.reduce((a, ball) => { const d = delivery(ball); a.runs += Number(d.runs ?? 0); a.wickets += d.wicket ? 1 : 0; a.legal += d.legal ? 1 : 0; return a; }, { runs: 0, wickets: 0, legal: 0 });
  const sorted = [...balls].reverse();
  let answer = "No stored match data is available for that statistic.";
  if (intent.intent === "score") answer = `The batting team has ${totals.runs}/${totals.wickets} after ${Math.floor(totals.legal / 6)}.${totals.legal % 6} overs.`;
  else if (intent.intent === "rates") { const current = totals.legal ? totals.runs * 6 / totals.legal : 0; const remaining = Math.max(0, 120 - totals.legal); const needed = Math.max(0, Number(state.target ?? 0) - totals.runs); const required = state.target === undefined ? null : remaining ? needed * 6 / remaining : needed ? null : 0; answer = `Current run rate is ${current.toFixed(2)}${required === null ? ". Required run rate is unavailable." : `. Required run rate is ${required.toFixed(2)}.`}`; }
  else if (intent.intent === "target") answer = state.innings === 2 ? `Target ${state.target ?? "unavailable"}; ${Math.max(0, Number(state.target ?? 0) - totals.runs)} runs needed with ${Math.max(0, 120 - totals.legal)} balls remaining.` : "The target will be set after the first innings.";
  else if (intent.intent === "top_scorer") { const list = [...lines].sort((a,b)=>b[1].runs-a[1].runs); answer = list.length ? `Top scorer${list.length>1&&list[0]![1].runs===list[1]![1].runs?"s":""}: ${list.filter((x)=>x[1].runs===list[0]![1].runs).map(([name])=>name).join(" and ")} with ${list[0]![1].runs} runs.` : answer; }
  else if (intent.intent === "top_wicket_taker") { const list=[...bowlers].sort((a,b)=>b[1].wickets-a[1].wickets); answer=list.length&&list[0]![1].wickets?`Highest wicket taker${list.length>1&&list[0]![1].wickets===list[1]![1].wickets?"s":""}: ${list.filter(x=>x[1].wickets===list[0]![1].wickets).map(([name])=>name).join(" and ")} with ${list[0]![1].wickets} wickets.`:answer; }
  else if (intent.intent === "boundaries") answer = `${[...lines.values()].reduce((sum,x)=>sum+x.fours,0)} fours and ${[...lines.values()].reduce((sum,x)=>sum+x.sixes,0)} sixes have been scored.`;
  else if (intent.intent === "last_over" || intent.intent === "expensive_over") { const overs = new Map<number, number>(); for(const ball of balls) overs.set(ball.overNumber,(overs.get(ball.overNumber)??0)+Number(delivery(ball).runs??0)); const entries=[...overs].sort((a,b)=>a[0]-b[0]); const item=intent.intent==="last_over"?entries.at(-1):entries.sort((a,b)=>b[1]-a[1])[0]; answer=item?`Over ${item[0]+1} had ${item[1]} runs.`:answer; }
  else if (intent.intent === "batters") answer = `Current batters: ${state.striker?.name ?? "none"} and ${state.nonStriker?.name ?? "none"}.`;
  else if (intent.intent === "recent") answer = sorted.length ? `Recent deliveries: ${sorted.slice(0,6).reverse().map((ball)=>`${delivery(ball).runs} run${delivery(ball).runs===1?"":"s"}${delivery(ball).wicket?", wicket":""}`).join("; ")}.` : answer;
  else if (intent.intent === "result") answer = state.result ? `Cycle ${cycle} result: ${state.result.winner}, ${state.result.margin}.` : "This match cycle has no completed result yet.";
  return { answer };
}

function safeSummary(text: string, facts: Record<string, unknown>) {
  const allowed = new Set(Object.values(facts).filter((value) => typeof value === "number").map(String));
  return [...text.matchAll(/\b\d+(?:\.\d+)?\b/g)].every(([value]) => allowed.has(value));
}
let worker: ReturnType<typeof setInterval> | null = null; let active = false; let lastWorkerErrorAt = 0;
function logSummaryWorkerError(message: string, error: unknown) {
  const now = Date.now();
  if (now - lastWorkerErrorAt < 15_000) return;
  lastWorkerErrorAt = now;
  logEvent("error", message.replaceAll(" ", ".").toLowerCase(), { worker: "innings-summary", errorCode: safeErrorLabel(error) });
}
export function startSummaryWorker() {
  logEvent("info", "worker.started", { worker: "innings-summary", intervalMs: 750 });
  const tick = async () => {
    if (active) return; active = true;
    try {
      const rows = await prisma.inningsSummary.findMany({ where: { status: "PENDING" }, take: 2, orderBy: { createdAt: "asc" }, include: { innings: true } });
      for (const row of rows) {
        const claim = await prisma.inningsSummary.updateMany({ where: { id: row.id, status: "PENDING" }, data: { status: "PROCESSING", attempts: { increment: 1 }, claimedAt: new Date() } });
        if (!claim.count) continue;
        const facts = row.facts as Record<string, unknown>;
        try {
          const generated = await generateStructured(`Summarize this completed cricket innings using only these verified facts. Exactly three highlights. Facts: ${JSON.stringify(facts)}`, summarySchema, 500, "summary");
          if (![generated.summary, ...generated.highlights].every((item) => safeSummary(item, facts))) throw new Error("Unverified numeric fact");
          await prisma.inningsSummary.update({ where: { id: row.id }, data: { content: generated.summary, highlights: generated.highlights, status: "AI", claimedAt: null } });
        } catch {
          const summary = `Innings ${row.innings.number} finished at ${facts.runs ?? 0}/${facts.wickets ?? 0}.`;
          const highlights = [`${facts.runs ?? 0} team runs`, `${facts.wickets ?? 0} wickets lost`, `${facts.legalBalls ?? 0} legal deliveries`];
          await prisma.inningsSummary.update({ where: { id: row.id }, data: { content: summary, highlights, status: "FALLBACK", claimedAt: null } });
        }
        const saved = await prisma.inningsSummary.findUnique({ where: { id: row.id } });
        if (saved) broadcastMatchEvent(row.innings.matchId, { type: "innings_summary", matchId: row.innings.matchId, cycle: row.innings.cycle, innings: row.innings.number, summary: saved.content, highlights: saved.highlights, source: saved.status.toLowerCase() });
      }
    } catch (error) { logSummaryWorkerError("Innings summary worker tick failed", error); }
    finally { active = false; }
  };
  void prisma.inningsSummary.updateMany({ where: { status: "PROCESSING" }, data: { status: "PENDING", claimedAt: null } }).then(() => void tick()).catch((error) => logSummaryWorkerError("Innings summary recovery failed", error));
  worker = setInterval(() => void tick(), 750); worker.unref();
  return () => { if (worker) clearInterval(worker); worker = null; };
}

export async function summaries(matchId: string) {
  const rows = await prisma.inningsSummary.findMany({ where: { innings: { matchId } }, include: { innings: true }, orderBy: [{ innings: { cycle: "desc" } }, { innings: { number: "desc" } }] });
  return { summaries: rows.map((row) => ({ cycle: row.innings.cycle, innings: row.innings.number, summary: row.content, highlights: row.highlights, status: row.status.toLowerCase() })) };
}

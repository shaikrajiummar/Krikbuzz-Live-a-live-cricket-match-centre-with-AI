import { randomUUID } from "node:crypto";
import type { Prisma } from "./generated/prisma/client.js";
import { prisma } from "./db.js";
import { applyDelivery, applyDeliveryDetailed, initialInnings, nextCycleState, scoreView, teamsFromJson, type DeliveryInput, type InningsState, type MatchTeams } from "./scoring.js";
import { lockAndSettleOver, currentPredictionWindow, getLeaderboard } from "./predictions.js";
import { broadcastBall, broadcastMatchEvent } from "./websocket.js";
import { safeErrorLabel } from "./safe-error.js";
import { logEvent } from "./logger.js";

export interface CommittedBall {
  seq: number;
  matchId: string;
  innings: number;
  cycle: number;
  over: string;
  delivery: Record<string, unknown>;
  score: ReturnType<typeof scoreView>;
  createdAt: Date;
  commentary?: string | null;
  commentarySource?: "ai" | "fallback";
}

const india = ["Rohit Sharma", "Yashasvi Jaiswal", "Virat Kohli", "Suryakumar Yadav", "Hardik Pandya", "Rishabh Pant", "Ravindra Jadeja", "Axar Patel", "Kuldeep Yadav", "Jasprit Bumrah", "Arshdeep Singh"];
const australia = ["Mitchell Marsh", "Travis Head", "Josh Inglis", "Glenn Maxwell", "Marcus Stoinis", "Tim David", "Matthew Wade", "Pat Cummins", "Mitchell Starc", "Adam Zampa", "Josh Hazlewood"];
export async function ensureDemoMatch() {
  await prisma.match.upsert({
    where: { id: "demo" }, update: {},
    create: { id: "demo", format: "T20", status: "SCHEDULED", sequence: 0, teams: { home: { code: "IND", name: "India", players: india }, away: { code: "AUS", name: "Australia", players: australia } } },
  });
}

export function chooseDelivery(state: InningsState, random: () => number = Math.random): DeliveryInput {
  const roll = random();
  if (roll < 0.035) return { kind: "wide", batterRuns: 0, extraRuns: random() < 0.2 ? 1 : 0 };
  if (roll < 0.055) return { kind: "noBall", batterRuns: random() < 0.45 ? 1 : random() < 0.5 ? 4 : 0, extraRuns: 0 };
  if (roll < 0.075) return { kind: "bye", batterRuns: 0, extraRuns: 1 };
  if (roll < 0.095) return { kind: "legBye", batterRuns: 0, extraRuns: 1 };
  if (roll < 0.13) return { kind: "ball", batterRuns: 0, extraRuns: 0, wicket: { kind: "bowled", batter: state.striker ?? undefined } };
  const outcome = random();
  const batterRuns = outcome < 0.33 ? 0 : outcome < 0.68 ? 1 : outcome < 0.81 ? 2 : outcome < 0.84 ? 3 : outcome < 0.94 ? 4 : 6;
  return { kind: "ball", batterRuns, extraRuns: 0 };
}

export function recoverState(raw: unknown): InningsState | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Partial<InningsState>;
  if ((value.innings !== 1 && value.innings !== 2) || typeof value.cycle !== "number" || typeof value.totalRuns !== "number" || typeof value.legalBalls !== "number") return null;
  if (value.battingTeam !== "IND" && value.battingTeam !== "AUS") return null;
  return value as InningsState;
}

function deliveryJson(input: DeliveryInput, before: InningsState, teams: MatchTeams) {
  const striker = before.striker;
  const legal = input.kind !== "wide" && input.kind !== "noBall";
  const extraTotal = input.kind === "wide" || input.kind === "noBall" ? 1 + input.extraRuns : input.extraRuns;
  const runs = input.batterRuns + extraTotal;
  const extras = {
    wides: input.kind === "wide" ? extraTotal : 0,
    noBalls: input.kind === "noBall" ? extraTotal : 0,
    byes: input.kind === "bye" ? extraTotal : 0,
    legByes: input.kind === "legBye" ? extraTotal : 0,
  };
  return { kind: input.kind, batter: striker, bowler: before.bowler, batterRuns: input.batterRuns, extraRuns: input.extraRuns, runs, extras, legal, wicket: input.wicket ?? null, battingTeam: before.battingTeam, battingName: teams[before.battingTeam].name };
}

export async function simulateDelivery(matchId = "demo", scheduledOwner?: string, forcedDelivery?: DeliveryInput): Promise<CommittedBall | null> {
  const committed = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Match" WHERE "id" = ${matchId} FOR UPDATE`;
    const match = await tx.match.findUnique({ where: { id: matchId } });
    if (!match) return null;
    const now = new Date();
    if (scheduledOwner && match.simulatorOwner !== scheduledOwner && match.simulatorLeaseUntil && match.simulatorLeaseUntil > now) return null;

    const teams = teamsFromJson(match.teams);
    let state = recoverState(match.state);
    let sequence = match.sequence;
    if (!state) {
      const history = await tx.ball.findMany({ where: { matchId }, orderBy: { seq: "asc" }, select: { seq: true, delivery: true, score: true, legal: true, batterRuns: true, extras: true, wicket: true } });
      state = initialInnings(teams);
      for (const item of history) {
        const saved = recoverState((item.score as { state?: unknown } | null)?.state);
        if (saved) state = saved;
        else {
          if (state.result) state = initialInnings(teams, state.cycle + 1);
          const stored = item.delivery as { kind?: DeliveryInput["kind"]; batterRuns?: number; extraRuns?: number; wicket?: DeliveryInput["wicket"] };
          const extras = item.extras as { wides?: number; noBalls?: number; byes?: number; legByes?: number };
          const input: DeliveryInput = stored.kind ? stored as DeliveryInput : extras.wides ? { kind: "wide", batterRuns: 0, extraRuns: Math.max(0, extras.wides - 1) } : extras.noBalls ? { kind: "noBall", batterRuns: item.batterRuns, extraRuns: Math.max(0, extras.noBalls - 1), ...(item.wicket ? { wicket: item.wicket as DeliveryInput["wicket"] } : {}) } : extras.byes ? { kind: "bye", batterRuns: 0, extraRuns: extras.byes, ...(item.wicket ? { wicket: item.wicket as DeliveryInput["wicket"] } : {}) } : extras.legByes ? { kind: "legBye", batterRuns: 0, extraRuns: extras.legByes, ...(item.wicket ? { wicket: item.wicket as DeliveryInput["wicket"] } : {}) } : { kind: "ball", batterRuns: item.batterRuns, extraRuns: 0, ...(item.wicket ? { wicket: item.wicket as DeliveryInput["wicket"] } : {}) };
          state = applyDelivery(state, input, teams);
        }
        sequence = Math.max(sequence, item.seq);
      }
    }
    state = nextCycleState(state, teams);

    const input = forcedDelivery ?? chooseDelivery(state);
    const before = state;
    const applied = applyDeliveryDetailed(before, input, teams);
    const next = applied.state;
    const deliveryScore = scoreView(applied.snapshot);
    const seq = sequence + 1;
    const inning = await tx.innings.upsert({
      where: { matchId_cycle_number: { matchId, cycle: before.cycle, number: before.innings } },
      update: {},
      create: { matchId, cycle: before.cycle, number: before.innings, battingTeam: before.battingTeam },
    });
    const delivery = deliveryJson(input, before, teams);
    const priorInOver = await tx.ball.findFirst({ where: { inningsId: inning.id, overNumber: Math.floor(before.legalBalls / 6) }, select: { id: true } });
    const row = await tx.ball.create({
      data: {
        matchId, inningsId: inning.id, seq, overNumber: Math.floor(before.legalBalls / 6),
        ballInOver: (before.legalBalls % 6) + 1,
        legal: input.kind !== "wide" && input.kind !== "noBall", batterRuns: input.batterRuns,
        extras: delivery.extras as Prisma.InputJsonValue,
        ...(input.wicket ? { wicket: input.wicket as Prisma.InputJsonValue } : {}),
        commentary: `${delivery.battingName}: ${delivery.runs} run${delivery.runs === 1 ? "" : "s"}${input.wicket ? `, ${input.wicket.kind}` : ""}`,
        commentaryStatus: "PENDING",
        delivery: delivery as Prisma.InputJsonValue,
        score: { ...deliveryScore, state: next } as unknown as Prisma.InputJsonValue,
      },
    });
    const lease = scheduledOwner ? { simulatorOwner: scheduledOwner, simulatorLeaseUntil: new Date(now.getTime() + 8_000) } : {};
    await tx.match.update({ where: { id: matchId }, data: { sequence: seq, state: next as unknown as Prisma.InputJsonValue, status: next.result ? "COMPLETED" : "LIVE", ...lease } });
    const overNumber = Math.floor(before.legalBalls / 6) + 1;
    const predictionChanges = await lockAndSettleOver(tx, {
      matchId, inningsId: inning.id, cycle: before.cycle, innings: before.innings, over: overNumber,
      complete: applied.snapshot.legalBalls > before.legalBalls && applied.snapshot.legalBalls % 6 === 0,
      inningsEnded: next.innings !== before.innings || Boolean(next.result),
    });
    const windowChanged = (!priorInOver && before.legalBalls % 6 === 0) || next.innings !== before.innings || Boolean(next.result);
    if ((next.innings !== before.innings || Boolean(next.result)) && (applied.snapshot.legalBalls > 0)) {
      await tx.inningsSummary.upsert({
        where: { inningsId: inning.id }, update: {},
        create: { inningsId: inning.id, content: "", highlights: [], status: "PENDING", facts: { runs: applied.snapshot.totalRuns, wickets: applied.snapshot.wickets, legalBalls: applied.snapshot.legalBalls, overs: `${Math.floor(applied.snapshot.legalBalls / 6)}.${applied.snapshot.legalBalls % 6}`, cycle: before.cycle, innings: before.innings, battingTeam: before.battingTeam } as Prisma.InputJsonValue },
      });
    }
    return { ball: { seq, matchId, innings: before.innings, cycle: before.cycle, over: `${Math.floor(before.legalBalls / 6)}.${before.legalBalls % 6}`, delivery: delivery as unknown as Record<string, unknown>, score: deliveryScore, createdAt: row.createdAt, commentary: row.commentary, commentarySource: "fallback" as const }, predictionChanges, windowChanged };
  }, { maxWait: 10_000, timeout: 30_000 });
  if (!committed) return null;
  broadcastBall(committed.ball);
  // Commentary is queued by the persistent worker after the ball has been committed and broadcast.
  if (committed.predictionChanges.locked) broadcastMatchEvent(matchId, { type: "prediction_locked", matchId, cycle: committed.ball.cycle, innings: committed.ball.innings, over: Number(committed.ball.over.split(".")[0]) + 1 });
  try {
    if (committed.windowChanged) {
      const window = await currentPredictionWindow(matchId);
      broadcastMatchEvent(matchId, { type: "prediction_window_open", matchId, ...window });
    }
    if (committed.predictionChanges.complete) broadcastMatchEvent(matchId, { type: "leaderboard", ...await getLeaderboard(matchId) });
  } catch (error) { logEvent("error", "prediction.state_refresh.failed", { matchId, errorCode: safeErrorLabel(error) }); }
  return committed.ball;
}

export function startDemoSimulator() {
  let active = false;
  let stopped = false;
  const owner = randomUUID();
  logEvent("info", "worker.started", { worker: "demo-simulator", matchId: "demo", intervalMs: 2_000 });
  void ensureDemoMatch().catch((error) => logEvent("error", "demo_match.initialize.failed", { errorCode: safeErrorLabel(error) }));
  const timer = setInterval(() => {
    if (active || stopped) return;
    active = true;
    void simulateDelivery("demo", owner).catch((error) => logEvent("error", "demo_simulator.tick.failed", { errorCode: safeErrorLabel(error) })).finally(() => { active = false; });
  }, 2_000);
  timer.unref();
  return () => { stopped = true; clearInterval(timer); };
}

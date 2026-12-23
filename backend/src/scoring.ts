export const OVERS_PER_INNINGS = 20;
export const BALLS_PER_INNINGS = OVERS_PER_INNINGS * 6;
export type TeamCode = "IND" | "AUS";
export type WicketKind = "bowled" | "caught" | "lbw" | "stumped" | "runOut" | "hitWicket";
export type DeliveryKind = "ball" | "wide" | "noBall" | "bye" | "legBye";

export interface MatchTeams {
  IND: { name: string; players: string[] };
  AUS: { name: string; players: string[] };
}
export interface DeliveryInput {
  kind: DeliveryKind;
  batterRuns: number;
  extraRuns: number;
  wicket?: { kind: WicketKind; batter?: string };
}
export interface BatterLine { runs: number; balls: number; fours: number; sixes: number }
export interface BowlerLine { runs: number; balls: number; wickets: number }
export interface InningsState {
  cycle: number;
  innings: 1 | 2;
  battingTeam: TeamCode;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  target: number | null;
  striker: string | null;
  nonStriker: string | null;
  bowler: string;
  batters: Record<string, BatterLine>;
  bowlers: Record<string, BowlerLine>;
  extras: { wides: number; noBalls: number; byes: number; legByes: number };
  result: { winner: TeamCode | "TIE"; margin: string } | null;
}

export function teamsFromJson(value: unknown): MatchTeams {
  const root = value as Record<string, unknown>;
  const home = root.home as { name?: unknown; code?: unknown; players?: unknown } | undefined;
  const away = root.away as { name?: unknown; code?: unknown; players?: unknown } | undefined;
  if (home?.code !== "IND" || away?.code !== "AUS" || !Array.isArray(home.players) || !Array.isArray(away.players)) {
    throw new Error("Demo match must contain India and Australia player lists");
  }
  if (home.players.length !== 11 || away.players.length !== 11 || [...home.players, ...away.players].some((p) => typeof p !== "string")) {
    throw new Error("Demo match requires 11 players per team");
  }
  return { IND: { name: String(home.name ?? "India"), players: home.players as string[] }, AUS: { name: String(away.name ?? "Australia"), players: away.players as string[] } };
}

export function initialInnings(teams: MatchTeams, cycle = 1, innings: 1 | 2 = 1, target: number | null = null): InningsState {
  const battingTeam: TeamCode = innings === 1 ? "IND" : "AUS";
  const fieldingTeam: TeamCode = battingTeam === "IND" ? "AUS" : "IND";
  return {
    cycle, innings, battingTeam, totalRuns: 0, wickets: 0, legalBalls: 0, target,
    striker: teams[battingTeam].players[0]!, nonStriker: teams[battingTeam].players[1]!,
    bowler: teams[fieldingTeam].players[0]!,
    batters: { [teams[battingTeam].players[0]!]: { runs: 0, balls: 0, fours: 0, sixes: 0 }, [teams[battingTeam].players[1]!]: { runs: 0, balls: 0, fours: 0, sixes: 0 } },
    bowlers: { [teams[fieldingTeam].players[0]!]: { runs: 0, balls: 0, wickets: 0 } },
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 }, result: null,
  };
}

export function nextCycleState(state: InningsState, teams: MatchTeams): InningsState {
  return state.result ? initialInnings(teams, state.cycle + 1) : state;
}

function validateDelivery(d: DeliveryInput): boolean {
  if (!Number.isInteger(d.batterRuns) || d.batterRuns < 0 || d.batterRuns > 6 || !Number.isInteger(d.extraRuns) || d.extraRuns < 0 || d.extraRuns > 5) throw new RangeError("Invalid run values");
  if ((d.kind === "bye" || d.kind === "legBye") && (d.batterRuns !== 0 || d.extraRuns < 1)) throw new RangeError("Byes and leg-byes must be non-zero extras");
  if (d.kind === "ball" && d.extraRuns !== 0) throw new RangeError("Unexpected extras for delivery kind");
  if (d.kind === "wide" && d.batterRuns !== 0) throw new RangeError("Runs off a wide are extras");
  if (d.wicket) {
    const allowed = d.kind === "ball" || (d.kind === "wide" && ["stumped", "runOut"].includes(d.wicket.kind)) || ((d.kind === "noBall" || d.kind === "bye" || d.kind === "legBye") && d.wicket.kind === "runOut");
    if (!allowed) throw new RangeError("Wicket kind is not legal for this delivery");
    if (d.wicket.kind !== "runOut" && d.batterRuns !== 0) throw new RangeError("A non-run-out dismissal cannot include batter runs");
  }
  return d.kind !== "wide" && d.kind !== "noBall";
}

function swapStrike(state: InningsState) {
  [state.striker, state.nonStriker] = [state.nonStriker, state.striker];
}

export function applyDeliveryDetailed(current: InningsState, delivery: DeliveryInput, teams: MatchTeams): { state: InningsState; snapshot: InningsState } {
  if (current.result) throw new Error("Match cycle is complete");
  const legal = validateDelivery(delivery);
  const state: InningsState = structuredClone(current);
  const striker = state.striker;
  const bowler = state.bowler;
  if (!striker) throw new Error("No batter available");
  const batter = state.batters[striker] ?? { runs: 0, balls: 0, fours: 0, sixes: 0 };
  const bowl = state.bowlers[bowler] ?? { runs: 0, balls: 0, wickets: 0 };
  let extras = 0;
  let completedRuns = delivery.batterRuns;
  if (delivery.kind === "wide") { extras = 1 + delivery.extraRuns; state.extras.wides += extras; completedRuns = delivery.extraRuns; }
  if (delivery.kind === "noBall") { extras = 1 + delivery.extraRuns; state.extras.noBalls += extras; completedRuns = delivery.batterRuns + delivery.extraRuns; }
  if (delivery.kind === "bye") { extras = delivery.extraRuns; state.extras.byes += extras; completedRuns = extras; }
  if (delivery.kind === "legBye") { extras = delivery.extraRuns; state.extras.legByes += extras; completedRuns = extras; }
  state.totalRuns += delivery.batterRuns + extras;
  batter.runs += delivery.batterRuns;
  if (delivery.kind !== "wide") batter.balls += 1;
  if (delivery.batterRuns === 4) batter.fours += 1;
  if (delivery.batterRuns === 6) batter.sixes += 1;
  state.batters[striker] = batter;
  bowl.runs += delivery.batterRuns + (delivery.kind === "wide" || delivery.kind === "noBall" ? extras : 0);
  if (legal) { state.legalBalls += 1; bowl.balls += 1; }
  if (delivery.wicket) {
    state.wickets += 1;
    if (delivery.wicket.kind !== "runOut") bowl.wickets += 1;
  }
  state.bowlers[bowler] = bowl;
  if (completedRuns % 2 === 1) swapStrike(state);

  if (delivery.wicket && state.wickets < 10) {
    const out = delivery.wicket.batter ?? striker;
    if (out !== state.striker && out !== state.nonStriker) throw new RangeError("Dismissed batter is not at the crease");
    const incoming = teams[state.battingTeam].players.find((player) => !state.batters[player]);
    if (out === state.striker) state.striker = incoming ?? null;
    else state.nonStriker = incoming ?? null;
    if (incoming) state.batters[incoming] = { runs: 0, balls: 0, fours: 0, sixes: 0 };
  }

  const inningsOver = state.wickets >= 10 || state.legalBalls >= BALLS_PER_INNINGS;
  const chaseWon = state.innings === 2 && state.target !== null && state.totalRuns >= state.target;
  if (state.innings === 1 && inningsOver) {
    return { state: initialInnings(teams, state.cycle, 2, state.totalRuns + 1), snapshot: state };
  }
  if (state.innings === 2 && (inningsOver || chaseWon)) {
    const winner = state.totalRuns >= (state.target ?? Infinity) ? "AUS" : state.totalRuns === (state.target ?? 0) - 1 ? "TIE" : "IND";
    state.result = { winner, margin: winner === "AUS" ? `${10 - state.wickets} wickets` : winner === "IND" ? `${(state.target ?? state.totalRuns + 1) - 1 - state.totalRuns} runs` : "tie" };
    return { state, snapshot: structuredClone(state) };
  }
  if (legal && state.legalBalls % 6 === 0) {
    swapStrike(state);
    const fieldingTeam: TeamCode = state.battingTeam === "IND" ? "AUS" : "IND";
    const bowlers = teams[fieldingTeam].players;
    const nextIndex = (Math.floor(state.legalBalls / 6) + state.cycle - 1) % bowlers.length;
    state.bowler = bowlers[nextIndex]!;
    state.bowlers[state.bowler] ??= { runs: 0, balls: 0, wickets: 0 };
  }
  return { state, snapshot: structuredClone(state) };
}

export function applyDelivery(current: InningsState, delivery: DeliveryInput, teams: MatchTeams): InningsState {
  return applyDeliveryDetailed(current, delivery, teams).state;
}

export function scoreView(state: InningsState) {
  const remainingBalls = Math.max(0, BALLS_PER_INNINGS - state.legalBalls);
  const requiredRuns = state.target === null ? null : Math.max(0, state.target - state.totalRuns);
  const rate = (runs: number, balls: number) => balls ? Number((runs * 6 / balls).toFixed(2)) : 0;
  const over = `${Math.floor(state.legalBalls / 6)}.${state.legalBalls % 6}`;
  return {
    cycle: state.cycle, innings: state.innings, battingTeam: state.battingTeam,
    runs: state.totalRuns, wickets: state.wickets, legalBalls: state.legalBalls, overs: over,
    currentRunRate: rate(state.totalRuns, state.legalBalls), target: state.target,
    remainingBalls, requiredRuns, requiredRunRate: requiredRuns === null || requiredRuns === 0 ? 0 : rate(requiredRuns, remainingBalls),
    striker: state.striker ? { name: state.striker, ...state.batters[state.striker] } : null,
    nonStriker: state.nonStriker ? { name: state.nonStriker, ...state.batters[state.nonStriker] } : null,
    bowler: { name: state.bowler, ...state.bowlers[state.bowler] }, extras: state.extras, result: state.result,
  };
}

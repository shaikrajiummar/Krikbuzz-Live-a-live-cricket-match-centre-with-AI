export function externalScoreView(value: unknown) {
  const data = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const home = typeof data.homeScore === "string" ? data.homeScore : "—";
  const away = typeof data.awayScore === "string" ? data.awayScore : "—";
  const statusText = String(data.statusText ?? "");
  const battingSide = /\(away\)/i.test(statusText) ? "away" : /\(home\)/i.test(statusText) ? "home" : home !== "—" ? "home" : "away";
  const current = battingSide === "away" ? away : home;
  const parsed = current.match(/(\d+)\s*\/\s*(\d+)?(?:\s*\((\d+(?:\.\d+)?)\s*ov\))?/i);
  const runs = parsed ? Number(parsed[1]) : 0;
  const wickets = parsed?.[2] ? Number(parsed[2]) : 0;
  const homeInnings = Array.isArray(data.homeInnings) ? data.homeInnings : [];
  const awayInnings = Array.isArray(data.awayInnings) ? data.awayInnings : [];
  const currentInnings = battingSide === "away" ? awayInnings.at(-1) : homeInnings.at(-1);
  const currentInningsData = currentInnings && typeof currentInnings === "object" ? currentInnings as Record<string, unknown> : {};
  const rawOvers = parsed?.[3] ?? (typeof currentInningsData.overs === "string" || typeof currentInningsData.overs === "number" ? String(currentInningsData.overs) : "0.0");
  const overs = rawOvers.includes(".") ? rawOvers : `${rawOvers}.0`;
  const [wholeOvers = "0", ballsText = "0"] = overs.split(".");
  const legalBalls = Number(wholeOvers) * 6 + Number(ballsText);
  return {
    cycle: 1, innings: homeInnings.length + awayInnings.length || 1, battingTeam: battingSide.toUpperCase(),
    runs, wickets, legalBalls, overs, currentRunRate: legalBalls ? runs / (legalBalls / 6) : 0,
    target: null, remainingBalls: 0, requiredRuns: null, requiredRunRate: 0,
    striker: null, nonStriker: null, bowler: { name: "—", runs: 0, balls: 0, wickets: 0 },
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 }, result: null,
    imported: { home, away, statusText, competition: String(data.competition ?? "Cricket") },
  };
}

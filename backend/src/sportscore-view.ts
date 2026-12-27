export function externalScoreView(value: unknown) {
  const data = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const home = typeof data.homeScore === "string" ? data.homeScore : "—";
  const away = typeof data.awayScore === "string" ? data.awayScore : "—";
  const current = home !== "—" ? home : away;
  const parsed = current.match(/(\d+)\s*\/\s*(\d+)?(?:\s*\((\d+(?:\.\d+)?)\s*ov\))?/i);
  const runs = parsed ? Number(parsed[1]) : 0;
  const wickets = parsed?.[2] ? Number(parsed[2]) : 0;
  const overs = parsed?.[3] ?? "0.0";
  const [wholeOvers = "0", ballsText = "0"] = overs.split(".");
  const legalBalls = Number(wholeOvers) * 6 + Number(ballsText);
  const homeInnings = Array.isArray(data.homeInnings) ? data.homeInnings : [];
  const awayInnings = Array.isArray(data.awayInnings) ? data.awayInnings : [];
  return {
    cycle: 1, innings: homeInnings.length + awayInnings.length || 1, battingTeam: "IND",
    runs, wickets, legalBalls, overs, currentRunRate: legalBalls ? runs / (legalBalls / 6) : 0,
    target: null, remainingBalls: 0, requiredRuns: null, requiredRunRate: 0,
    striker: null, nonStriker: null, bowler: { name: "—", runs: 0, balls: 0, wickets: 0 },
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 }, result: null,
    imported: { home, away, statusText: String(data.statusText ?? ""), competition: String(data.competition ?? "Cricket") },
  };
}

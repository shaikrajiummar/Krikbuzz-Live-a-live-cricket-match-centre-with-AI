type Row = Record<string, unknown>;
const asRows = (value: unknown): Row[] => Array.isArray(value) ? value.filter((row): row is Row => Boolean(row) && typeof row === "object") : [];
const numeric = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;

export function externalScorecards(external: Record<string, unknown>, teams: Record<string, unknown>) {
  const innings = asRows(external.scorecard);
  const homeInnings = asRows(external.homeInnings);
  const awayInnings = asRows(external.awayInnings);
  const teamName = (side: "home" | "away") => {
    const team = teams[side] && typeof teams[side] === "object" ? teams[side] as Row : {};
    return typeof team.name === "string" ? team.name : side === "home" ? "Home" : "Away";
  };
  let homeIndex = 0;
  let awayIndex = 0;
  return innings.map((inning, index) => {
    const side = index % 2 === 0 ? "home" : "away";
    const sideInnings = side === "home" ? homeInnings : awayInnings;
    const sideIndex = side === "home" ? homeIndex++ : awayIndex++;
    const providerInnings = sideInnings[sideIndex] ?? {};
    const oversText = providerInnings.overs == null ? "0.0" : String(providerInnings.overs);
    const [wholeOvers = "0", ballPart = "0"] = oversText.split(".");
    const legalBalls = numeric(wholeOvers) * 6 + numeric(ballPart);
    const batters = asRows(inning.batting).map(row => ({
      name: String(row.name ?? "Unknown"), runs: numeric(row.runs), balls: numeric(row.balls), fours: numeric(row.fours), sixes: numeric(row.sixes),
      strikeRate: row.sr == null ? null : String(row.sr), dismissal: typeof row.dismissal === "string" ? row.dismissal : null, out: Boolean(row.out),
    }));
    const bowlers = asRows(inning.bowling).map(row => {
      const [overs = "0", balls = "0"] = String(row.overs ?? "0").split(".");
      return { name: String(row.name ?? "Unknown"), runs: numeric(row.runs), balls: numeric(overs) * 6 + numeric(balls), wickets: numeric(row.wickets), economy: row.econ == null ? null : String(row.econ) };
    });
    return {
      cycle: 1, innings: index + 1, battingTeam: teamName(side), runs: numeric(inning.batting_runs ?? providerInnings.runs),
      wickets: numeric(providerInnings.wickets) || batters.filter(row => row.out).length, legalBalls,
      overs: oversText, extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 }, batters, bowlers,
    };
  });
}

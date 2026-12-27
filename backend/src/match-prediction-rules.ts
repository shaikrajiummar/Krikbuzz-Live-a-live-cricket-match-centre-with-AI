export type CricketFormat = "T20" | "ODI" | "Test";
export type MatchOutcome = "HOME_WIN" | "AWAY_WIN" | "DRAW" | "TIE";

const ranges: Record<CricketFormat, readonly string[]> = {
  T20: ["0-119", "120-149", "150-179", "180-209", "210+"],
  ODI: ["0-199", "200-249", "250-299", "300-349", "350+"],
  Test: ["0-199", "200-299", "300-399", "400-499", "500+"],
};

export function cricketFormat(value: string): CricketFormat | null {
  const normalized = value.toLowerCase();
  if (/\btest\b/.test(normalized)) return "Test";
  if (/\bodi\b|one.day|50.over/.test(normalized)) return "ODI";
  if (/\bt20\b|twenty20/.test(normalized)) return "T20";
  return null;
}

export function inningsTotalBuckets(format: string): readonly string[] | null {
  const resolved = cricketFormat(format);
  return resolved ? ranges[resolved] : null;
}

export function inningsTotalPoints(format: string, selection: string, runs: number) {
  const buckets = inningsTotalBuckets(format);
  if (!buckets || !Number.isInteger(runs) || runs < 0) return null;
  const predicted = buckets.indexOf(selection);
  const actual = buckets.findIndex((bucket) => {
    const [minText, maxText] = bucket.split("-");
    const min = bucket.endsWith("+") ? Number(bucket.slice(0, -1)) : Number(minText);
    const max = bucket.endsWith("+") ? Infinity : Number(maxText);
    return runs >= min && runs <= max;
  });
  if (predicted < 0 || actual < 0) return null;
  const distance = Math.abs(predicted - actual);
  return { points: distance === 0 ? 10 : distance === 1 ? 3 : 0, correct: distance === 0, actualBucket: buckets[actual] };
}

export function confirmedMatchOutcome(input: { status: string; statusText: string; result: string | null; winner: string | null; home: string; away: string }): MatchOutcome | "VOID" | null {
  const text = `${input.status} ${input.statusText} ${input.result ?? ""} ${input.winner ?? ""}`.toLowerCase();
  if (/abandon|cancel|no result|washed out|called off/.test(text)) return "VOID";
  if (input.status !== "COMPLETED") return null;
  if (/\bdrawn\b|\bdraw\b/.test(text)) return "DRAW";
  if (/\btied\b|\btie\b/.test(text)) return "TIE";
  const winner = (input.winner ?? "").toLowerCase();
  if (winner === "home" || winner === input.home.toLowerCase() || text.includes(`${input.home.toLowerCase()} won`)) return "HOME_WIN";
  if (winner === "away" || winner === input.away.toLowerCase() || text.includes(`${input.away.toLowerCase()} won`)) return "AWAY_WIN";
  return null;
}

export function firstInningsIsConfirmed(external: Record<string, unknown>, matchStatus: string) {
  const cards = Array.isArray(external.scorecard) ? external.scorecard : [];
  const statusText = String(external.statusText ?? "").toLowerCase();
  return cards.length >= 2 || matchStatus === "COMPLETED" || /^innings break$/.test(statusText);
}

export function predictionCutoff(scheduledAt: Date | null) {
  return scheduledAt ? new Date(scheduledAt.getTime() - 5 * 60_000) : null;
}

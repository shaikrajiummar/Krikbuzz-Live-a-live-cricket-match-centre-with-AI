import { describe, expect, it } from "vitest";
import { confirmedMatchOutcome, firstInningsIsConfirmed, inningsTotalBuckets, inningsTotalPoints, predictionCutoff } from "./match-prediction-rules.js";

describe("external match prediction rules", () => {
  it("uses format-specific first-innings ranges and adjacent scoring", () => {
    expect(inningsTotalBuckets("T20 Series")).toEqual(["0-119", "120-149", "150-179", "180-209", "210+"]);
    expect(inningsTotalBuckets("ODI")).toEqual(["0-199", "200-249", "250-299", "300-349", "350+"]);
    expect(inningsTotalBuckets("Test Series")).toEqual(["0-199", "200-299", "300-399", "400-499", "500+"]);
    expect(inningsTotalBuckets("Cricket")).toBeNull();
    expect(inningsTotalPoints("T20", "150-179", 160)).toMatchObject({ points: 10, correct: true, actualBucket: "150-179" });
    expect(inningsTotalPoints("T20", "120-149", 160)).toMatchObject({ points: 3, correct: false });
    expect(inningsTotalPoints("T20", "0-119", 160)).toMatchObject({ points: 0, correct: false });
  });

  it("scores every first-innings bucket pairing and its lower boundary for each format", () => {
    const formats = [
      ["T20", ["0-119", "120-149", "150-179", "180-209", "210+"], [0, 120, 150, 180, 210]],
      ["ODI", ["0-199", "200-249", "250-299", "300-349", "350+"], [0, 200, 250, 300, 350]],
      ["Test", ["0-199", "200-299", "300-399", "400-499", "500+"], [0, 200, 300, 400, 500]],
    ] as const;
    for (const [format, buckets, boundaryRuns] of formats) {
      for (let predicted = 0; predicted < buckets.length; predicted++) {
        for (let actual = 0; actual < buckets.length; actual++) {
          const result = inningsTotalPoints(format, buckets[predicted]!, boundaryRuns[actual]!);
          const distance = Math.abs(predicted - actual);
          expect(result).toMatchObject({ points: distance === 0 ? 10 : distance === 1 ? 3 : 0, correct: distance === 0 });
        }
      }
    }
  });

  it("recognizes confirmed outcomes and void results", () => {
    const base = { status: "COMPLETED", statusText: "Finished", result: "Australia won by 4 wickets", winner: "home", home: "Australia", away: "New Zealand" };
    expect(confirmedMatchOutcome(base)).toBe("HOME_WIN");
    expect(confirmedMatchOutcome({ ...base, winner: "away", result: "New Zealand won" })).toBe("AWAY_WIN");
    expect(confirmedMatchOutcome({ ...base, result: "Match drawn", winner: "" })).toBe("DRAW");
    expect(confirmedMatchOutcome({ ...base, result: "Match tied", winner: "" })).toBe("TIE");
    expect(confirmedMatchOutcome({ ...base, status: "COMPLETED", statusText: "Abandoned", result: null, winner: "" })).toBe("VOID");
    expect(confirmedMatchOutcome({ ...base, status: "COMPLETED", statusText: "Cancelled", result: null, winner: "" })).toBe("VOID");
    expect(confirmedMatchOutcome({ ...base, status: "LIVE", result: null, winner: "" })).toBeNull();
  });

  it("requires evidence that innings one ended and closes before scheduled play", () => {
    expect(firstInningsIsConfirmed({ scorecard: [{ batting_runs: 200 }] }, "LIVE")).toBe(false);
    expect(firstInningsIsConfirmed({ scorecard: [{ batting_runs: 200 }, { batting_runs: 10 }] }, "LIVE")).toBe(true);
    expect(firstInningsIsConfirmed({ scorecard: [{ batting_runs: 200 }], statusText: "Innings break" }, "LIVE")).toBe(true);
    const start = new Date("2026-12-27T12:00:00.000Z");
    expect(predictionCutoff(start)?.toISOString()).toBe("2026-12-27T11:55:00.000Z");
    expect(predictionCutoff(null)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { externalScorecards } from "./external-scorecard.js";
import { externalScoreView } from "./sportscore-view.js";
import { mergeExternalSnapshot } from "./sportscore-snapshot.js";

describe("SportScore external match data", () => {
  const external = {
    homeScore: "228/10", awayScore: "86/2", statusText: "1st innings (away)", competition: "Test Series",
    homeInnings: [{ runs: 228, wickets: 10, overs: "75.4" }],
    awayInnings: [{ runs: 86, wickets: 2, overs: "37.1" }],
    scorecard: [
      { batting_runs: 228, batting: [{ name: "A Batter", runs: 48, balls: 68, fours: 5, sixes: 0, out: true }], bowling: [{ name: "A Bowler", overs: 17, runs: 60, wickets: 2 }] },
      { batting_runs: 86, batting: [{ name: "NZ Batter", runs: 35, balls: 62, fours: 4, sixes: 0, out: false }], bowling: [{ name: "AU Bowler", overs: 8.2, runs: 24, wickets: 1 }] },
    ],
  };

  it("uses the live batting side and provider overs for score display", () => {
    const score = externalScoreView(external);
    expect(score).toMatchObject({ battingTeam: "AWAY", runs: 86, wickets: 2, overs: "37.1", legalBalls: 223 });
  });

  it("maps real batting and bowling rows for every available innings", () => {
    const scorecards = externalScorecards(external, { home: { name: "Australia" }, away: { name: "New Zealand" } });
    expect(scorecards).toHaveLength(2);
    expect(scorecards[0]).toMatchObject({ battingTeam: "Australia", runs: 228, wickets: 10, overs: "75.4", legalBalls: 454 });
    expect(scorecards[1]).toMatchObject({ battingTeam: "New Zealand", runs: 86, wickets: 2, overs: "37.1", legalBalls: 223 });
    expect(scorecards[1]?.batters[0]).toMatchObject({ name: "NZ Batter", runs: 35, balls: 62, fours: 4 });
    expect(scorecards[1]?.bowlers[0]).toMatchObject({ name: "AU Bowler", runs: 24, balls: 50, wickets: 1 });
  });

  it("keeps detailed scorecards when the lighter live-list response omits them", () => {
    const detailed = [{ inning: 1, batting: [{ name: "Batter" }] }];
    const prior = { scorecard: detailed, scorecardSyncedAt: "2026-12-27T00:00:00.000Z", aiSnapshotUpdate: { summary: "saved" } };
    const next = mergeExternalSnapshot({ scorecard: [], scorecardSyncedAt: null }, prior, new Date("2026-12-27T01:00:00.000Z"));
    expect(next.scorecard).toEqual(detailed);
    expect(next.scorecardSyncedAt).toBe(prior.scorecardSyncedAt);
    expect(next.aiSnapshotUpdate).toEqual(prior.aiSnapshotUpdate);
  });
});

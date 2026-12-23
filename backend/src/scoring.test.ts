import { describe, expect, it } from "vitest";
import { applyDelivery, applyDeliveryDetailed, initialInnings, nextCycleState, scoreView, type MatchTeams } from "./scoring.js";

const teams: MatchTeams = {
  IND: { name: "India", players: Array.from({ length: 11 }, (_, i) => `India ${i + 1}`) },
  AUS: { name: "Australia", players: Array.from({ length: 11 }, (_, i) => `Australia ${i + 1}`) },
};

describe("T20 scoring", () => {
  it("counts batter runs, boundaries, legal balls and wides/no-balls correctly", () => {
    let state = initialInnings(teams);
    state = applyDelivery(state, { kind: "ball", batterRuns: 4, extraRuns: 0 }, teams);
    expect(state.totalRuns).toBe(4);
    expect(state.batters["India 1"]).toMatchObject({ runs: 4, balls: 1, fours: 1 });
    state = applyDelivery(state, { kind: "wide", batterRuns: 0, extraRuns: 1 }, teams);
    expect(state.totalRuns).toBe(6);
    expect(state.legalBalls).toBe(1);
    expect(state.extras.wides).toBe(2);
    state = applyDelivery(state, { kind: "noBall", batterRuns: 1, extraRuns: 0 }, teams);
    expect(state.totalRuns).toBe(8);
    expect(state.legalBalls).toBe(1);
    expect(state.extras.noBalls).toBe(1);
    expect(scoreView(state).currentRunRate).toBe(48);
  });

  it("scores byes and leg-byes as extras and rotates on completed runs", () => {
    let state = initialInnings(teams);
    state = applyDelivery(state, { kind: "bye", batterRuns: 0, extraRuns: 3 }, teams);
    expect(state.totalRuns).toBe(3);
    expect(state.extras.byes).toBe(3);
    expect(state.striker).toBe("India 2");
    state = applyDelivery(state, { kind: "legBye", batterRuns: 0, extraRuns: 1 }, teams);
    expect(state.extras.legByes).toBe(1);
    expect(state.striker).toBe("India 1");
  });

  it("replaces a dismissed batter and credits bowler wickets except run-outs", () => {
    const initial = initialInnings(teams);
    const caught = applyDelivery(initial, { kind: "ball", batterRuns: 0, extraRuns: 0, wicket: { kind: "caught" } }, teams);
    expect(caught.wickets).toBe(1);
    expect(caught.striker).toBe("India 3");
    expect(caught.bowlers["Australia 1"]?.wickets).toBe(1);
    const runOut = applyDelivery(initial, { kind: "ball", batterRuns: 0, extraRuns: 0, wicket: { kind: "runOut" } }, teams);
    expect(runOut.bowlers["Australia 1"]?.wickets).toBe(0);
  });

  it("changes ends and bowler at the end of a six legal-ball over", () => {
    const state = initialInnings(teams);
    state.legalBalls = 5;
    const next = applyDelivery(state, { kind: "ball", batterRuns: 1, extraRuns: 0 }, teams);
    expect(next.legalBalls).toBe(6);
    expect(next.striker).toBe("India 1");
    expect(next.bowler).not.toBe("Australia 1");
  });

  it("transitions after 20 overs even when the batting side is not all out", () => {
    const state = initialInnings(teams);
    state.legalBalls = 119; state.totalRuns = 12;
    const next = applyDelivery(state, { kind: "ball", batterRuns: 1, extraRuns: 0 }, teams);
    expect(next).toMatchObject({ innings: 2, target: 14, legalBalls: 0 });
  });

  it("starts the chase after 20 overs/all out, preserves the first-innings snapshot, and completes a successful chase", () => {
    const state = initialInnings(teams);
    state.legalBalls = 119; state.wickets = 9; state.totalRuns = 7;
    const transition = applyDeliveryDetailed(state, { kind: "ball", batterRuns: 0, extraRuns: 0, wicket: { kind: "bowled" } }, teams);
    expect(transition.state).toMatchObject({ innings: 2, target: 8, legalBalls: 0 });
    expect(scoreView(transition.snapshot)).toMatchObject({ innings: 1, runs: 7, wickets: 10, overs: "20.0" });
    let chase = applyDelivery(transition.state, { kind: "ball", batterRuns: 4, extraRuns: 0 }, teams);
    chase = applyDelivery(chase, { kind: "ball", batterRuns: 4, extraRuns: 0 }, teams);
    expect(chase.result).toMatchObject({ winner: "AUS", margin: "10 wickets" });
    expect(nextCycleState(chase, teams)).toMatchObject({ cycle: 2, innings: 1, battingTeam: "IND", target: null, legalBalls: 0 });
  });

  it("computes a required run rate from the chase target and remaining legal balls", () => {
    const chase = initialInnings(teams, 1, 2, 101);
    chase.totalRuns = 20; chase.legalBalls = 30;
    expect(scoreView(chase)).toMatchObject({ requiredRuns: 81, remainingBalls: 90, requiredRunRate: 5.4 });
  });

  it("rejects impossible extras and never counts an illegal ball as legal", () => {
    expect(() => applyDelivery(initialInnings(teams), { kind: "wide", batterRuns: 1, extraRuns: 0 }, teams)).toThrow();
    expect(() => applyDelivery(initialInnings(teams), { kind: "bye", batterRuns: 1, extraRuns: 1 }, teams)).toThrow();
    const next = applyDelivery(initialInnings(teams), { kind: "wide", batterRuns: 0, extraRuns: 0 }, teams);
    expect(next.legalBalls).toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import { externalSnapshotSignature, shouldQueueExternalSnapshotUpdate } from "./external-snapshot-facts.js";

describe("external score update identity", () => {
  it("changes when verified scores, innings details, result, or status changes", () => {
    const base = { status: "live", statusText: "2nd innings (away)", homeScore: "228/10", awayScore: "90/2", result: null, scorecard: [{ inning: 2, batting_runs: 90 }] };
    const signature = externalSnapshotSignature(base, { home: "Australia", away: "New Zealand" });
    expect(externalSnapshotSignature({ ...base, awayScore: "91/2" }, { home: "Australia", away: "New Zealand" })).not.toBe(signature);
    expect(externalSnapshotSignature({ ...base, statusText: "Innings break" }, { home: "Australia", away: "New Zealand" })).not.toBe(signature);
    expect(externalSnapshotSignature({ ...base, scorecard: [{ inning: 2, batting_runs: 91 }] }, { home: "Australia", away: "New Zealand" })).not.toBe(signature);
    expect(externalSnapshotSignature({ ...base, scorecardSyncedAt: "later" }, { home: "Australia", away: "New Zealand" })).toBe(signature);
  });

  it("uses the first import as baseline and queues only changed or stale updates", () => {
    expect(shouldQueueExternalSnapshotUpdate(null, "first-snapshot")).toBe(false);
    expect(shouldQueueExternalSnapshotUpdate("same", "same")).toBe(false);
    expect(shouldQueueExternalSnapshotUpdate("before", "after")).toBe(true);
    expect(shouldQueueExternalSnapshotUpdate("same", "same", "older-generated-update")).toBe(true);
  });
});

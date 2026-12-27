// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import MatchCentre from "./MatchCentre";

const matchId = "sportscore-ui-test";
const score = { cycle: 1, innings: 1, battingTeam: "IND", runs: 157, wickets: 9, legalBalls: 0, overs: "0.0", currentRunRate: 0, target: null, remainingBalls: 0, requiredRuns: null, requiredRunRate: 0, striker: null, nonStriker: null, bowler: { name: "—", runs: 0, balls: 0, wickets: 0 }, extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 }, result: null, imported: { home: "157/9", away: "0/0", statusText: "Innings break", competition: "Women’s T20" } };
class FakeSocket {
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { queueMicrotask(() => this.onopen?.(new Event("open"))); }
  close() { this.onclose?.(); }
}

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ""; });

describe("imported match centre rendering", () => {
  it("shows the provider score and sections after loading imported match data", async () => {
    vi.stubGlobal("WebSocket", FakeSocket);
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const body = url.endsWith(`/matches/${matchId}`)
        ? { match: { id: matchId, source: "EXTERNAL", format: "Cricket", status: "LIVE", sequence: 0, teams: { home: { name: "South Africa Women" }, away: { name: "India Women" } }, stale: false, lastSyncedAt: new Date().toISOString() }, score, deliveryCoverage: false }
        : url.includes("/scorecard") ? { scorecards: [{ cycle: 1, innings: 1, battingTeam: "South Africa Women", runs: 157, wickets: 9, overs: "20.0", extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 }, batters: [{ name: "Tazmin Brits", runs: 51, balls: 38, fours: 6, sixes: 2, strikeRate: "134.21", dismissal: "c Example b Example", out: true }], bowlers: [{ name: "Renuka Singh", runs: 23, balls: 24, wickets: 2, economy: "5.75" }] }] }
        : url.includes("/balls") ? { balls: [] }
        : url.includes("/leaderboard") ? { leaderboard: [] }
        : url.includes("/chat") ? { messages: [] }
        : { summaries: [] };
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    }));
    const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
    await act(async () => { root.render(<MemoryRouter><MatchCentre matchId={matchId} user={null} logout={() => undefined}/></MemoryRouter>); await new Promise(resolve => setTimeout(resolve, 20)); });
    expect(host.textContent).toContain("South Africa Women");
    expect(host.textContent).toContain("157/9");
    expect(host.textContent).toContain("Tazmin Brits");
    expect(host.textContent).toContain("134.21");
    expect(host.textContent).toContain("Renuka Singh");
    expect(host.textContent).toContain("ECON");
    expect(host.textContent).toContain("Validated delivery-by-delivery data is unavailable");
    for (const section of ["Overview", "Scorecard", "Commentary", "Predictions", "Leaderboard", "Fan Chat", "Ask the Match"]) expect(host.textContent).toContain(section);
    expect(host.textContent).toContain("Predictions are paused");
    expect(host.textContent).toContain("Leaderboard points require completed");
    expect(host.textContent).toContain("Powered by SportScore");
    await act(async () => root.unmount());
  });
});

import jwt from "jsonwebtoken";
import { afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { app } from "./app.js";
import { prisma } from "./db.js";
import { simulateDelivery } from "./simulator.js";
import { reconcileExternalPredictions } from "./predictions.js";

const token = (userId: string, role: string) => jwt.sign({ sub: userId, role }, process.env.JWT_SECRET!);
let fixtureUserIds: string[] = [];
afterEach(async () => { await prisma.user.deleteMany({ where: { id: { in: fixtureUserIds } } }); fixtureUserIds = []; });

describe("live match REST contracts on isolated PostgreSQL", () => {
  it("returns demo match, ordered ball replay, and scorecard", async () => {
    const match = await request(app).get("/api/matches/demo");
    expect(match.status).toBe(200);
    expect(match.body.match.id).toBe("demo");
    expect(match.body.score).toHaveProperty("currentRunRate");
    const list = await request(app).get("/api/matches");
    expect(list.status).toBe(200);
    expect(list.body.matches.some((item: { id: string }) => item.id === "demo")).toBe(false);
    const balls = await request(app).get("/api/matches/demo/balls?since=0");
    expect(balls.status).toBe(200);
    expect(balls.body.balls.every((ball: { matchId: string }) => ball.matchId === "demo")).toBe(true);
    expect(balls.body.balls.map((ball: { seq: number }) => ball.seq)).toEqual([...balls.body.balls.map((ball: { seq: number }) => ball.seq)].sort((a: number, b: number) => a - b));
    expect((await request(app).get("/api/matches/demo/scorecard")).status).toBe(200);
    expect((await request(app).get("/api/matches/demo/balls?since=-1")).status).toBe(400);
    expect((await request(app).get("/api/matches/demo/balls?since=abc")).status).toBe(400);
    expect((await request(app).get("/api/matches/missing")).status).toBe(404);
  });

  it("allows only an admin to simulate a persisted delivery", async () => {
    const fan = await prisma.user.create({ data: { email: `${randomUUID()}@test.example`, name: "Simulator fan", passwordHash: "test-only", role: "FAN" } });
    const admin = await prisma.user.create({ data: { email: `${randomUUID()}@test.example`, name: "Simulator admin", passwordHash: "test-only", role: "ADMIN" } });
    fixtureUserIds.push(fan.id, admin.id);
    const before = await prisma.match.findUniqueOrThrow({ where: { id: "demo" } });
    expect((await request(app).post("/api/matches/demo/simulate")).status).toBe(401);
    expect((await request(app).post("/api/matches/demo/simulate").set("Authorization", `Bearer ${token(fan.id, "FAN")}`)).status).toBe(403);
    const response = await request(app).post("/api/matches/demo/simulate").set("Authorization", `Bearer ${token(admin.id, "ADMIN")}`);
    expect(response.status).toBe(201);
    expect(response.body.ball.seq).toBe(before.sequence + 1);
    const restarted = await simulateDelivery("demo");
    expect(restarted?.seq).toBe(response.body.ball.seq + 1);
    const scheduled = await simulateDelivery("demo", "phase2-test-owner-a");
    const overlapping = await simulateDelivery("demo", "phase2-test-owner-b");
    expect(scheduled?.seq).toBe(restarted!.seq + 1);
    expect(overlapping).toBeNull();
    const after = await prisma.match.findUniqueOrThrow({ where: { id: "demo" } });
    expect(after.sequence).toBe(scheduled!.seq);
    expect(after.state).not.toBeNull();
  }, 40_000);

  it("serves persisted external score snapshots without manufacturing delivery rows", async () => {
    const id = `sportscore-test-${randomUUID()}`;
    const fan = await prisma.user.create({ data: { email: `${randomUUID()}@test.example`, name: "Snapshot fan", passwordHash: "test-only", role: "FAN" } });
    fixtureUserIds.push(fan.id);
    await prisma.match.create({ data: { id, format: "Cricket", status: "LIVE", source: "EXTERNAL", externalProvider: "SPORTSCORE", externalId: id, teams: { home: { name: "Example Home" }, away: { name: "Example Away" } }, lastSyncedAt: new Date(), externalScore: { homeScore: "81/2 (9.4 ov)", awayScore: "—", statusText: "Live", competition: "Test cup", homeInnings: [], awayInnings: [], scorecard: [{ inning: 1, batting_runs: 81, batting_balls: 58, batting: [{ name: "Example Batter", runs: 44, balls: 31, fours: 5, sixes: 1, out: false }], bowling: [{ name: "Example Bowler", overs: 9.4, runs: 81, wickets: 2 }] }], ballCoverage: false } } });
    try {
      const detail = await request(app).get(`/api/matches/${id}`);
      expect(detail.status).toBe(200);
      expect(detail.body).toMatchObject({ match: { source: "EXTERNAL" }, deliveryCoverage: false, score: { imported: { home: "81/2 (9.4 ov)" }, runs: 81, wickets: 2 } });
      expect(detail.body.deliveryCoverageReason).toContain("validated delivery stream");
      expect((await request(app).get(`/api/matches/${id}/balls?since=0`)).body.balls).toEqual([]);
      const predictionStatus = await request(app).get(`/api/matches/${id}/predictions`).set("Authorization", `Bearer ${token(fan.id, "FAN")}`);
      expect(predictionStatus.body).toMatchObject({ available: false, window: { open: false }, history: [] });
      expect((await request(app).post(`/api/matches/${id}/predictions`).set("Authorization", `Bearer ${token(fan.id, "FAN")}`).send({ innings: 1, over: 1, bucket: "0-5" })).status).toBe(409);
      expect((await request(app).get(`/api/matches/${id}/scorecard`)).body.scorecards).toMatchObject([{ battingTeam: "Example Home", runs: 81, batters: [{ name: "Example Batter", runs: 44, balls: 31 }], bowlers: [{ name: "Example Bowler", runs: 81, wickets: 2 }] }]);
      expect((await request(app).post(`/api/matches/${id}/simulate`).set("Authorization", `Bearer ${token("not-used", "ADMIN")}`)).status).toBe(401);
    } finally { await prisma.match.delete({ where: { id } }); }
  });

  it("accepts pre-match outcome and innings predictions once, then settles from confirmed SportScore results", async () => {
    const id = `sportscore-prediction-${randomUUID()}`;
    const fan = await prisma.user.create({ data: { email: `${randomUUID()}@test.example`, name: "Prediction fan", passwordHash: "test-only", role: "FAN" } });
    fixtureUserIds.push(fan.id);
    await prisma.match.create({ data: { id, format: "T20", status: "SCHEDULED", source: "EXTERNAL", externalProvider: "SPORTSCORE", externalId: id, scheduledAt: new Date(Date.now() + 60 * 60_000), teams: { home: { name: "Australia" }, away: { name: "New Zealand" } }, externalScore: { status: "scheduled", statusText: "Scheduled", homeScore: "—", awayScore: "—", result: null, winner: null, scorecard: [], homeInnings: [], awayInnings: [] } } });
    try {
      const markets = await request(app).get(`/api/matches/${id}/predictions/markets`);
      expect(markets.body.markets.matchWinner.open).toBe(true);
      expect(markets.body.markets.firstInningsTotal.buckets).toEqual(["0-119", "120-149", "150-179", "180-209", "210+"]);
      const auth = `Bearer ${token(fan.id, "FAN")}`;
      const winner = await Promise.all([1, 2].map(() => request(app).post(`/api/matches/${id}/predictions/winner`).set("Authorization", auth).send({ selection: "HOME_WIN" })));
      expect(winner.map(response => response.status).sort()).toEqual([201, 409]);
      expect((await request(app).post(`/api/matches/${id}/predictions/first-innings-total`).set("Authorization", auth).send({ bucket: "150-179" })).status).toBe(201);
      expect((await request(app).post(`/api/matches/${id}/predictions/first-innings-total`).set("Authorization", auth).send({ bucket: "150-179" })).status).toBe(409);
      await prisma.match.update({ where: { id }, data: { status: "COMPLETED", externalScore: { status: "finished", statusText: "Finished", homeScore: "160/7", awayScore: "100/10", result: "Australia won by 60 runs", winner: "home", scorecard: [{ inning: 1, batting_runs: 160 }, { inning: 2, batting_runs: 100 }] } } });
      await reconcileExternalPredictions(id);
      await reconcileExternalPredictions(id);
      const personal = await request(app).get(`/api/matches/${id}/predictions`).set("Authorization", auth);
      expect(personal.body.history).toHaveLength(2);
      expect(personal.body.history.every((prediction: { status: string; points: number }) => prediction.status === "SETTLED" && prediction.points === 10)).toBe(true);
      expect((await request(app).get(`/api/matches/${id}/leaderboard`)).body.leaderboard).toMatchObject([{ name: "Prediction fan", totalPoints: 20, totalSettledPredictions: 2, correctPredictions: 2 }]);
    } finally { await prisma.match.delete({ where: { id } }); }
  }, 30_000);

  it("voids pre-match predictions when SportScore confirms an abandoned match", async () => {
    const id = `sportscore-abandoned-${randomUUID()}`;
    const fan = await prisma.user.create({ data: { email: `${randomUUID()}@test.example`, name: "Abandoned fan", passwordHash: "test-only", role: "FAN" } });
    fixtureUserIds.push(fan.id);
    await prisma.match.create({ data: { id, format: "ODI", status: "SCHEDULED", source: "EXTERNAL", externalProvider: "SPORTSCORE", externalId: id, scheduledAt: new Date(Date.now() + 60 * 60_000), teams: { home: { name: "Home" }, away: { name: "Away" } }, externalScore: { status: "scheduled", statusText: "Scheduled", scorecard: [] } } });
    try {
      const auth = `Bearer ${token(fan.id, "FAN")}`;
      expect((await request(app).post(`/api/matches/${id}/predictions/winner`).set("Authorization", auth).send({ selection: "DRAW" })).status).toBe(400);
      expect((await request(app).post(`/api/matches/${id}/predictions/winner`).set("Authorization", auth).send({ selection: "HOME_WIN" })).status).toBe(201);
      await prisma.match.update({ where: { id }, data: { status: "COMPLETED", externalScore: { status: "abandoned", statusText: "Abandoned", result: null, winner: null, scorecard: [] } } });
      await reconcileExternalPredictions(id);
      const personal = await request(app).get(`/api/matches/${id}/predictions`).set("Authorization", auth);
      expect(personal.body.history[0]).toMatchObject({ status: "VOID", points: 0 });
    } finally { await prisma.match.delete({ where: { id } }); }
  }, 30_000);

  it("keeps postponed match markets closed until SportScore confirms a new start", async () => {
    const id = `sportscore-postponed-${randomUUID()}`;
    await prisma.match.create({ data: { id, format: "ODI", status: "SCHEDULED", source: "EXTERNAL", externalProvider: "SPORTSCORE", externalId: id, scheduledAt: new Date(Date.now() + 60 * 60_000), teams: { home: { name: "Home" }, away: { name: "Away" } }, externalScore: { status: "postponed", statusText: "Postponed", scorecard: [] } } });
    try {
      const markets = (await request(app).get(`/api/matches/${id}/predictions/markets`)).body.markets;
      expect(markets.matchWinner).toMatchObject({ open: false });
      expect(markets.matchWinner.reason).toContain("postponed");
      expect(markets.firstInningsTotal.open).toBe(false);
    } finally { await prisma.match.delete({ where: { id } }); }
  });
});

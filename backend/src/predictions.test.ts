import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "./app.js";
import { prisma } from "./db.js";
import { initialInnings, type DeliveryInput, type InningsState } from "./scoring.js";
import { predictionPoints } from "./predictions.js";
import { simulateDelivery } from "./simulator.js";

const teams = { home: { code: "IND", name: "India", players: Array.from({ length: 11 }, (_, i) => `India ${i + 1}`) }, away: { code: "AUS", name: "Australia", players: Array.from({ length: 11 }, (_, i) => `Australia ${i + 1}`) } };
const createdMatches: string[] = [];
const createdUsers: string[] = [];
const secret = process.env.JWT_SECRET ?? "isolated-test-jwt-secret";
function token(userId: string, role = "FAN") { return jwt.sign({ sub: userId, role }, secret); }

async function fixture(options: { state?: InningsState; cycle?: number; users?: string[] } = {}) {
  const id = `test-phase3-${randomUUID()}`; createdMatches.push(id);
  const cycle = options.cycle ?? options.state?.cycle ?? 1;
  const state = options.state ?? initialInnings({ IND: { name: "India", players: teams.home.players }, AUS: { name: "Australia", players: teams.away.players } }, cycle);
  await prisma.match.create({ data: { id, format: "T20", status: "LIVE", sequence: 0, teams, state: state as unknown as object } });
  if (options.users) for (const name of options.users) await createFan(name);
  return { id, state };
}

async function createFan(name = `Fan ${randomUUID()}`) {
  const email = `${randomUUID()}@test.example`;
  const user = await prisma.user.create({ data: { email, passwordHash: "test-only", name } });
  createdUsers.push(user.id);
  return user;
}

function submit(matchId: string, userId: string, body: unknown) {
  return request(app).post(`/api/matches/${matchId}/predictions`).set("Authorization", `Bearer ${token(userId)}`).send(body);
}

afterEach(async () => {
  for (const id of createdMatches.splice(0)) await prisma.match.deleteMany({ where: { id } });
  for (const id of createdUsers.splice(0)) await prisma.user.deleteMany({ where: { id } });
});

describe("prediction bucket scoring", () => {
  it("scores all nine prediction and actual bucket combinations", () => {
    const actual = [0, 6, 11];
    const expected = [[10, 3, 0], [3, 10, 3], [0, 3, 10]];
    const buckets = ["0-5", "6-10", "11+"];
    for (let prediction = 0; prediction < 3; prediction++) for (let result = 0; result < 3; result++) {
      expect(predictionPoints(buckets[prediction]!, actual[result]!).points).toBe(expected[prediction]![result]);
    }
  });
});

describe("fan prediction API and settlement", () => {
  it("validates auth, input, innings, over and duplicate predictions", async () => {
    const match = await fixture(); const fan = await createFan();
    expect((await request(app).post(`/api/matches/${match.id}/predictions`).send({ innings: 1, over: 1, bucket: "0-5" })).status).toBe(401);
    expect((await request(app).post(`/api/matches/${match.id}/predictions`).set("Authorization", `Bearer ${token(fan.id, "ADMIN")}`).send({ innings: 1, over: 1, bucket: "0-5" })).status).toBe(403);
    expect((await request(app).get(`/api/matches/${match.id}/predictions`)).status).toBe(401);
    expect((await submit(match.id, fan.id, { innings: 1, over: 21, bucket: "0-5" })).status).toBe(400);
    expect((await submit(match.id, fan.id, { innings: 3, over: 1, bucket: "0-5" })).status).toBe(400);
    expect((await submit(match.id, fan.id, { innings: 1, over: 1, bucket: "bad" })).status).toBe(400);
    expect((await submit(match.id, fan.id, { innings: 2, over: 1, bucket: "0-5" })).status).toBe(409);
    const first = await submit(match.id, fan.id, { innings: 1, over: 1, bucket: "0-5" });
    expect(first.status).toBe(201);
    expect(first.body.prediction).toMatchObject({ bucket: "0-5", status: "OPEN", overNumber: 1 });
    expect((await submit(match.id, fan.id, { innings: 1, over: 1, bucket: "6-10" })).status).toBe(409);
  });

  it("allows one concurrent submission and rejects the racing duplicate", async () => {
    const match = await fixture(); const fan = await createFan();
    const responses = await Promise.all([
      submit(match.id, fan.id, { innings: 1, over: 1, bucket: "0-5" }),
      submit(match.id, fan.id, { innings: 1, over: 1, bucket: "11+" }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
  });

  it("serializes submission against the over's first delivery", async () => {
    const match = await fixture(); const fan = await createFan();
    const [response] = await Promise.all([
      submit(match.id, fan.id, { innings: 1, over: 1, bucket: "0-5" }),
      simulateDelivery(match.id, undefined, { kind: "wide", batterRuns: 0, extraRuns: 0 }),
    ]);
    expect([201, 409]).toContain(response.status);
    const prediction = await prisma.prediction.findFirst({ where: { userId: fan.id, innings: { matchId: match.id } } });
    if (response.status === 201) expect(prediction?.status).toBe("LOCKED");
    else expect(prediction).toBeNull();
  });

  it("locks on a wide before a legal ball and moves the window to the next over", async () => {
    const match = await fixture(); const fan = await createFan();
    await submit(match.id, fan.id, { innings: 1, over: 1, bucket: "0-5" });
    await simulateDelivery(match.id, undefined, { kind: "wide", batterRuns: 0, extraRuns: 0 });
    const stored = await prisma.prediction.findFirstOrThrow({ where: { userId: fan.id, innings: { matchId: match.id } } });
    expect(stored.status).toBe("LOCKED");
    expect((await submit(match.id, fan.id, { innings: 1, over: 1, bucket: "0-5" })).status).toBe(409);
    const mine = await request(app).get(`/api/matches/${match.id}/predictions`).set("Authorization", `Bearer ${token(fan.id)}`);
    expect(mine.body.window).toMatchObject({ cycle: 1, innings: 1, over: 2, open: true });
  });

  it("locks on a no-ball even though legal balls remain unchanged", async () => {
    const match = await fixture(); const fan = await createFan();
    await submit(match.id, fan.id, { innings: 1, over: 1, bucket: "11+" });
    await simulateDelivery(match.id, undefined, { kind: "noBall", batterRuns: 1, extraRuns: 0 });
    expect((await prisma.prediction.findFirstOrThrow({ where: { userId: fan.id, innings: { matchId: match.id } } })).status).toBe("LOCKED");
  });

  it("includes extras in over runs and settles once after six legal balls", async () => {
    const match = await fixture(); const fan = await createFan();
    await submit(match.id, fan.id, { innings: 1, over: 1, bucket: "6-10" });
    await simulateDelivery(match.id, undefined, { kind: "wide", batterRuns: 0, extraRuns: 2 });
    const one: DeliveryInput = { kind: "ball", batterRuns: 1, extraRuns: 0 };
    for (let i = 0; i < 5; i++) await simulateDelivery(match.id, undefined, one);
    const beforeLast = await prisma.prediction.findFirstOrThrow({ where: { userId: fan.id, innings: { matchId: match.id } } });
    expect(beforeLast.status).toBe("LOCKED");
    await simulateDelivery(match.id, undefined, one);
    const settled = await prisma.prediction.findFirstOrThrow({ where: { userId: fan.id, innings: { matchId: match.id } } });
    expect(settled).toMatchObject({ status: "SETTLED", overRuns: 9, correct: true, points: 10 });
    const settledAt = settled.settledAt;
    await simulateDelivery(match.id, undefined, one);
    const again = await prisma.prediction.findUniqueOrThrow({ where: { id: settled.id } });
    expect(again.settledAt).toEqual(settledAt);
    expect(again.points).toBe(10);
  });

  it("voids a locked incomplete over at innings termination", async () => {
    const match = await fixture(); const fan = await createFan();
    const endState = { ...match.state, wickets: 9 };
    await prisma.match.update({ where: { id: match.id }, data: { state: endState as unknown as object } });
    await submit(match.id, fan.id, { innings: 1, over: 1, bucket: "0-5" });
    await simulateDelivery(match.id, undefined, { kind: "ball", batterRuns: 0, extraRuns: 0, wicket: { kind: "bowled", batter: endState.striker ?? undefined } });
    const prediction = await prisma.prediction.findFirstOrThrow({ where: { userId: fan.id, innings: { matchId: match.id } } });
    expect(prediction.status).toBe("VOID");
  });

  it("keeps cycle leaderboards separate and resolves ties by name", async () => {
    const match = await fixture({ cycle: 2 });
    const ann = await createFan("Ann"); const bob = await createFan("Bob");
    for (const [fan, cycle] of [[ann, 2], [bob, 2], [ann, 1]] as const) {
      const inning = await prisma.innings.upsert({
        where: { matchId_cycle_number: { matchId: match.id, cycle, number: 1 } },
        update: {}, create: { matchId: match.id, cycle, number: 1, battingTeam: "IND" },
      });
      await prisma.prediction.create({ data: { userId: fan.id, inningsId: inning.id, overNumber: 1, bucket: "ZERO_TO_FIVE", status: "SETTLED", overRuns: 2, correct: true, points: 10 } });
    }
    const response = await request(app).get(`/api/matches/${match.id}/leaderboard`);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ cycle: 2, leaderboard: [
      { rank: 1, name: "Ann", totalPoints: 10, totalSettledPredictions: 1, correctPredictions: 1 },
      { rank: 2, name: "Bob", totalPoints: 10, totalSettledPredictions: 1, correctPredictions: 1 },
    ] });
    const mine = await request(app).get(`/api/matches/${match.id}/predictions`).set("Authorization", `Bearer ${token(bob.id)}`);
    expect(mine.body.currentUserRank).toBe(2);
  });
});

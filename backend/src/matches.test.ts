import jwt from "jsonwebtoken";
import { afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { app } from "./app.js";
import { prisma } from "./db.js";
import { simulateDelivery } from "./simulator.js";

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
    expect(list.body.matches.some((item: { id: string }) => item.id === "demo")).toBe(true);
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
});

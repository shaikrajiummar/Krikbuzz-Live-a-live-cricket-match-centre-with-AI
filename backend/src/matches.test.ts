import jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "./app.js";
import { prisma } from "./db.js";
import { simulateDelivery } from "./simulator.js";

const databaseAvailable = Boolean(process.env.DATABASE_URL);
const adminToken = () => jwt.sign({ sub: "phase2-test-admin", role: "ADMIN" }, process.env.JWT_SECRET!);
const fanToken = () => jwt.sign({ sub: "phase2-test-fan", role: "FAN" }, process.env.JWT_SECRET!);

describe.skipIf(!databaseAvailable)("live match REST contracts on PostgreSQL", () => {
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
    const before = await prisma.match.findUniqueOrThrow({ where: { id: "demo" } });
    expect((await request(app).post("/api/matches/demo/simulate")).status).toBe(401);
    expect((await request(app).post("/api/matches/demo/simulate").set("Authorization", `Bearer ${fanToken()}`)).status).toBe(403);
    const response = await request(app).post("/api/matches/demo/simulate").set("Authorization", `Bearer ${adminToken()}`);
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

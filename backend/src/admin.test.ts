import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "./app.js";
import { prisma } from "./db.js";

const users: string[] = [];
const matches: string[] = [];
function auth(userId: string, role: "ADMIN" | "FAN") { return `Bearer ${jwt.sign({ sub: userId, role }, process.env.JWT_SECRET!)}`; }
async function makeUser(role: "ADMIN" | "FAN") {
  const user = await prisma.user.create({ data: { email: `${randomUUID()}@test.example`, name: `Audit ${role}`, passwordHash: "test-only", role } });
  users.push(user.id); return user;
}
afterEach(async () => {
  if (matches.length) await prisma.match.deleteMany({ where: { id: { in: matches.splice(0) } } });
  if (users.length) await prisma.user.deleteMany({ where: { id: { in: users.splice(0) } } });
});

describe("protected admin operations API", () => {
  it("protects dashboard and user controls with current database roles", async () => {
    const fan = await makeUser("FAN"); const admin = await makeUser("ADMIN");
    expect((await request(app).get("/api/admin/overview")).status).toBe(401);
    expect((await request(app).get("/api/admin/overview").set("Authorization", auth(fan.id, "FAN"))).status).toBe(403);
    const overview = await request(app).get("/api/admin/overview").set("Authorization", auth(admin.id, "ADMIN"));
    expect(overview.status).toBe(200); expect(overview.body).toMatchObject({ database: "connected", simulator: { running: true }, ai: { configured: expect.any(Boolean) }, recentErrors: expect.any(Array) });
    expect((await request(app).get("/api/admin/users?role=FAN").set("Authorization", auth(admin.id, "ADMIN"))).body.users.some((row: { id: string }) => row.id === fan.id)).toBe(true);
    expect((await request(app).patch(`/api/admin/users/${admin.id}/role`).set("Authorization", auth(admin.id, "ADMIN")).send({ role: "FAN" })).status).toBe(409);
    expect((await request(app).patch(`/api/admin/users/${fan.id}/role`).set("Authorization", auth(admin.id, "ADMIN")).send({ role: "ADMIN" })).status).toBe(200);
    expect((await request(app).get("/api/admin/overview").set("Authorization", auth(fan.id, "FAN"))).status).toBe(403);
  });

  it("creates and simulates managed matches through the persisted scoring pipeline", async () => {
    const admin = await makeUser("ADMIN"); const id = `admin-audit-${randomUUID()}`; matches.push(id);
    const created = await request(app).post("/api/admin/matches").set("Authorization", auth(admin.id, "ADMIN")).send({ id, homeName: "India", awayName: "Australia" });
    expect(created.status).toBe(201); expect(created.body.oversPerInnings).toBe(20);
    const manual = await request(app).post(`/api/admin/matches/${id}/deliveries`).set("Authorization", auth(admin.id, "ADMIN")).send({ kind: "ball", batterRuns: 2, extraRuns: 0 });
    expect(manual.status).toBe(201); expect(manual.body.ball.seq).toBe(1);
    expect((await request(app).get(`/api/matches/${id}/balls?since=0`)).body.balls).toHaveLength(1);
    expect((await request(app).post(`/api/admin/matches/${id}/deliveries`).set("Authorization", auth(admin.id, "ADMIN")).send({ kind: "wide", batterRuns: 1, extraRuns: 0 })).status).toBe(400);
    expect((await request(app).post(`/api/matches/${id}/simulate`).set("Authorization", auth(admin.id, "ADMIN"))).status).toBe(201);
    expect((await request(app).post("/api/admin/matches/demo/deliveries").set("Authorization", auth(admin.id, "ADMIN")).send({ kind: "ball", batterRuns: 0, extraRuns: 0 })).status).toBe(409);
  });

  it("reviews and removes only persisted approved chat messages", async () => {
    const admin = await makeUser("ADMIN"); const fan = await makeUser("FAN");
    const row = await prisma.chatMessage.create({ data: { matchId: "demo", userId: fan.id, body: "Approved test message" } });
    const listed = await request(app).get("/api/admin/moderation?matchId=demo").set("Authorization", auth(admin.id, "ADMIN"));
    expect(listed.body.messages.some((message: { id: string; status: string }) => message.id === row.id && message.status === "approved")).toBe(true);
    expect((await request(app).delete(`/api/admin/moderation/${row.id}`).set("Authorization", auth(admin.id, "ADMIN"))).status).toBe(204);
    expect(await prisma.chatMessage.findUnique({ where: { id: row.id } })).toBeNull();
  });

  it("serializes concurrent administrator demotions and leaves an administrator", async () => {
    const first = await makeUser("ADMIN"); const second = await makeUser("ADMIN");
    await Promise.all([
      request(app).patch(`/api/admin/users/${second.id}/role`).set("Authorization", auth(first.id, "ADMIN")).send({ role: "FAN" }),
      request(app).patch(`/api/admin/users/${first.id}/role`).set("Authorization", auth(second.id, "ADMIN")).send({ role: "FAN" }),
    ]);
    expect(await prisma.user.count({ where: { role: "ADMIN" } })).toBeGreaterThan(0);
  });
});

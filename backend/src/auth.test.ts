import express from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import argon2 from "argon2";

vi.mock("./db.js", () => ({ prisma: { user: { findUnique: vi.fn(), create: vi.fn() } } }));
import { prisma } from "./db.js";
import { login, signup } from "./auth.js";

const findUser = vi.mocked(prisma.user.findUnique) as unknown as ReturnType<typeof vi.fn>;
const createUser = vi.mocked(prisma.user.create) as unknown as ReturnType<typeof vi.fn>;
const testApp = express();
testApp.use(express.json());
testApp.post("/signup", (req, res, next) => { void signup(req, res).catch(next); });
testApp.post("/login", (req, res, next) => { void login(req, res).catch(next); });

describe("authentication", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("creates a fan, hashes the password, and returns a token", async () => {
    findUser.mockResolvedValue(null);
    createUser.mockImplementation(async ({ data }: { data: { email: string; name: string; passwordHash: string; role: string } }) => ({ id: "fan-1", ...data }));
    const response = await request(testApp).post("/signup").send({ email: "Fan@Example.com", password: "secure-pass-123", name: "Fan" });
    expect(response.status).toBe(201);
    expect(response.body.token).toEqual(expect.any(String));
    expect(response.body.user).toMatchObject({ email: "fan@example.com", role: "FAN" });
    const created = createUser.mock.calls[0]?.[0] as { data: { passwordHash: string; role: string } };
    expect(created.data.passwordHash).not.toBe("secure-pass-123");
    expect(await argon2.verify(created.data.passwordHash, "secure-pass-123")).toBe(true);
    expect(created.data.role).toBe("FAN");
  });

  it("rejects duplicate emails", async () => {
    findUser.mockResolvedValue({ id: "existing" });
    const response = await request(testApp).post("/signup").send({ email: "fan@example.com", password: "secure-pass-123", name: "Fan" });
    expect(response.status).toBe(409);
    expect(createUser).not.toHaveBeenCalled();
  });

  it("maps a concurrent duplicate-email database conflict to 409", async () => {
    findUser.mockResolvedValue(null);
    createUser.mockRejectedValue({ code: "P2002" });
    const response = await request(testApp).post("/signup").send({ email: "fan@example.com", password: "secure-pass-123", name: "Fan" });
    expect(response.status).toBe(409);
  });

  it("logs in with a valid password", async () => {
    findUser.mockResolvedValue({ id: "fan-1", email: "fan@example.com", name: "Fan", role: "FAN", passwordHash: await argon2.hash("secure-pass-123") });
    const response = await request(testApp).post("/login").send({ email: "fan@example.com", password: "secure-pass-123" });
    expect(response.status).toBe(200);
    expect(response.body.token).toEqual(expect.any(String));
    expect(response.body.user.role).toBe("FAN");
  });
});

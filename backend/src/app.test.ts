import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "./app.js";

describe("health and auth contracts", () => {
  it("returns the health contract", async () => {
    const response = await request(app).get("/api/health");
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });
  it("allows only the configured browser origin by default", async () => {
    const response = await request(app).options("/api/health").set("Origin", "http://localhost:5173").set("Access-Control-Request-Method", "GET");
    expect(response.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    const rejected = await request(app).get("/api/health").set("Origin", "https://untrusted.example");
    expect(rejected.headers["access-control-allow-origin"]).toBeUndefined();
  });
  it("returns 400 for malformed JSON request bodies", async () => {
    const response = await request(app).post("/api/matches/demo/predictions").set("Content-Type", "application/json").send("{");
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "Invalid request body" });
  });
  it("rejects invalid signup input", async () => {
    const response = await request(app).post("/api/auth/signup").send({ email: "bad", password: "short" });
    expect(response.status).toBe(400);
  });
  it("rejects invalid login input", async () => {
    const response = await request(app).post("/api/auth/login").send({ email: "bad", password: "" });
    expect(response.status).toBe(400);
  });
  it("protects operational admin APIs before reading dashboard data", async () => {
    const response = await request(app).get("/api/admin/overview");
    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "Authentication required" });
  });
});

import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "./app.js";

describe("health and auth contracts", () => {
  it("returns the health contract", async () => {
    const response = await request(app).get("/api/health");
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });
  it("rejects invalid signup input", async () => {
    const response = await request(app).post("/api/auth/signup").send({ email: "bad", password: "short" });
    expect(response.status).toBe(400);
  });
  it("rejects invalid login input", async () => {
    const response = await request(app).post("/api/auth/login").send({ email: "bad", password: "" });
    expect(response.status).toBe(400);
  });
});

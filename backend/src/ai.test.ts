import { afterEach, describe, expect, it } from "vitest";
import { generateStructured, setAiProviderForTests, AiFailure } from "./ai.js";
import { z } from "zod";

const schema = z.object({ answer: z.string().min(1) });
afterEach(() => setAiProviderForTests(null));

describe("Gemini service boundary", () => {
  it("validates and returns mocked structured output", async () => {
    setAiProviderForTests(async () => ({ answer: "India has 42 runs." }));
    await expect(generateStructured("score", schema)).resolves.toEqual({ answer: "India has 42 runs." });
  });
  it("rejects malformed provider output", async () => {
    setAiProviderForTests(async () => ({ answer: "" }));
    await expect(generateStructured("score", schema)).rejects.toMatchObject({ kind: "invalid_response" });
  });
  it("maps provider outages to a safe failure", async () => {
    setAiProviderForTests(async () => { throw new Error("provider failed"); });
    await expect(generateStructured("score", schema)).rejects.toBeInstanceOf(AiFailure);
  });
  it.each([
    [Object.assign(new Error("unauthorized"), { status: 401 }), "authentication"],
    [Object.assign(new Error("model missing"), { status: 404 }), "model"],
    [Object.assign(new Error("invalid request"), { status: 400 }), "invalid_request"],
    [Object.assign(new Error("RESOURCE_EXHAUSTED quota exceeded"), { status: 429 }), "quota"],
  ] as const)("classifies provider error status safely", async (failure, kind) => {
    setAiProviderForTests(async () => { throw failure; });
    await expect(generateStructured("score", schema)).rejects.toMatchObject({ kind });
  });
  it("opens a quota cooldown without retrying the provider repeatedly", async () => {
    let calls = 0;
    setAiProviderForTests(async () => { calls += 1; if (calls === 1) throw Object.assign(new Error("resource exhausted quota"), { status: 429 }); return { answer: "ok" }; });
    await expect(generateStructured("score", schema)).rejects.toMatchObject({ kind: "quota" });
    await expect(generateStructured("score", schema)).rejects.toMatchObject({ kind: "quota" });
    expect(calls).toBe(1);
  });
  it("bounds background work and keeps interactive capacity available", async () => {
    const releases: Array<(value: unknown) => void> = [];
    setAiProviderForTests(() => new Promise((resolve) => releases.push(resolve)));
    const tasks = [generateStructured("commentary", schema, 100, "commentary"), generateStructured("ask one", schema), generateStructured("ask two", schema)];
    expect(releases).toHaveLength(3);
    await expect(generateStructured("ask three", schema)).rejects.toMatchObject({ kind: "busy" });
    await expect(generateStructured("commentary two", schema, 100, "commentary")).rejects.toMatchObject({ kind: "busy" });
    for (const release of releases) release({ answer: "ok" });
    await Promise.all(tasks);
  });
});

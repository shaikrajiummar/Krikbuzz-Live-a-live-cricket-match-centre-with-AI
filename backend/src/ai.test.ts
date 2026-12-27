import { afterEach, describe, expect, it } from "vitest";
import { generateStructured, setAiProviderForTests, setAiProvidersForTests, AiFailure } from "./ai.js";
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
  it("falls back from Gemini quota to Groq and keeps provider cooldowns separate", async () => {
    let geminiCalls = 0; let groqCalls = 0;
    setAiProvidersForTests({
      gemini: async () => { geminiCalls += 1; throw new AiFailure("quota", 429, undefined, "quota", "gemini"); },
      groq: async () => { groqCalls += 1; return { answer: "Verified output" }; },
    }, { primary: "gemini", fallback: "groq", fallbackEnabled: true });
    await expect(generateStructured("score", schema)).resolves.toEqual({ answer: "Verified output" });
    await expect(generateStructured("score", schema)).resolves.toEqual({ answer: "Verified output" });
    expect(geminiCalls).toBe(1);
    expect(groqCalls).toBe(2);
  });
  it("fails when both providers are unavailable", async () => {
    setAiProvidersForTests({
      gemini: async () => { throw new AiFailure("provider", 503, undefined, "down", "gemini"); },
      groq: async () => { throw new AiFailure("authentication", 401, undefined, "invalid credentials", "groq"); },
    }, { primary: "gemini", fallback: "groq", fallbackEnabled: true });
    await expect(generateStructured("score", schema)).rejects.toMatchObject({ kind: "authentication", provider: "groq" });
  });
  it("does not fall back after a valid moderation rejection", async () => {
    let groqCalls = 0;
    const moderationSchema = z.object({ allowed: z.boolean() });
    setAiProvidersForTests({ gemini: async () => ({ allowed: false }), groq: async () => { groqCalls += 1; return { allowed: true }; } }, { primary: "gemini", fallback: "groq", fallbackEnabled: true });
    await expect(generateStructured("moderate", moderationSchema)).resolves.toEqual({ allowed: false });
    expect(groqCalls).toBe(0);
  });
});

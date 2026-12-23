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
});

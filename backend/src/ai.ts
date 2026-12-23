import { GoogleGenAI } from "@google/genai";
import { z } from "zod";

export type AiFailureKind = "unconfigured" | "quota" | "timeout" | "busy" | "provider" | "invalid_response";
export class AiFailure extends Error {
  constructor(readonly kind: AiFailureKind) { super(`Gemini request failed: ${kind}`); }
}

type TestProvider = (prompt: string) => Promise<unknown>;
let testProvider: TestProvider | null = null;
let inFlight = 0;
let clientCache: { key: string; client: GoogleGenAI } | null = null;

export function setAiProviderForTests(provider: TestProvider | null) { testProvider = provider; }

function clientFor(key: string) {
  if (!clientCache || clientCache.key !== key) clientCache = { key, client: new GoogleGenAI({ apiKey: key, httpOptions: { timeout: 8_000 } }) };
  return clientCache.client;
}

function statusOf(error: unknown) {
  if (typeof error !== "object" || error === null) return 0;
  const status = "status" in error ? Number(error.status) : "statusCode" in error ? Number(error.statusCode) : 0;
  return Number.isFinite(status) ? status : 0;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function generateStructured<T>(prompt: string, schema: z.ZodType<T>, maxOutputTokens = 700): Promise<T> {
  if (inFlight >= 4) throw new AiFailure("busy");
  inFlight += 1;
  try {
    const key = process.env.GEMINI_API_KEY?.trim();
    if (!testProvider && !key) throw new AiFailure("unconfigured");
    const model = process.env.GEMINI_MODEL?.trim() || "gemini-4-neon";
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const raw = testProvider ? await testProvider(prompt) : await (async () => {
          const response = await clientFor(key!).models.generateContent({
            model,
            contents: prompt,
            config: { responseMimeType: "application/json", responseJsonSchema: z.toJSONSchema(schema), maxOutputTokens },
          });
          if (!response.text) throw new AiFailure("invalid_response");
          try { return JSON.parse(response.text) as unknown; } catch { throw new AiFailure("invalid_response"); }
        })();
        const parsed = schema.safeParse(raw);
        if (!parsed.success) throw new AiFailure("invalid_response");
        return parsed.data;
      } catch (error) {
        if (error instanceof AiFailure && error.kind === "invalid_response") throw error;
        const status = statusOf(error);
        const timeout = status === 408 || (error instanceof Error && /timeout|timed out|abort/i.test(error.message));
        const quota = status === 429;
        const transient = timeout || quota || status >= 500;
        if (attempt === 0 && transient) { await pause(quota ? 300 : 150); continue; }
        throw new AiFailure(quota ? "quota" : timeout ? "timeout" : "provider");
      }
    }
    throw new AiFailure("provider");
  } finally { inFlight -= 1; }
}

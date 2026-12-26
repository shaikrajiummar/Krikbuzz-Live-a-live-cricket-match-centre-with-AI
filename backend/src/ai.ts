import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { logEvent } from "./logger.js";

export type AiFailureKind = "unconfigured" | "authentication" | "model" | "invalid_request" | "quota" | "rate_limited" | "timeout" | "network" | "busy" | "provider" | "invalid_response";
export class AiFailure extends Error {
  constructor(readonly kind: AiFailureKind, readonly httpStatus?: number, readonly providerCode?: string, readonly providerMessage?: string) { super(`Gemini request failed: ${kind}`); }
}

type TestProvider = (prompt: string) => Promise<unknown>;
let testProvider: TestProvider | null = null;
let inFlight = 0;
const activeByTask = { interactive: 0, commentary: 0, summary: 0 };
let clientCache: { key: string; client: GoogleGenAI } | null = null;
let quotaIdentity = "";
let quotaCooldownUntil = 0;
let quotaFailures = 0;

export function setAiProviderForTests(provider: TestProvider | null) { testProvider = provider; quotaIdentity = ""; quotaCooldownUntil = 0; quotaFailures = 0; }

function clientFor(key: string) {
  if (!clientCache || clientCache.key !== key) clientCache = { key, client: new GoogleGenAI({ apiKey: key, httpOptions: { timeout: 15_000 } }) };
  return clientCache.client;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
}

function providerDetails(error: unknown) {
  const root = record(error); const nested = record(root.error); const response = record(root.response); const cause = record(root.cause);
  const status = Number(root.status ?? root.statusCode ?? response.status ?? nested.code ?? 0);
  const codeValue = nested.status ?? nested.code ?? root.code ?? cause.code;
  const code = typeof codeValue === "string" || typeof codeValue === "number" ? String(codeValue).slice(0, 80) : undefined;
  const rawMessage = error instanceof Error ? error.message : "";
  let providerMessage = rawMessage;
  try { const parsed = JSON.parse(rawMessage) as { error?: { message?: unknown } }; if (typeof parsed.error?.message === "string") providerMessage = parsed.error.message; } catch { /* SDK message is not JSON */ }
  providerMessage = providerMessage.replaceAll(process.env.GEMINI_API_KEY?.trim() ?? "\0", "[redacted]").replace(/AIza[\w-]{20,}/g, "[redacted]").replace(/\s+/g, " ").slice(0, 240);
  return { status: Number.isFinite(status) ? status : 0, code, message: providerMessage.toLowerCase(), providerMessage, networkCode: String(root.code ?? cause.code ?? "") };
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type AiTask = keyof typeof activeByTask;
export async function generateStructured<T>(prompt: string, schema: z.ZodType<T>, maxOutputTokens = 700, task: AiTask = "interactive"): Promise<T> {
  if (inFlight >= 4 || activeByTask[task] >= (task === "interactive" ? 2 : 1)) throw new AiFailure("busy");
  inFlight += 1;
  activeByTask[task] += 1;
  try {
    const key = process.env.GEMINI_API_KEY?.trim();
    if (!testProvider && !key) throw new AiFailure("unconfigured");
    const model = process.env.GEMINI_MODEL?.trim() || "gemini-3.1-flash-lite";
    const identity = `${key ?? "test"}\0${model}`;
    if (identity !== quotaIdentity) { quotaIdentity = identity; quotaCooldownUntil = 0; quotaFailures = 0; }
    if (Date.now() < quotaCooldownUntil) throw new AiFailure("quota");
    for (let attempt = 0; attempt < 3; attempt += 1) {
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
        quotaCooldownUntil = 0;
        quotaFailures = 0;
        return parsed.data;
      } catch (error) {
        if (error instanceof AiFailure && error.kind === "invalid_response") throw error;
        const details = providerDetails(error);
        const { status, message, networkCode } = details;
        const timeout = status === 408 || /timeout|timed out|abort/i.test(message);
        const network = /econnreset|econnrefused|eai_again|enotfound|socket hang up/i.test(`${networkCode} ${message}`);
        const quota = status === 429 && /quota|resource[_ ]exhausted|daily limit|billing/i.test(message + " " + (details.code ?? ""));
        if (quota) {
          quotaFailures += 1;
          const cooldownMs = Math.min(15 * 60_000 * 2 ** (quotaFailures - 1), 6 * 60 * 60_000);
          quotaCooldownUntil = Date.now() + cooldownMs;
          if (!testProvider) logEvent("error", "gemini.request.failed", { task, model, failure: "quota", httpStatus: status, providerCode: details.code, cooldownSeconds: Math.ceil(cooldownMs / 1_000), providerMessage: details.providerMessage });
          throw new AiFailure("quota", status, details.code, details.providerMessage);
        }
        const rateLimited = status === 429;
        const transient = timeout || rateLimited || status >= 500;
        if (attempt < 2 && transient) { await pause(Math.min(250 * 2 ** attempt, 1_000)); continue; }
        const kind: AiFailureKind = status === 401 || status === 403 ? "authentication" : status === 404 ? "model" : status === 400 || status === 422 ? "invalid_request" : rateLimited ? "rate_limited" : timeout ? "timeout" : network ? "network" : "provider";
        if (!testProvider) logEvent("error", "gemini.request.failed", { task, model, failure: kind, httpStatus: status || undefined, providerCode: details.code, providerMessage: details.providerMessage });
        throw new AiFailure(kind, status || undefined, details.code, details.providerMessage);
      }
    }
    throw new AiFailure("provider");
  } finally { inFlight -= 1; activeByTask[task] -= 1; }
}

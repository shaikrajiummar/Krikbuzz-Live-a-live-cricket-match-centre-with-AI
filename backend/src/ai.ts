import { createHash } from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import Groq from "groq-sdk";
import { z } from "zod";
import { logEvent } from "./logger.js";

export type AiProviderName = "gemini" | "groq";
type AiTask = "interactive" | "commentary" | "summary";
export type AiFailureKind = "unconfigured" | "authentication" | "model" | "invalid_request" | "quota" | "rate_limited" | "timeout" | "network" | "busy" | "provider" | "invalid_response";
export class AiFailure extends Error {
  constructor(readonly kind: AiFailureKind, readonly httpStatus?: number, readonly providerCode?: string, readonly providerMessage?: string, readonly provider?: AiProviderName) { super(`${provider ?? "AI"} request failed: ${kind}`); }
}

type TestProvider = (prompt: string, provider: AiProviderName) => Promise<unknown>;
type Routing = { primary?: AiProviderName; fallback?: AiProviderName | null; fallbackEnabled?: boolean };
type ProviderState = { identity: string; cooldownUntil: number; taskCooldownUntil: Record<AiTask, number>; quotaFailures: number; lastSuccessAt: string | null; lastFailure: AiFailureKind | null; requestDate: string; requestsToday: number; backgroundRequestsToday: number; requestTimes: number[]; tokenEvents: Array<{ at: number; estimate: number; task: AiTask }> };
const activeByTask = { interactive: 0, commentary: 0, summary: 0 };
const providerStates: Record<AiProviderName, ProviderState> = {
  gemini: { identity: "", cooldownUntil: 0, taskCooldownUntil: { interactive: 0, commentary: 0, summary: 0 }, quotaFailures: 0, lastSuccessAt: null, lastFailure: null, requestDate: "", requestsToday: 0, backgroundRequestsToday: 0, requestTimes: [], tokenEvents: [] },
  groq: { identity: "", cooldownUntil: 0, taskCooldownUntil: { interactive: 0, commentary: 0, summary: 0 }, quotaFailures: 0, lastSuccessAt: null, lastFailure: null, requestDate: "", requestsToday: 0, backgroundRequestsToday: 0, requestTimes: [], tokenEvents: [] },
};
let inFlight = 0;
let clientCache: { keyHash: string; client: GoogleGenAI } | null = null;
let groqCache: { keyHash: string; client: Groq } | null = null;
let testProviders: Partial<Record<AiProviderName, TestProvider>> | null = null;
let testRouting: Routing | null = null;

function resetProviderState() {
  for (const state of Object.values(providerStates)) { state.identity = ""; state.cooldownUntil = 0; state.taskCooldownUntil = { interactive: 0, commentary: 0, summary: 0 }; state.quotaFailures = 0; state.lastSuccessAt = null; state.lastFailure = null; state.requestDate = ""; state.requestsToday = 0; state.backgroundRequestsToday = 0; state.requestTimes = []; state.tokenEvents = []; }
}
export function setAiProviderForTests(provider: TestProvider | null) {
  testProviders = provider ? { gemini: provider } : null;
  testRouting = provider ? { primary: "gemini", fallbackEnabled: false } : null;
  resetProviderState();
}
export function setAiProvidersForTests(providers: Partial<Record<AiProviderName, TestProvider>> | null, routing: Routing | null = null) {
  testProviders = providers;
  testRouting = routing;
  resetProviderState();
}

function providerFrom(value: string | undefined, fallback: AiProviderName): AiProviderName {
  return value?.trim().toLowerCase() === "groq" ? "groq" : value?.trim().toLowerCase() === "gemini" ? "gemini" : fallback;
}
function configuration() {
  const primary = testRouting?.primary ?? providerFrom(process.env.AI_PRIMARY_PROVIDER, "gemini");
  const configuredFallback = testRouting?.fallback !== undefined ? testRouting.fallback : providerFrom(process.env.AI_FALLBACK_PROVIDER, "groq");
  const fallbackEnabled = testRouting?.fallbackEnabled ?? process.env.AI_FALLBACK_ENABLED?.trim().toLowerCase() !== "false";
  const fallback = fallbackEnabled && configuredFallback !== primary ? configuredFallback : null;
  return { primary, fallback, fallbackEnabled };
}
function credentials(provider: AiProviderName) { return (provider === "gemini" ? process.env.GEMINI_API_KEY : process.env.GROQ_API_KEY)?.trim() ?? ""; }
function modelFor(provider: AiProviderName) {
  return (provider === "gemini" ? process.env.GEMINI_MODEL : process.env.GROQ_MODEL)?.trim() || (provider === "gemini" ? "gemini-3.1-flash-lite" : "openai/gpt-oss-20b");
}
function stateFor(provider: AiProviderName, key: string, model: string) {
  const state = providerStates[provider];
  const identity = createHash("sha256").update(`${key}\0${model}`).digest("hex");
  if (state.identity !== identity) { state.identity = identity; state.cooldownUntil = 0; state.quotaFailures = 0; state.lastFailure = null; state.requestDate = ""; state.requestsToday = 0; state.backgroundRequestsToday = 0; state.requestTimes = []; state.tokenEvents = []; }
  return state;
}
function geminiClientFor(key: string) {
  const keyHash = createHash("sha256").update(key).digest("hex");
  if (!clientCache || clientCache.keyHash !== keyHash) clientCache = { keyHash, client: new GoogleGenAI({ apiKey: key, apiVersion: "v1beta", httpOptions: { timeout: 15_000 } }) };
  return clientCache.client;
}
function groqClientFor(key: string) {
  const keyHash = createHash("sha256").update(key).digest("hex");
  if (!groqCache || groqCache.keyHash !== keyHash) groqCache = { keyHash, client: new Groq({ apiKey: key, timeout: 15_000, maxRetries: 0 }) };
  return groqCache.client;
}
function record(value: unknown): Record<string, unknown> { return typeof value === "object" && value !== null ? value as Record<string, unknown> : {}; }
function providerDetails(error: unknown, provider: AiProviderName, key: string) {
  if (error instanceof AiFailure) return { status: error.httpStatus ?? 0, code: error.providerCode, message: (error.providerMessage ?? error.message).toLowerCase(), providerMessage: error.providerMessage ?? error.message, retryAfter: 0 };
  const root = record(error); const nested = record(root.error); const response = record(root.response); const cause = record(root.cause);
  const status = Number(root.status ?? root.statusCode ?? response.status ?? nested.code ?? 0);
  const codeValue = nested.status ?? nested.code ?? root.code ?? cause.code;
  const code = typeof codeValue === "string" || typeof codeValue === "number" ? String(codeValue).slice(0, 80) : undefined;
  const rawMessage = error instanceof Error ? error.message : "";
  let providerMessage = rawMessage;
  try { const parsed = JSON.parse(rawMessage) as { error?: { message?: unknown } }; if (typeof parsed.error?.message === "string") providerMessage = parsed.error.message; } catch { /* SDK message is not JSON */ }
  providerMessage = providerMessage.replaceAll(key || "\0", "[redacted]").replace(/(?:AIza[\w-]{20,}|gsk_[\w-]{20,})/g, "[redacted]").replace(/\s+/g, " ").slice(0, 240);
  const headers = record(root.headers);
  const retryAfterHeader = typeof headers.get === "function" ? (headers.get as (name: string) => string | null)("retry-after") : headers["retry-after"];
  return { status: Number.isFinite(status) ? status : 0, code, message: providerMessage.toLowerCase(), providerMessage, retryAfter: Number(retryAfterHeader) || 0, networkCode: String(root.code ?? cause.code ?? "") };
}
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
function jsonSchema(schema: z.ZodType<unknown>): Record<string, unknown> {
  const normalize = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(normalize);
    if (!value || typeof value !== "object") return value;
    const item = value as Record<string, unknown>;
    const properties = item.properties && typeof item.properties === "object" ? item.properties as Record<string, unknown> : undefined;
    return { ...item, ...(properties ? { properties: Object.fromEntries(Object.entries(properties).map(([key, child]) => [key, normalize(child)])), required: Object.keys(properties), additionalProperties: false } : {}), ...(item.items ? { items: normalize(item.items) } : {}) };
  };
  return normalize(z.toJSONSchema(schema)) as Record<string, unknown>;
}
function quotaSeconds(state: ProviderState) { return Math.ceil(Math.max(0, state.cooldownUntil - Date.now()) / 1000); }
function reserveGroqRequest(state: ProviderState, task: AiTask, prompt: string, maxOutputTokens: number) {
  const now = Date.now(); const today = new Date(now).toISOString().slice(0, 10);
  if (state.requestDate !== today) { state.requestDate = today; state.requestsToday = 0; state.backgroundRequestsToday = 0; }
  state.requestTimes = state.requestTimes.filter((time) => now - time < 60_000);
  state.tokenEvents = state.tokenEvents.filter((event) => now - event.at < 60_000);
  const background = task !== "interactive";
  const backgroundInMinute = state.tokenEvents.filter((event) => event.task !== "interactive").length;
  const estimate = Math.ceil(prompt.length / 3) + Math.min(maxOutputTokens, 900);
  const estimatedTokens = state.tokenEvents.reduce((total, event) => total + event.estimate, 0);
  const fail = (kind: "quota" | "rate_limited", code: string, seconds: number) => { throw new AiFailure(kind, 429, `local_${code}`, `Local Groq request budget reached; retry in about ${seconds} seconds`, "groq"); };
  if (state.requestsToday >= 90) fail("quota", "daily_budget", Math.max(1, Math.ceil((Date.parse(`${today}T00:00:00Z`) + 86_400_000 - now) / 1000)));
  if (state.requestTimes.length >= 8) fail("rate_limited", "requests_per_minute", Math.max(1, Math.ceil((state.requestTimes[0]! + 60_000 - now) / 1000)));
  if (background && (state.backgroundRequestsToday >= 20 || backgroundInMinute >= 2)) fail("rate_limited", "background_reserve", 60);
  if (estimatedTokens + estimate > 6_500) fail("rate_limited", "token_reserve", 60);
  state.requestsToday += 1; if (background) state.backgroundRequestsToday += 1;
  state.requestTimes.push(now); state.tokenEvents.push({ at: now, estimate, task });
}
function failureFor(error: unknown, provider: AiProviderName, key: string): AiFailure {
  if (error instanceof AiFailure && error.provider === provider) return error;
  const details = providerDetails(error, provider, key);
  const { status, message, networkCode } = details;
  const timeout = status === 408 || /timeout|timed out|abort/i.test(message);
  const network = /econnreset|econnrefused|eai_again|enotfound|socket hang up/i.test(`${networkCode ?? ""} ${message}`);
  const quota = status === 429 && /quota|resource[_ ]exhausted|daily limit|billing|limit reached/i.test(message + " " + (details.code ?? ""));
  const rateLimited = status === 429;
  const kind: AiFailureKind = quota ? "quota" : status === 401 || status === 403 ? "authentication" : status === 404 ? "model" : status === 400 || status === 422 ? "invalid_request" : rateLimited ? "rate_limited" : timeout ? "timeout" : network ? "network" : status >= 500 ? "provider" : error instanceof AiFailure ? error.kind : "provider";
  return new AiFailure(kind, status || undefined, details.code, details.providerMessage, provider);
}
async function callProvider(provider: AiProviderName, prompt: string, schema: z.ZodType<unknown>, maxOutputTokens: number, task: AiTask): Promise<unknown> {
  const key = credentials(provider); const model = modelFor(provider); const state = stateFor(provider, key, model);
  if (!testProviders?.[provider] && !key) throw new AiFailure("unconfigured", undefined, undefined, undefined, provider);
  if (Date.now() < state.taskCooldownUntil[task]) throw new AiFailure("rate_limited", 429, "local_task_cooldown", `Local ${task} budget reached; retry in about ${quotaSeconds({ ...state, cooldownUntil: state.taskCooldownUntil[task] })} seconds`, provider);
  if (Date.now() < state.cooldownUntil) throw new AiFailure(state.lastFailure ?? "quota", undefined, "cooldown", `Provider cooling down for ${quotaSeconds(state)} seconds`, provider);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const mocked = testProviders?.[provider];
      let raw: unknown;
      if (mocked) raw = await mocked(prompt, provider);
      else if (provider === "gemini") {
        const response = await geminiClientFor(key).models.generateContent({ model, contents: prompt, config: { responseMimeType: "application/json", responseJsonSchema: z.toJSONSchema(schema), maxOutputTokens } });
        if (!response.text) throw new AiFailure("invalid_response", undefined, undefined, undefined, provider);
        try { raw = JSON.parse(response.text) as unknown; } catch { throw new AiFailure("invalid_response", undefined, undefined, undefined, provider); }
      } else {
        if (!mocked) reserveGroqRequest(state, task, prompt, maxOutputTokens);
        const response = await groqClientFor(key).chat.completions.create({ model, messages: [{ role: "user", content: prompt }], response_format: { type: "json_schema", json_schema: { name: "krikbuzz_response", strict: true, schema: jsonSchema(schema) } }, max_completion_tokens: Math.max(256, maxOutputTokens), ...(model.startsWith("openai/gpt-oss-") ? { reasoning_effort: "low" as const } : {}), temperature: 0 });
        const content = response.choices[0]?.message.content;
        if (!content) throw new AiFailure("invalid_response", undefined, undefined, undefined, provider);
        try { raw = JSON.parse(content) as unknown; } catch { throw new AiFailure("invalid_response", undefined, undefined, undefined, provider); }
      }
      const parsed = schema.safeParse(raw);
      if (!parsed.success) throw new AiFailure("invalid_response", undefined, undefined, undefined, provider);
      state.cooldownUntil = 0; state.quotaFailures = 0; state.lastFailure = null; state.lastSuccessAt = new Date().toISOString();
      return parsed.data;
    } catch (error) {
      const failure = failureFor(error, provider, key);
      state.lastFailure = failure.kind;
      const details = providerDetails(error, provider, key);
      const localBudget = failure.providerCode?.startsWith("local_") ?? false;
      if (localBudget) {
        const waitSeconds = Number(/retry in about (\d+) seconds/i.exec(failure.providerMessage ?? "")?.[1] ?? 60);
        const waitMs = Math.max(1, waitSeconds) * 1000;
        if (failure.providerCode !== "local_task_cooldown") state.taskCooldownUntil[task] = Date.now() + waitMs;
        else state.taskCooldownUntil[task] = Math.max(state.taskCooldownUntil[task], Date.now() + waitMs);
      } else if (failure.kind === "quota") {
        state.quotaFailures += 1;
        const cooldownMs = Math.min(15 * 60_000 * 2 ** (state.quotaFailures - 1), 6 * 60 * 60_000);
        state.cooldownUntil = Date.now() + cooldownMs;
      } else if (failure.kind === "rate_limited") state.cooldownUntil = Date.now() + Math.min(3600, details.retryAfter || 30) * 1000;
      else if (failure.kind === "network" || failure.kind === "timeout" || failure.kind === "provider") state.cooldownUntil = Date.now() + 15_000;
      if (!testProviders?.[provider] && !localBudget && failure.providerCode !== "cooldown") logEvent(failure.kind === "quota" || failure.kind === "authentication" ? "error" : "warn", "ai.provider.request_failed", { provider, task, model, failure: failure.kind, httpStatus: failure.httpStatus, providerCode: failure.providerCode, cooldownSeconds: quotaSeconds(state), providerMessage: details.providerMessage });
      const transient = failure.kind === "rate_limited" || failure.kind === "timeout" || failure.kind === "network" || failure.kind === "provider";
      if (attempt === 0 && transient && failure.kind !== "rate_limited") { await pause(250); continue; }
      throw failure;
    }
  }
  throw new AiFailure("provider", undefined, undefined, undefined, provider);
}

export async function generateStructured<T>(prompt: string, schema: z.ZodType<T>, maxOutputTokens = 700, task: AiTask = "interactive"): Promise<T> {
  if (inFlight >= 4 || activeByTask[task] >= (task === "interactive" ? 2 : 1)) throw new AiFailure("busy");
  inFlight += 1; activeByTask[task] += 1;
  try {
    const route = configuration();
    const providers = route.fallback ? [route.primary, route.fallback] : [route.primary];
    const failures: AiFailure[] = [];
    for (const provider of providers) {
      try { return await callProvider(provider, prompt, schema, maxOutputTokens, task) as T; }
      catch (error) { failures.push(error instanceof AiFailure ? error : new AiFailure("provider", undefined, undefined, undefined, provider)); }
    }
    const meaningful = failures.filter((failure) => failure.kind !== "unconfigured");
    throw meaningful.at(-1) ?? failures.at(-1) ?? new AiFailure("unconfigured");
  } finally { inFlight -= 1; activeByTask[task] -= 1; }
}

export function aiProviderStatus() {
  const route = configuration();
  const providers = (["gemini", "groq"] as const).map((provider) => {
    const key = credentials(provider); const model = modelFor(provider); const state = stateFor(provider, key, model);
    const today = new Date().toISOString().slice(0, 10);
    if (state.requestDate !== today) { state.requestDate = today; state.requestsToday = 0; state.backgroundRequestsToday = 0; state.requestTimes = []; state.tokenEvents = []; }
    const configured = Boolean(key) || Boolean(testProviders?.[provider]);
    return { name: provider, model, configured, available: configured && Date.now() >= state.cooldownUntil, cooldownSeconds: quotaSeconds(state), taskCooldownSeconds: Object.fromEntries(Object.entries(state.taskCooldownUntil).map(([task, until]) => [task, Math.ceil(Math.max(0, until - Date.now()) / 1000)])), requestsToday: state.requestsToday, requestLimit: provider === "groq" ? 90 : null, backgroundRequestsToday: state.backgroundRequestsToday, backgroundRequestLimit: provider === "groq" ? 20 : null, estimatedTokensPerMinute: state.tokenEvents.reduce((total, event) => total + event.estimate, 0), lastFailure: state.lastFailure, lastSuccessfulAt: state.lastSuccessAt };
  });
  const lastSuccessfulAt = providers.map((provider) => provider.lastSuccessfulAt).filter((value): value is string => Boolean(value)).sort().at(-1) ?? null;
  return { primaryProvider: route.primary, fallbackProvider: route.fallback, fallbackEnabled: route.fallbackEnabled, providers, lastSuccessfulAt };
}

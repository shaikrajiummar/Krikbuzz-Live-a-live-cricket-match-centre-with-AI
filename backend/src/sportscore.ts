import { prisma } from "./db.js";
import { broadcastMatchEvent } from "./websocket.js";
import { logEvent } from "./logger.js";
import { queueExternalSnapshotUpdate } from "./ai-features.js";
import type { Prisma } from "./generated/prisma/client.js";

type ProviderMatch = {
  home: string; away: string; status: string; status_text?: string; time?: string;
  competition?: string; url: string; home_score_text?: string; away_score_text?: string;
  home_innings?: unknown[]; away_innings?: unknown[]; result_text?: string;
  cricket?: unknown; scorecard?: { innings?: unknown[] };
};
type Snapshot = { homeScore: string; awayScore: string; statusText: string; competition: string; result: string | null; homeInnings: unknown[]; awayInnings: unknown[]; scorecard: unknown[]; ballCoverage: false };
type State = { date: string; used: number; lastSuccessAt: string | null; lastAttemptAt: string | null; lastError: string | null; cooldownUntil: number; nextFixturesAt: number; detailCursor: number };
const state: State = { date: "", used: 0, lastSuccessAt: null, lastAttemptAt: null, lastError: null, cooldownUntil: 0, nextFixturesAt: 0, detailCursor: 0 };
let running = false;
let timer: ReturnType<typeof setInterval> | undefined;

const enabled = () => process.env.SPORTSCORE_ENABLED === "true";
const baseUrl = () => (process.env.SPORTSCORE_BASE_URL || "https://sportscore.com").replace(/\/$/, "");
const limit = () => Math.max(1, Number(process.env.SPORTSCORE_DAILY_REQUEST_LIMIT || 9000));
const utcDate = () => new Date().toISOString().slice(0, 10);
function accountRequest() {
  const date = utcDate();
  if (state.date !== date) { state.date = date; state.used = 0; state.cooldownUntil = 0; }
  if (state.used >= limit()) throw new Error("daily_budget_exhausted");
  state.used++;
}
async function getJson(path: string): Promise<unknown> {
  if (Date.now() < state.cooldownUntil) throw new Error("provider_cooldown");
  let last: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    accountRequest();
    try {
      const response = await fetch(`${baseUrl()}${path}`, { headers: { "User-Agent": "KrikbuzzLive/1.0", Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
      if (response.status === 429) {
        const seconds = Number(response.headers.get("retry-after")) || 60;
        state.cooldownUntil = Date.now() + Math.min(3600, seconds) * 1000;
        throw new Error("provider_rate_limited");
      }
      if (!response.ok) throw new Error(`provider_http_${response.status}`);
      return await response.json();
    } catch (error) {
      last = error;
      const label = error instanceof Error ? error.message : "provider_network_error";
      const transient = label.startsWith("provider_http_5") || error instanceof TypeError || (error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name));
      if (transient && attempt === 0) { await new Promise(resolve => setTimeout(resolve, 500)); continue; }
      throw error;
    }
  }
  throw last;
}
function records(value: unknown): ProviderMatch[] {
  if (!value || typeof value !== "object" || !Array.isArray((value as { matches?: unknown }).matches)) throw new Error("provider_response_invalid");
  return (value as { matches: unknown[] }).matches.map((row): ProviderMatch => {
    if (!row || typeof row !== "object") throw new Error("provider_response_invalid");
    const item = row as Record<string, unknown>;
    if (typeof item.home !== "string" || typeof item.away !== "string" || typeof item.url !== "string" || typeof item.status !== "string") throw new Error("provider_response_invalid");
    return item as unknown as ProviderMatch;
  });
}
function slugFromUrl(path: string) { return path.match(/\/cricket\/match\/([^/?#]+)\/?/)?.[1] ?? null; }
function matchStatus(status: string): "LIVE" | "SCHEDULED" | "COMPLETED" {
  const s = status.toLowerCase();
  if (s === "live" || s.includes("in progress")) return "LIVE";
  if (s === "finished" || s.includes("complete") || s.includes("ended")) return "COMPLETED";
  return "SCHEDULED";
}
function snapshot(row: ProviderMatch): Snapshot {
  return { homeScore: row.home_score_text ?? "—", awayScore: row.away_score_text ?? "—", statusText: row.status_text ?? row.status, competition: row.competition ?? "Cricket", result: row.result_text ?? null, homeInnings: Array.isArray(row.home_innings) ? row.home_innings : [], awayInnings: Array.isArray(row.away_innings) ? row.away_innings : [], scorecard: Array.isArray(row.scorecard?.innings) ? row.scorecard!.innings! : [], ballCoverage: false };
}
function teams(row: ProviderMatch) { return { home: { name: row.home, provider: "SPORTSCORE" }, away: { name: row.away, provider: "SPORTSCORE" } }; }
async function upsert(row: ProviderMatch, lastSyncedAt: Date) {
  const slug = slugFromUrl(row.url); if (!slug) return null;
  const id = `sportscore-${slug}`;
  const scheduledAt = row.time && Number.isFinite(Date.parse(row.time)) ? new Date(row.time) : null;
  const before = await prisma.match.findUnique({ where: { id }, select: { externalScore: true, status: true } });
  const nextSnapshot = snapshot(row);
  const priorSnapshot = before?.externalScore && typeof before.externalScore === "object" ? before.externalScore as Record<string, unknown> : {};
  if (priorSnapshot.aiSnapshotUpdate) (nextSnapshot as Snapshot & { aiSnapshotUpdate?: unknown }).aiSnapshotUpdate = priorSnapshot.aiSnapshotUpdate;
  const data = { format: "Cricket", status: matchStatus(row.status), teams: teams(row), source: "EXTERNAL" as const, externalProvider: "SPORTSCORE", externalId: slug, scheduledAt, lastSyncedAt, externalScore: nextSnapshot as Prisma.InputJsonValue };
  const match = await prisma.match.upsert({ where: { id }, create: { id, ...data }, update: data });
  const serialized = JSON.stringify({ externalScore: match.externalScore, status: match.status });
  if (before && (JSON.stringify({ externalScore: before.externalScore, status: before.status }) !== serialized)) broadcastMatchEvent(id, { type: "score_update", matchId: id, sequence: match.sequence, status: match.status, teams: match.teams, score: match.externalScore, lastSyncedAt: lastSyncedAt.toISOString(), stale: false });
  return { id, slug, status: match.status };
}

export async function synchronizeSportScore(force = false) {
  if (!enabled()) throw new Error("sportscore_disabled");
  if (running) return { skipped: "sync_in_progress" };
  if (!force && Date.now() < state.cooldownUntil) throw new Error("provider_cooldown");
  running = true; state.lastAttemptAt = new Date().toISOString();
  try {
    const today = utcDate();
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const liveRaw = await getJson("/api/v1/cricket/live/");
    const liveRows = records(liveRaw);
    let fixtureRows: ProviderMatch[] = [];
    if (force || Date.now() >= state.nextFixturesAt) {
      const [todayRaw, tomorrowRaw, yesterdayRaw] = await Promise.all([
        getJson(`/api/v1/fixtures/?sport=cricket&date=${today}`),
        getJson(`/api/v1/fixtures/?sport=cricket&date=${tomorrow}`),
        getJson(`/api/v1/fixtures/?sport=cricket&date=${yesterday}`),
      ]);
      fixtureRows = [...records(todayRaw), ...records(tomorrowRaw), ...records(yesterdayRaw)];
      state.nextFixturesAt = Date.now() + 600_000;
    }
    const bySlug = new Map<string, ProviderMatch>();
    for (const row of [...fixtureRows, ...liveRows]) { const slug = slugFromUrl(row.url); if (slug) bySlug.set(slug, row); }
    const syncedAt = new Date();
    const results = await Promise.all([...bySlug.values()].map(row => upsert(row, syncedAt)));
    // Refresh up to three live scorecards per minute. Rotate through larger live lists.
    const live = liveRows.flatMap(row => { const slug = slugFromUrl(row.url); return slug ? [{ id: `sportscore-${slug}`, slug }] : []; });
    const detailCount = Math.min(3, live.length);
    const details = Array.from({ length: detailCount }, (_, index) => live[(state.detailCursor + index) % live.length]!);
    state.detailCursor = live.length ? (state.detailCursor + detailCount) % live.length : 0;
    for (const item of details) {
      try {
        const base = bySlug.get(item.slug)!;
        const raw = await getJson(`/api/v1/match/?sport=cricket&slug=${encodeURIComponent(item.slug)}`) as { match?: ProviderMatch };
        if (!raw?.match || typeof raw.match !== "object") throw new Error("provider_detail_invalid");
        await upsert({ ...base, ...raw.match, url: base.url }, syncedAt);
        queueExternalSnapshotUpdate(item.id);
      } catch (error) { logEvent("warn", "sportscore.detail.failed", { matchId: item.id, error: error instanceof Error ? error.message : "provider_error" }); }
    }
    state.lastSuccessAt = syncedAt.toISOString(); state.lastError = null;
    logEvent("info", "sportscore.sync.completed", { imported: results.filter(Boolean).length, requestsToday: state.used });
    return { imported: results.filter(Boolean).length, lastSuccessAt: state.lastSuccessAt };
  } catch (error) {
    state.lastError = error instanceof Error ? error.message : "provider_error";
    logEvent("error", "sportscore.sync.failed", { errorCode: state.lastError, requestsToday: state.used });
    throw error;
  } finally { running = false; }
}
export function sportScoreStatus() { if (state.date !== utcDate()) { state.date = utcDate(); state.used = 0; } return { enabled: enabled(), requestsToday: state.used, dailyLimit: limit(), remainingRequests: Math.max(0, limit() - state.used), lastSuccessAt: state.lastSuccessAt, lastAttemptAt: state.lastAttemptAt, lastError: state.lastError, deliveryData: "innings-and-scorecard-snapshots; no validated delivery endpoint", predictions: "closed unless a future provider supplies a validated delivery stream", staleAfterSeconds: Number(process.env.SPORTSCORE_POLL_INTERVAL_SECONDS || 60) * 2 }; }
export function startSportScoreSync() {
  if (!enabled() || timer) return () => undefined;
  const interval = Math.max(60, Number(process.env.SPORTSCORE_POLL_INTERVAL_SECONDS || 60)) * 1000;
  void synchronizeSportScore().catch(() => undefined);
  timer = setInterval(() => { void synchronizeSportScore().catch(() => undefined); }, interval);
  return () => { if (timer) clearInterval(timer); timer = undefined; };
}

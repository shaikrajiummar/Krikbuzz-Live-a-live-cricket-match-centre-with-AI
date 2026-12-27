import { createServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { createMatchWebSocketHub, type ReplayStorage, type WebSocketBall } from "./websocket.js";
import { initialInnings, scoreView } from "./scoring.js";
import { randomUUID } from "node:crypto";
import { prisma } from "./db.js";

const teams = { IND: { name: "India", players: Array.from({ length: 11 }, (_, i) => `I${i}`) }, AUS: { name: "Australia", players: Array.from({ length: 11 }, (_, i) => `A${i}`) } };
function ball(seq: number): WebSocketBall { return { seq, matchId: "demo", innings: 1, cycle: 1, over: "0.1", delivery: { kind: "ball", batterRuns: 1, runs: 1, legal: true, extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 }, wicket: null }, score: scoreView(initialInnings(teams)), createdAt: new Date() }; }
const hubs: Array<{ close: () => void }> = [];
const servers: ReturnType<typeof createServer>[] = [];
const externalMatches: string[] = [];
afterEach(async () => {
  for (const hub of hubs.splice(0)) hub.close();
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  if (externalMatches.length) await prisma.match.deleteMany({ where: { id: { in: externalMatches.splice(0) } } });
});
async function start(storage: ReplayStorage) {
  const server = createServer(); servers.push(server);
  const hub = createMatchWebSocketHub(server, storage); hubs.push(hub);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("No test server address");
  return `ws://127.0.0.1:${address.port}/ws`;
}
function connect(url: string, since: number) { return new WebSocket(`${url}?matchId=demo&since=${since}`); }
function open(socket: WebSocket) { return new Promise<void>((resolve, reject) => { socket.once("open", resolve); socket.once("error", reject); }); }

describe("match WebSocket", () => {
  it("broadcasts every measured ball to 50 clients under one second", async () => {
    const rows = new Map<number, WebSocketBall>();
    const storage: ReplayStorage = { getSequence: async () => Math.max(0, ...rows.keys()), listAfter: async (_id, since, through, limit) => [...rows.values()].filter((b) => b.seq > since && b.seq <= through).slice(0, limit) };
    const url = await start(storage);
    const sockets = Array.from({ length: 50 }, () => connect(url, 0));
    const sequences = sockets.map(() => [] as number[]);
    sockets.forEach((socket, client) => { socket.on("message", (raw) => { const message = JSON.parse(raw.toString()) as { type: string; seq: number }; if (message.type === "ball") sequences[client]!.push(message.seq); }); });
    await Promise.all(sockets.map(open));
    const latencyMs: number[] = [];
    for (let seq = 1; seq <= 20; seq += 1) {
      const event = ball(seq); rows.set(seq, event);
      const started = performance.now(); hubs.at(-1)!.broadcast(event);
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => { clearInterval(check); reject(new Error(`Ball ${seq} did not reach all clients`)); }, 1_000);
        const check = setInterval(() => { if (sequences.every((received) => received.includes(seq))) { clearInterval(check); clearTimeout(timeout); resolve(); } }, 1);
      });
      latencyMs.push(performance.now() - started);
    }
    const expected = Array.from({ length: 20 }, (_, index) => index + 1);
    expect(sequences).toEqual(Array.from({ length: 50 }, () => expected));
    expect(Math.max(...latencyMs)).toBeLessThan(1_000);
    console.log(`WebSocket 50 clients, 20 balls: max publish-to-all latency ${Math.max(...latencyMs).toFixed(1)} ms`);
    for (const socket of sockets) socket.close();
  });

  it("replays in order, buffers live commits, repairs seq gaps, and removes duplicates", async () => {
    const rows = new Map<number, WebSocketBall>([1, 2, 3].map((seq) => [seq, ball(seq)]));
    let releaseReplay!: () => void; let replayStarted!: () => void;
    const wait = new Promise<void>((resolve) => { releaseReplay = resolve; });
    const started = new Promise<void>((resolve) => { replayStarted = resolve; });
    const storage: ReplayStorage = {
      getSequence: async () => Math.max(0, ...rows.keys()),
      listAfter: async (_id, since, through, limit) => { replayStarted(); await wait; return [...rows.values()].filter((b) => b.seq > since && b.seq <= through).slice(0, limit); },
    };
    const url = await start(storage); const socket = connect(url, 0); const received: number[] = [];
    socket.on("message", (raw) => { const message = JSON.parse(raw.toString()) as { type: string; seq: number }; if (message.type === "ball") received.push(message.seq); });
    await open(socket); await started;
    hubs.at(-1)!.broadcast(rows.get(3)!);
    rows.set(4, ball(4)); rows.set(5, ball(5));
    hubs.at(-1)!.broadcast(rows.get(5)!);
    releaseReplay();
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => { clearInterval(check); reject(new Error("Replay timed out")); }, 2_000);
      const check = setInterval(() => { if (received.length === 5) { clearInterval(check); clearTimeout(timeout); resolve(); } if (received.length > 5) { clearInterval(check); clearTimeout(timeout); reject(new Error("Duplicate replay event")); } }, 5);
    });
    hubs.at(-1)!.broadcast(rows.get(4)!);
    expect(received).toEqual([1, 2, 3, 4, 5]);
    console.log("Reconnect replay: 5 ordered deliveries, 1 repaired gap, 0 duplicates");
    socket.close();
  });

  it("rejects a since value ahead of persisted sequence", async () => {
    const url = await start({ getSequence: async () => 2, listAfter: async () => [] });
    const socket = connect(url, 3);
    const message = await new Promise<string>((resolve, reject) => { socket.once("message", (raw) => resolve(raw.toString())); socket.once("error", reject); });
    expect(JSON.parse(message)).toMatchObject({ type: "error", status: 400 });
    socket.terminate();
  });

  it("rejects unconfigured browser origins while allowing non-browser clients", async () => {
    const url = await start({ getSequence: async () => 0, listAfter: async () => [] });
    const socket = new WebSocket(`${url}?matchId=demo&since=0`, { origin: "https://untrusted.example" });
    const status = await new Promise<number | undefined>((resolve) => socket.once("unexpected-response", (_request, response) => resolve(response.statusCode)));
    expect(status).toBe(403);
  });

  it("rejects malformed match IDs and since values", async () => {
    const url = await start({ getSequence: async () => 0, listAfter: async () => [] });
    const invalidMatch = new WebSocket(`${url}?matchId=bad%20id&since=0`);
    const matchError = await new Promise<string>((resolve, reject) => { invalidMatch.once("message", (raw) => resolve(raw.toString())); invalidMatch.once("error", reject); });
    expect(JSON.parse(matchError)).toMatchObject({ type: "error", status: 400 });
    invalidMatch.terminate();
    const invalidSince = new WebSocket(`${url}?matchId=demo&since=1.2`);
    const seqError = await new Promise<string>((resolve, reject) => { invalidSince.once("message", (raw) => resolve(raw.toString())); invalidSince.once("error", reject); });
    expect(JSON.parse(seqError)).toMatchObject({ type: "error", status: 400 });
    invalidSince.terminate();
  });

  it("sends prediction refresh events without advancing the ball replay cursor", async () => {
    const rows = new Map<number, WebSocketBall>();
    const storage: ReplayStorage = {
      getSequence: async () => Math.max(0, ...rows.keys()),
      listAfter: async (_id, since, through, limit) => [...rows.values()].filter((item) => item.seq > since && item.seq <= through).slice(0, limit),
      getSnapshot: async () => [{ type: "prediction_window_open", cycle: 1, innings: 1, over: 1 }, { type: "leaderboard", cycle: 1, leaderboard: [] }],
    };
    const url = await start(storage); const socket = connect(url, 0);
    const events: Array<{ type: string; seq?: number }> = [];
    socket.on("message", (raw) => events.push(JSON.parse(raw.toString()) as { type: string; seq?: number }));
    await open(socket);
    await new Promise<void>((resolve) => {
      const timer = setInterval(() => { if (events.some((event) => event.type === "leaderboard")) { clearInterval(timer); resolve(); } }, 5);
    });
    expect(events.map((event) => event.type)).toEqual(["prediction_window_open", "leaderboard"]);
    hubs.at(-1)!.broadcastEvent("demo", { type: "prediction_locked", cycle: 1, innings: 1, over: 1 });
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
    rows.set(1, ball(1)); hubs.at(-1)!.broadcast(rows.get(1)!);
    await new Promise<void>((resolve) => {
      const timer = setInterval(() => { if (events.some((event) => event.type === "ball")) { clearInterval(timer); resolve(); } }, 5);
    });
    expect(events.filter((event) => event.type === "ball").map((event) => event.seq)).toEqual([1]);
    expect(events.map((event) => event.type)).toContain("prediction_locked");
    socket.close();
  });

  it("reconnects to external score snapshots without trying simulated prediction replay", async () => {
    const id = `sportscore-ws-${randomUUID()}`;
    externalMatches.push(id);
    await prisma.match.create({ data: { id, format: "Cricket", status: "LIVE", source: "EXTERNAL", externalProvider: "SPORTSCORE", externalId: id, teams: { home: { name: "Home" }, away: { name: "Away" } }, externalScore: { homeScore: "24/1", awayScore: "—", statusText: "Live", competition: "Cup", ballCoverage: false } } });
    const server = createServer(); servers.push(server);
    const hub = createMatchWebSocketHub(server); hubs.push(hub);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address(); if (!address || typeof address === "string") throw new Error("No test server address");
    const socket = new WebSocket(`ws://127.0.0.1:${address.port}/ws?matchId=${id}&since=0`);
    const received = new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("External match did not remain connected")), 1_000);
      socket.on("message", raw => { const event = JSON.parse(raw.toString()) as { type: string }; if (event.type === "score_update") { clearTimeout(timer); resolve(event.type); } });
      socket.once("error", reject);
      socket.once("close", (code, reason) => { if (code !== 1000) { clearTimeout(timer); reject(new Error(reason.toString())); } });
    });
    await open(socket);
    await new Promise(resolve => setTimeout(resolve, 20));
    hub.broadcastEvent(id, { type: "score_update", matchId: id });
    expect(await received).toBe("score_update");
    socket.close();
  });
});

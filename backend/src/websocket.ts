import type { Server, IncomingMessage } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { z } from "zod";
import { prisma } from "./db.js";
import { currentPredictionWindow, getLeaderboard } from "./predictions.js";
import type { CommittedBall } from "./simulator.js";
import { originAllowed } from "./origins.js";
import { logEvent } from "./logger.js";
import { safeErrorLabel } from "./safe-error.js";

export type WebSocketBall = CommittedBall;
export interface ReplayStorage {
  getSequence(matchId: string): Promise<number | null>;
  listAfter(matchId: string, since: number, through: number, limit: number): Promise<WebSocketBall[]>;
  getSnapshot?(matchId: string): Promise<Record<string, unknown>[]>;
}
interface Subscription {
  socket: WebSocket;
  matchId: string;
  lastSeq: number;
  replaying: boolean;
  buffered: Map<number, WebSocketBall>;
  pending: Map<number, WebSocketBall>;
  draining: boolean;
  closed: boolean;
}

function closeWithError(socket: WebSocket, status: number, message: string) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "error", status, error: message }));
  socket.close(1008, message.slice(0, 100));
}

function requestValues(req: IncomingMessage) {
  const url = new URL(req.url ?? "/", "http://localhost");
  const matchId = z.string().min(1).max(80).regex(/^[a-zA-Z0-9_-]+$/).safeParse(url.searchParams.get("matchId"));
  const sinceRaw = url.searchParams.get("since") ?? "0";
  const since = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().nonnegative().safe()).safeParse(sinceRaw);
  return { matchId, since };
}

function databaseStorage(): ReplayStorage {
  return {
    async getSequence(matchId) {
      const match = await prisma.match.findUnique({ where: { id: matchId }, select: { sequence: true } });
      return match?.sequence ?? null;
    },
    async listAfter(matchId, since, through, limit) {
      const rows = await prisma.ball.findMany({
        where: { matchId, seq: { gt: since, lte: through } }, orderBy: { seq: "asc" }, take: limit,
        include: { innings: { select: { number: true, cycle: true } } },
      });
      return rows.map((row) => {
        const saved = (row.score && typeof row.score === "object" ? row.score : {}) as Record<string, unknown>;
        const score = { ...saved };
        delete score.state;
        return { seq: row.seq, matchId: row.matchId, innings: row.innings.number, cycle: row.innings.cycle, over: `${row.overNumber}.${row.ballInOver}`, delivery: row.delivery as Record<string, unknown>, score: score as unknown as CommittedBall["score"], commentary: row.commentary, commentarySource: row.commentaryStatus === "AI" ? "ai" as const : "fallback" as const, createdAt: row.createdAt };
      });
    },
    async getSnapshot(matchId) {
      const match = await prisma.match.findUnique({ where: { id: matchId }, select: { source: true } });
      // External score snapshots have no prediction/innings rows. Reconnect can still refresh chat.
      if (match?.source === "EXTERNAL") {
        const chat = await prisma.chatMessage.findMany({ where: { matchId }, include: { user: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 50 });
        return chat.reverse().map((row) => ({ type: "chat_message", message: { id: row.id, matchId, userId: row.userId, name: row.user.name, text: row.body, createdAt: row.createdAt } }));
      }
      const [window, leaderboard, chat, summaries] = await Promise.all([currentPredictionWindow(matchId), getLeaderboard(matchId), prisma.chatMessage.findMany({ where: { matchId }, include: { user: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 50 }), prisma.inningsSummary.findMany({ where: { innings: { matchId } }, include: { innings: true }, orderBy: { createdAt: "desc" } })]);
      return [
        { type: "prediction_window_open", matchId, ...window },
        { type: "leaderboard", ...leaderboard },
        ...chat.reverse().map((row) => ({ type: "chat_message", message: { id: row.id, matchId, userId: row.userId, name: row.user.name, text: row.body, createdAt: row.createdAt } })),
        ...summaries.map((row) => ({ type: "innings_summary", matchId, cycle: row.innings.cycle, innings: row.innings.number, summary: row.content, highlights: row.highlights, source: row.status.toLowerCase() })),
      ];
    },
  };
}

export function createMatchWebSocketHub(server: Server, storage: ReplayStorage = databaseStorage()) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4_096 });
  const subscriptions = new Map<string, Set<Subscription>>();
  const alive = new WeakMap<WebSocket, boolean>();
  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (alive.get(socket) === false) { socket.terminate(); continue; }
      alive.set(socket, false);
      if (socket.readyState === WebSocket.OPEN) socket.ping();
    }
  }, 30_000);
  heartbeat.unref();

  const remove = (sub: Subscription) => {
    sub.closed = true;
    subscriptions.get(sub.matchId)?.delete(sub);
    if (subscriptions.get(sub.matchId)?.size === 0) subscriptions.delete(sub.matchId);
  };
  const send = (sub: Subscription, ball: WebSocketBall) => {
    if (sub.closed || sub.socket.readyState !== WebSocket.OPEN || ball.seq <= sub.lastSeq) return;
    if (ball.seq !== sub.lastSeq + 1) return;
    sub.socket.send(JSON.stringify({ type: "ball", ...ball }));
    sub.lastSeq = ball.seq;
  };
  const backfill = async (sub: Subscription, through: number) => {
    while (!sub.closed && sub.lastSeq < through) {
      const rows = await storage.listAfter(sub.matchId, sub.lastSeq, through, 500);
      if (!rows.length) throw new Error("Delivery sequence gap");
      for (const ball of rows) {
        if (ball.seq <= sub.lastSeq) continue;
        if (ball.seq !== sub.lastSeq + 1) throw new Error("Delivery sequence gap");
        send(sub, ball);
      }
    }
  };
  const drain = async (sub: Subscription) => {
    if (sub.draining || sub.replaying || sub.closed) return;
    sub.draining = true;
    try {
      while (!sub.closed && sub.pending.size) {
        while (sub.pending.has(sub.lastSeq + 1)) {
          const ball = sub.pending.get(sub.lastSeq + 1)!;
          sub.pending.delete(ball.seq); send(sub, ball);
        }
        if (!sub.pending.size) break;
        const next = Math.min(...sub.pending.keys());
        if (next > sub.lastSeq + 1) await backfill(sub, next - 1);
        else sub.pending.delete(next);
      }
    } catch {
      closeWithError(sub.socket, 500, "Unable to replay delivery sequence");
      remove(sub);
    } finally { sub.draining = false; }
  };
  const upgrade = (req: IncomingMessage, socket: import("node:stream").Duplex, head: Buffer) => {
    const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
    if (pathname !== "/ws") { socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n"); socket.destroy(); return; }
    if (!originAllowed(req.headers.origin)) { socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n"); socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  };
  server.on("upgrade", upgrade);
  wss.on("connection", (socket, req) => {
    const { matchId, since } = requestValues(req);
    if (!matchId.success) { closeWithError(socket, 400, "matchId is required and must be valid"); return; }
    if (!since.success) { closeWithError(socket, 400, "since must be a non-negative safe integer"); return; }
    const sub: Subscription = { socket, matchId: matchId.data, lastSeq: since.data, replaying: true, buffered: new Map(), pending: new Map(), draining: false, closed: false };
    const peers = subscriptions.get(sub.matchId) ?? new Set<Subscription>();
    peers.add(sub); subscriptions.set(sub.matchId, peers);
    alive.set(socket, true);
    socket.on("pong", () => alive.set(socket, true));
    logEvent("info", "websocket.connected", { matchId: sub.matchId, since: sub.lastSeq, clients: peers.size });
    socket.on("close", (code) => { logEvent("info", "websocket.disconnected", { matchId: sub.matchId, code, clients: Math.max(0, peers.size - 1) }); remove(sub); });
    socket.on("error", (error) => { logEvent("warn", "websocket.client_error", { matchId: sub.matchId, errorCode: safeErrorLabel(error) }); remove(sub); });
    void (async () => {
      const sequence = await storage.getSequence(sub.matchId);
      if (sequence === null) { closeWithError(socket, 404, "Match not found"); remove(sub); return; }
      if (sub.lastSeq > sequence) { closeWithError(socket, 400, "since is ahead of the match sequence"); remove(sub); return; }
      await backfill(sub, sequence);
      while (sub.buffered.size && !sub.closed) {
        const events = [...sub.buffered.values()].sort((a, b) => a.seq - b.seq);
        sub.buffered.clear();
        for (const ball of events) if (ball.seq > sub.lastSeq) sub.pending.set(ball.seq, ball);
        await drain(sub);
      }
      for (const event of await storage.getSnapshot?.(sub.matchId) ?? []) {
        if (!sub.closed && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event));
      }
      sub.replaying = false;
      await drain(sub);
    })().catch((error) => { logEvent("error", "websocket.replay.failed", { matchId: sub.matchId, errorCode: safeErrorLabel(error) }); closeWithError(socket, 500, "Unable to replay deliveries"); remove(sub); });
  });

  const hub = {
    broadcast(ball: WebSocketBall) {
      for (const sub of subscriptions.get(ball.matchId) ?? []) {
        if (ball.seq <= sub.lastSeq) continue;
        if (sub.replaying) sub.buffered.set(ball.seq, ball);
        else { sub.pending.set(ball.seq, ball); void drain(sub); }
      }
    },
    broadcastEvent(matchId: string, event: Record<string, unknown>) {
      for (const sub of subscriptions.get(matchId) ?? []) {
        if (!sub.closed && sub.socket.readyState === WebSocket.OPEN) sub.socket.send(JSON.stringify(event));
      }
    },
    clientCount() { return [...subscriptions.values()].reduce((total, peers) => total + peers.size, 0); },
    close() { clearInterval(heartbeat); server.off("upgrade", upgrade); for (const peers of subscriptions.values()) for (const sub of peers) sub.socket.close(1001, "Server closing"); wss.close(); },
  };
  activeHub = hub;
  return hub;
}

let activeHub: { broadcast: (ball: WebSocketBall) => void; broadcastEvent: (matchId: string, event: Record<string, unknown>) => void; clientCount: () => number } | null = null;
export function broadcastBall(ball: WebSocketBall) { activeHub?.broadcast(ball); }
export function broadcastMatchEvent(matchId: string, event: Record<string, unknown>) { activeHub?.broadcastEvent(matchId, event); }
export function connectedClientCount() { return activeHub?.clientCount() ?? 0; }

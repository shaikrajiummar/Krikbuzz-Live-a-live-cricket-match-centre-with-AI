import "./env.js";
import { createServer } from "node:http";
import { app } from "./app.js";
import { prisma } from "./db.js";
import { createMatchWebSocketHub } from "./websocket.js";
import { startDemoSimulator } from "./simulator.js";
import { startCommentaryWorker } from "./commentary.js";
import { startSummaryWorker } from "./ai-features.js";
import { logEvent } from "./logger.js";
import { geminiConfigSource } from "./env.js";
import { safeErrorLabel } from "./safe-error.js";
import { startSportScoreSync } from "./sportscore.js";

const port = Number(process.env.PORT ?? 3000);
const server = createServer(app);
const webSocketHub = createMatchWebSocketHub(server);
let stopSimulator = () => {};
let stopCommentary = () => {};
let stopSummaries = () => {};
let stopSportScore = () => {};
server.on("error", (error: NodeJS.ErrnoException) => {
  logEvent("error", error.code === "EADDRINUSE" ? "server.port_in_use" : "server.listen.failed", {
    port,
    errorCode: error.code ?? "listen-error",
    message: error.code === "EADDRINUSE" ? `Port ${port} is already in use. Stop the existing backend or set PORT to another available port.` : "Backend could not bind to its configured port.",
  });
  stopSimulator();
  stopCommentary();
  stopSummaries();
  stopSportScore();
  webSocketHub.close();
  void prisma.$disconnect().finally(() => { process.exitCode = 1; });
});
server.listen(port, () => {
  logEvent("info", "server.started", { port, websocketPath: "/ws", geminiConfigured: Boolean(process.env.GEMINI_API_KEY), geminiModel: process.env.GEMINI_MODEL || "gemini-3.1-flash-lite", geminiConfigSource });
  stopSimulator = startDemoSimulator();
  stopCommentary = startCommentaryWorker();
  stopSummaries = startSummaryWorker();
  stopSportScore = startSportScoreSync();
  void prisma.$queryRaw`SELECT 1`.then(() => logEvent("info", "database.connected")).catch((error) => logEvent("error", "database.connection.failed", { errorCode: safeErrorLabel(error) }));
});
async function shutdown() {
  logEvent("info", "server.shutdown.started", { port });
  stopSimulator();
  stopCommentary();
  stopSummaries();
  stopSportScore();
  webSocketHub.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.$disconnect();
  logEvent("info", "server.shutdown.complete", { port });
}
process.on("SIGINT", () => { void shutdown(); });
process.on("SIGTERM", () => { void shutdown(); });

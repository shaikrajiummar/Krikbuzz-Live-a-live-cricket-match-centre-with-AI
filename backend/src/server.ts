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

const port = Number(process.env.PORT ?? 3000);
const server = createServer(app);
const webSocketHub = createMatchWebSocketHub(server);
const stopSimulator = startDemoSimulator();
const stopCommentary = startCommentaryWorker();
const stopSummaries = startSummaryWorker();
server.listen(port, () => {
  logEvent("info", "server.started", { port, websocketPath: "/ws", geminiConfigured: Boolean(process.env.GEMINI_API_KEY), geminiModel: process.env.GEMINI_MODEL || "gemini-3.1-flash-lite", geminiConfigSource });
  void prisma.$queryRaw`SELECT 1`.then(() => logEvent("info", "database.connected")).catch((error) => logEvent("error", "database.connection.failed", { errorCode: safeErrorLabel(error) }));
});
async function shutdown() {
  logEvent("info", "server.shutdown.started", { port });
  stopSimulator();
  stopCommentary();
  stopSummaries();
  webSocketHub.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.$disconnect();
  logEvent("info", "server.shutdown.complete", { port });
}
process.on("SIGINT", () => { void shutdown(); });
process.on("SIGTERM", () => { void shutdown(); });

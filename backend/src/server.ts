import "./env.js";
import { createServer } from "node:http";
import { app } from "./app.js";
import { prisma } from "./db.js";
import { createMatchWebSocketHub } from "./websocket.js";
import { startDemoSimulator } from "./simulator.js";
import { startCommentaryWorker } from "./commentary.js";
import { startSummaryWorker } from "./ai-features.js";

const port = Number(process.env.PORT ?? 3000);
const server = createServer(app);
createMatchWebSocketHub(server);
const stopSimulator = startDemoSimulator();
const stopCommentary = startCommentaryWorker();
const stopSummaries = startSummaryWorker();
server.listen(port, () => console.log(`Krikbuzz API listening on ${port}`));
async function shutdown() {
  stopSimulator();
  stopCommentary();
  stopSummaries();
  server.close();
  await prisma.$disconnect();
}
process.on("SIGINT", () => { void shutdown(); });
process.on("SIGTERM", () => { void shutdown(); });

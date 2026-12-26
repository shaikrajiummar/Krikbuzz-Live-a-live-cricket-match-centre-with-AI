import "./env.js";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { randomUUID } from "node:crypto";
import { login, signup } from "./auth.js";
import { matchesRouter } from "./matches.js";
import { originAllowed } from "./origins.js";
import { logEvent } from "./logger.js";
import { safeErrorLabel } from "./safe-error.js";
import { adminRouter } from "./admin.js";

export const app = express();
app.use(helmet());
app.use(cors({ origin: (origin, callback) => callback(null, originAllowed(origin)) }));
app.use((req, res, next) => {
  const requestId = randomUUID();
  const startedAt = performance.now();
  res.setHeader("x-request-id", requestId);
  res.once("finish", () => {
    const status = res.statusCode;
    logEvent(status >= 500 ? "error" : status >= 400 ? "warn" : "info", "http.request", {
      requestId,
      method: req.method,
      path: req.originalUrl.split("?", 1)[0],
      status,
      durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
    });
  });
  next();
});
app.use(express.json({ limit: "32kb" }));
app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
app.post("/api/auth/signup", (req, res, next) => { void signup(req, res).catch(next); });
app.post("/api/auth/login", (req, res, next) => { void login(req, res).catch(next); });
app.use("/api/matches", matchesRouter);
app.use("/api/admin", adminRouter);
app.use((_req, res) => res.status(404).json({ error: "Not found" }));
app.use((error: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  void _next;
  const status = typeof error === "object" && error !== null && "status" in error && error.status === 400 ? 400 : 500;
  const errorCode = safeErrorLabel(error);
  logEvent("error", "http.request.error", { requestId: res.getHeader("x-request-id"), method: req.method, path: req.originalUrl.split("?", 1)[0], status, errorCode });
  res.status(status).json({ error: status === 400 ? "Invalid request body" : "Internal server error" });
});

import "./env.js";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { login, signup } from "./auth.js";
import { matchesRouter } from "./matches.js";

export const app = express();
app.use(helmet());
app.use(cors({ origin: "http://localhost:5173" }));
app.use(express.json({ limit: "32kb" }));
app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
app.post("/api/auth/signup", (req, res, next) => { void signup(req, res).catch(next); });
app.post("/api/auth/login", (req, res, next) => { void login(req, res).catch(next); });
app.use("/api/matches", matchesRouter);
app.use((_req, res) => res.status(404).json({ error: "Not found" }));
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  void _next;
  console.error("Request failed");
  const status = typeof error === "object" && error !== null && "status" in error && error.status === 400 ? 400 : 500;
  res.status(status).json({ error: status === 400 ? "Invalid request body" : "Internal server error" });
});

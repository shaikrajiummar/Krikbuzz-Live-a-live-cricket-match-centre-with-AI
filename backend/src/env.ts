import dotenv from "dotenv";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const backendRoot = existsSync(resolve(process.cwd(), "prisma")) ? process.cwd() : resolve(process.cwd(), "backend");
const envPath = resolve(backendRoot, ".env");
const fileValues = existsSync(envPath) ? dotenv.parse(readFileSync(envPath)) : {};
const inheritedGeminiKey = process.env.GEMINI_API_KEY?.trim();
const development = (process.env.NODE_ENV ?? fileValues.NODE_ENV) === "development";
dotenv.config({ path: envPath, override: development, quiet: true });

export const geminiConfigSource = process.env.GEMINI_API_KEY
  ? development || !inheritedGeminiKey ? "backend/.env" : "process environment"
  : "missing";

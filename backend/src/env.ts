import dotenv from "dotenv";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const repositoryRoot = existsSync(resolve(process.cwd(), "frontend")) ? process.cwd() : resolve(process.cwd(), "..");
dotenv.config({ path: [resolve(repositoryRoot, ".env.local"), resolve(repositoryRoot, ".env")], override: false });

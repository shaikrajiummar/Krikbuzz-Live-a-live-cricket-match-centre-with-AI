import dotenv from "dotenv";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, env } from "prisma/config";
import { requireIsolatedTestDatabase } from "./src/test-database.js";

const root = existsSync(resolve(process.cwd(), "frontend")) ? process.cwd() : resolve(process.cwd(), "..");
dotenv.config({ path: [resolve(root, ".env.local"), resolve(root, ".env")], override: false });
const testDatabaseUrl = process.env.TEST_DATABASE_URL ? requireIsolatedTestDatabase(process.env.TEST_DATABASE_URL) : undefined;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.ts" },
  datasource: { url: testDatabaseUrl ?? process.env.DATABASE_URL_UNPOOLED ?? env("DATABASE_URL") },
});

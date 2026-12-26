import dotenv from "dotenv";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, env } from "prisma/config";
import { requireIsolatedTestDatabase } from "./src/test-database.js";

const backendRoot = existsSync(resolve(process.cwd(), "prisma")) ? process.cwd() : resolve(process.cwd(), "backend");
dotenv.config({ path: resolve(backendRoot, ".env"), override: false, quiet: true });
const testDatabaseUrl = process.env.PRISMA_USE_TEST_DATABASE === "true" || process.env.NODE_ENV === "test"
  ? requireIsolatedTestDatabase(process.env.TEST_DATABASE_URL)
  : undefined;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.ts" },
  datasource: { url: testDatabaseUrl ?? process.env.DATABASE_URL_UNPOOLED ?? env("DATABASE_URL") },
});

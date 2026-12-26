import dotenv from "dotenv";
import { resolve } from "node:path";
import { requireIsolatedTestDatabase } from "./test-database.js";
import { randomBytes } from "node:crypto";

dotenv.config({ path: resolve(process.cwd(), ".env"), override: false, quiet: true });
const configured = requireIsolatedTestDatabase(process.env.TEST_DATABASE_URL);

process.env.DATABASE_URL = configured;
process.env.DATABASE_URL_UNPOOLED = configured;
process.env.JWT_SECRET = randomBytes(32).toString("hex");
process.env.JWT_EXPIRES_IN = "1h";

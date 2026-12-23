import "./env.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.js";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL ?? "postgresql://missing:missing@localhost:5432/krikbuzz" });
export const prisma = new PrismaClient({ adapter });

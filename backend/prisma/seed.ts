import "../src/env.js";
import argon2 from "argon2";
import { prisma } from "../src/db.js";

const india = ["Rohit Sharma","Yashasvi Jaiswal","Virat Kohli","Suryakumar Yadav","Hardik Pandya","Rishabh Pant","Ravindra Jadeja","Axar Patel","Kuldeep Yadav","Jasprit Bumrah","Arshdeep Singh"];
const australia = ["Mitchell Marsh","Travis Head","Josh Inglis","Glenn Maxwell","Marcus Stoinis","Tim David","Matthew Wade","Pat Cummins","Mitchell Starc","Adam Zampa","Josh Hazlewood"];

async function seed() {
  await prisma.match.upsert({
    where: { id: "demo" },
    update: {},
    create: { id: "demo", format: "T20", status: "SCHEDULED", teams: { home: { name: "India", code: "IND", players: india }, away: { name: "Australia", code: "AUS", players: australia } } },
  });
  const matchInnings = await prisma.innings.upsert({
    where: { matchId_cycle_number: { matchId: "demo", cycle: 1, number: 1 } }, update: {},
    create: { matchId: "demo", cycle: 1, number: 1, battingTeam: "IND" },
  });
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    const email = process.env.ADMIN_EMAIL.toLowerCase();
    const passwordHash = await argon2.hash(process.env.ADMIN_PASSWORD, { type: argon2.argon2id });
    await prisma.user.upsert({ where: { email }, update: { passwordHash, role: "ADMIN" }, create: { email, passwordHash, name: "Krikbuzz Admin", role: "ADMIN" } });
  }
  console.log(`Seeded demo match with innings ${matchInnings.id}`);
}
seed().catch((error: unknown) => { console.error("Seed failed", error instanceof Error ? error.message : "unknown error"); process.exitCode = 1; }).finally(() => prisma.$disconnect());

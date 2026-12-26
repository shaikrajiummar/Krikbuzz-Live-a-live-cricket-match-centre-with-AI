import argon2 from "argon2";
import jwt from "jsonwebtoken";
import type { SignOptions } from "jsonwebtoken";
import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import "./env.js";
import { prisma } from "./db.js";

const signupSchema = z.object({ email: z.email(), password: z.string().min(8), name: z.string().trim().min(1).max(80) });
const loginSchema = z.object({ email: z.email(), password: z.string().min(1) });
const jwtSecret = () => {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret || secret.length < 32) throw new Error("JWT_SECRET must contain at least 32 characters");
  return secret;
};

function issueToken(user: { id: string; email: string; name: string; role: string }) {
  const expiresIn = (process.env.JWT_EXPIRES_IN ?? "1d") as SignOptions["expiresIn"];
  return jwt.sign({ sub: user.id, role: user.role }, jwtSecret(), { expiresIn });
}

export async function signup(req: Request, res: Response) {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid signup details" });
  const email = parsed.data.email.toLowerCase();
  const exists = await prisma.user.findUnique({ where: { email } });
  if (exists) return res.status(409).json({ error: "Email is already registered" });
  const passwordHash = await argon2.hash(parsed.data.password, { type: argon2.argon2id });
  let user;
  try { user = await prisma.user.create({ data: { email, name: parsed.data.name, passwordHash, role: "FAN" } }); }
  catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") return res.status(409).json({ error: "Email is already registered" });
    throw error;
  }
  return res.status(201).json({ token: issueToken(user), user: { id: user.id, email: user.email, name: user.name, role: user.role } });
}

export async function login(req: Request, res: Response) {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid login details" });
  const user = await prisma.user.findUnique({ where: { email: parsed.data.email.toLowerCase() } });
  if (!user || !(await argon2.verify(user.passwordHash, parsed.data.password))) return res.status(401).json({ error: "Invalid email or password" });
  return res.json({ token: issueToken(user), user: { id: user.id, email: user.email, name: user.name, role: user.role } });
}

export interface AuthRequest extends Request { user?: { id: string; role: string } }
export function authenticate(req: AuthRequest, res: Response, next: NextFunction) {
  const [scheme, token] = (req.header("authorization") ?? "").split(" ");
  if (scheme !== "Bearer" || !token) return res.status(401).json({ error: "Authentication required" });
  try {
    const payload = jwt.verify(token, jwtSecret()) as jwt.JwtPayload & { role: string };
    req.user = { id: String(payload.sub), role: payload.role };
    return next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

export function requireRole(role: "ADMIN" | "FAN") {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: "Authentication required" });
    void prisma.user.findUnique({ where: { id: req.user.id }, select: { role: true } }).then((user) => {
      if (!user) return res.status(401).json({ error: "Account no longer exists" });
      if (user.role !== req.user?.role || user.role !== role) return res.status(403).json({ error: "Insufficient role" });
      return next();
    }).catch(next);
  };
}

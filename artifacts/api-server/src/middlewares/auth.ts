import "../types/express-augmentation";
import { type Request, type Response, type NextFunction } from "express";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const SESSION_COOKIE = "atlas_sess";
const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function parseSessionCookie(
  raw: unknown,
): { userId: number; version: number } | null {
  if (typeof raw !== "string") return null;
  const parts = raw.split(".");
  if (parts.length !== 2) return null;
  const id = Number(parts[0]);
  const version = Number(parts[1]);
  if (!Number.isInteger(id) || id <= 0) return null;
  if (!Number.isInteger(version) || version < 0) return null;
  return { userId: id, version };
}

export async function loadCurrentUser(
  req: Request,
): Promise<{
  id: number;
  email: string;
  displayName: string | null;
  passwordHash: string | null;
  googleSub: string | null;
  welcomedAt: Date | null;
  sessionVersion: number;
} | null> {
  const parsed = parseSessionCookie(req.signedCookies?.[SESSION_COOKIE]);
  if (parsed === null) return null;
  const rows = await db
    .select({
      id: usersTable.id,
      email: usersTable.email,
      displayName: usersTable.displayName,
      passwordHash: usersTable.passwordHash,
      googleSub: usersTable.googleSub,
      welcomedAt: usersTable.welcomedAt,
      sessionVersion: usersTable.sessionVersion,
    })
    .from(usersTable)
    .where(eq(usersTable.id, parsed.userId))
    .limit(1);
  const user = rows[0];
  if (!user) return null;
  if (user.sessionVersion !== parsed.version) return null;
  return user;
}

export async function requireSession(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const user = await loadCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Unauthorized: please log in" });
      return;
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export function setSessionCookie(
  res: Response,
  userId: number,
  sessionVersion: number,
): void {
  res.cookie(SESSION_COOKIE, `${userId}.${sessionVersion}`, {
    httpOnly: true,
    signed: true,
    secure: process.env["NODE_ENV"] === "production",
    sameSite: "lax",
    maxAge: SESSION_MAX_AGE_MS,
    path: "/",
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { path: "/" });
}

export { SESSION_COOKIE };

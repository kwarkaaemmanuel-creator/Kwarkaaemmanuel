import "../types/express-augmentation";
import { type Request, type Response, type NextFunction } from "express";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const SESSION_COOKIE = "atlas_sess";
const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function readUserIdFromCookie(req: Request): number | null {
  const raw = req.signedCookies?.[SESSION_COOKIE];
  if (typeof raw !== "string") return null;
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) return null;
  return id;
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
} | null> {
  const userId = readUserIdFromCookie(req);
  if (userId === null) return null;
  const rows = await db
    .select({
      id: usersTable.id,
      email: usersTable.email,
      displayName: usersTable.displayName,
      passwordHash: usersTable.passwordHash,
      googleSub: usersTable.googleSub,
      welcomedAt: usersTable.welcomedAt,
    })
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);
  return rows[0] ?? null;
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

export function setSessionCookie(res: Response, userId: number): void {
  res.cookie(SESSION_COOKIE, String(userId), {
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

import { Router, type IRouter } from "express";
import bcrypt from "bcryptjs";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import {
  clearSessionCookie,
  loadCurrentUser,
  setSessionCookie,
} from "../middlewares/auth";
import { loginRateLimit } from "../middlewares/rate-limit";

const router: IRouter = Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LEN = 8;
const MAX_PASSWORD_LEN = 200;
const MAX_EMAIL_LEN = 254;
const MAX_DISPLAY_NAME_LEN = 80;

function normalizeEmail(email: unknown): string | null {
  if (typeof email !== "string") return null;
  const trimmed = email.trim().toLowerCase();
  if (trimmed.length === 0 || trimmed.length > MAX_EMAIL_LEN) return null;
  if (!EMAIL_RE.test(trimmed)) return null;
  return trimmed;
}

function publicUser(user: {
  id: number;
  email: string;
  displayName: string | null;
}): { id: number; email: string; displayName: string | null } {
  return { id: user.id, email: user.email, displayName: user.displayName };
}

router.get("/auth/status", async (req, res, next): Promise<void> => {
  try {
    const user = await loadCurrentUser(req);
    if (!user) {
      res.json({ authenticated: false });
      return;
    }
    res.json({ authenticated: true, user: publicUser(user) });
  } catch (err) {
    next(err);
  }
});

router.post("/auth/login", loginRateLimit, async (req, res, next): Promise<void> => {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;
    if (!email) {
      res.status(400).json({ error: "Please enter a valid email address." });
      return;
    }
    if (
      typeof password !== "string" ||
      password.length === 0 ||
      password.length > MAX_PASSWORD_LEN
    ) {
      res.status(400).json({ error: "Please enter a valid password." });
      return;
    }
    const rows = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.email, email))
      .limit(1);
    const user = rows[0];
    if (!user) {
      res.status(401).json({ error: "Incorrect email or password." });
      return;
    }
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      res.status(401).json({ error: "Incorrect email or password." });
      return;
    }
    setSessionCookie(res, user.id);
    res.json({ authenticated: true, user: publicUser(user) });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/auth/signup",
  loginRateLimit,
  async (req, res, next): Promise<void> => {
    try {
      const email = normalizeEmail(req.body?.email);
      const password = req.body?.password;
      const displayNameRaw = req.body?.displayName;

      if (!email) {
        res.status(400).json({ error: "Please enter a valid email address." });
        return;
      }
      if (
        typeof password !== "string" ||
        password.length < MIN_PASSWORD_LEN ||
        password.length > MAX_PASSWORD_LEN
      ) {
        res.status(400).json({
          error: `Password must be between ${MIN_PASSWORD_LEN} and ${MAX_PASSWORD_LEN} characters.`,
        });
        return;
      }

      let displayName: string | null = null;
      if (displayNameRaw !== undefined && displayNameRaw !== null) {
        if (typeof displayNameRaw !== "string") {
          res.status(400).json({ error: "Display name must be a string." });
          return;
        }
        const trimmed = displayNameRaw.trim();
        if (trimmed.length > MAX_DISPLAY_NAME_LEN) {
          res.status(400).json({ error: "Display name is too long." });
          return;
        }
        displayName = trimmed.length === 0 ? null : trimmed;
      }

      const existing = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.email, email))
        .limit(1);
      if (existing.length > 0) {
        res
          .status(409)
          .json({ error: "An account with that email already exists." });
        return;
      }

      const passwordHash = await bcrypt.hash(password, 12);

      try {
        const [created] = await db
          .insert(usersTable)
          .values({ email, passwordHash, displayName })
          .returning();
        if (!created) {
          res.status(500).json({ error: "Could not create account." });
          return;
        }
        setSessionCookie(res, created.id);
        res.status(201).json({ authenticated: true, user: publicUser(created) });
      } catch (err) {
        if ((err as { code?: string })?.code === "23505") {
          res
            .status(409)
            .json({ error: "An account with that email already exists." });
          return;
        }
        throw err;
      }
    } catch (err) {
      next(err);
    }
  },
);

router.post("/auth/logout", (_req, res): void => {
  clearSessionCookie(res);
  res.json({ authenticated: false });
});

export default router;

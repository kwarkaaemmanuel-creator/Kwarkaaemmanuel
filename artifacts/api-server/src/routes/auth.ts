import { Router, type IRouter, type Request } from "express";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { db, usersTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import {
  clearSessionCookie,
  loadCurrentUser,
  requireSession,
  setSessionCookie,
} from "../middlewares/auth";
import { loginRateLimit } from "../middlewares/rate-limit";

const router: IRouter = Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LEN = 8;
const MAX_PASSWORD_LEN = 200;
const MAX_EMAIL_LEN = 254;
const MAX_DISPLAY_NAME_LEN = 80;

const GOOGLE_CLIENT_ID = process.env["GOOGLE_OAUTH_CLIENT_ID"];
const GOOGLE_CLIENT_SECRET = process.env["GOOGLE_OAUTH_CLIENT_SECRET"];
const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_ENDPOINT =
  "https://openidconnect.googleapis.com/v1/userinfo";
const OAUTH_STATE_COOKIE = "atlas_oauth_state";
const OAUTH_STATE_MAX_AGE_MS = 10 * 60 * 1000;
const POST_LOGIN_REDIRECT = "/";

function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; cause?: { code?: string } };
  return e.code === "23505" || e.cause?.code === "23505";
}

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
  passwordHash: string | null;
  googleSub: string | null;
  welcomedAt: Date | null;
  sessionVersion?: number;
}): {
  id: number;
  email: string;
  displayName: string | null;
  hasPassword: boolean;
  googleEmail: string | null;
  welcomedAt: string | null;
} {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    hasPassword: user.passwordHash !== null,
    googleEmail: user.googleSub !== null ? user.email : null,
    welcomedAt: user.welcomedAt ? user.welcomedAt.toISOString() : null,
  };
}

function getGoogleRedirectUri(req: Request): string {
  const override = process.env["GOOGLE_OAUTH_REDIRECT_URL"];
  if (override) return override;
  const replitDomain = process.env["REPLIT_DEV_DOMAIN"];
  if (replitDomain) {
    return `https://${replitDomain}/api/auth/google/callback`;
  }
  const host = req.get("host");
  const proto =
    (req.headers["x-forwarded-proto"] as string | undefined) ?? req.protocol;
  return `${proto}://${host}/api/auth/google/callback`;
}

function redirectWithError(res: import("express").Response, error: string): void {
  const url = `${POST_LOGIN_REDIRECT}?auth_error=${encodeURIComponent(error)}`;
  res.redirect(url);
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
    if (!user || !user.passwordHash) {
      res.status(401).json({ error: "Incorrect email or password." });
      return;
    }
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      res.status(401).json({ error: "Incorrect email or password." });
      return;
    }
    setSessionCookie(res, user.id, user.sessionVersion);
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
        setSessionCookie(res, created.id, created.sessionVersion);
        res.status(201).json({ authenticated: true, user: publicUser(created) });
      } catch (err) {
        if (isUniqueViolation(err)) {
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

router.patch(
  "/auth/me",
  requireSession,
  async (req, res, next): Promise<void> => {
    try {
      const userId = req.user!.id;
      const body = req.body;
      if (!body || typeof body !== "object" || !("displayName" in body)) {
        res.status(400).json({ error: "displayName is required." });
        return;
      }
      const raw = body.displayName;
      let displayName: string | null;
      if (raw === null) {
        displayName = null;
      } else if (typeof raw !== "string") {
        res.status(400).json({ error: "Display name must be a string or null." });
        return;
      } else {
        const trimmed = raw.trim();
        if (trimmed.length > MAX_DISPLAY_NAME_LEN) {
          res.status(400).json({ error: "Display name is too long." });
          return;
        }
        displayName = trimmed.length === 0 ? null : trimmed;
      }

      const updated = await db
        .update(usersTable)
        .set({ displayName })
        .where(eq(usersTable.id, userId))
        .returning({
          id: usersTable.id,
          email: usersTable.email,
          displayName: usersTable.displayName,
          passwordHash: usersTable.passwordHash,
          googleSub: usersTable.googleSub,
          welcomedAt: usersTable.welcomedAt,
        });
      const row = updated[0];
      if (!row) {
        res.status(401).json({ error: "Unauthorized: please log in" });
        return;
      }
      res.json(publicUser(row));
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/auth/change-password",
  loginRateLimit,
  requireSession,
  async (req, res, next): Promise<void> => {
    try {
      const userId = req.user!.id;
      const currentPassword = req.body?.currentPassword;
      const newPassword = req.body?.newPassword;

      if (
        typeof currentPassword !== "string" ||
        currentPassword.length === 0 ||
        currentPassword.length > MAX_PASSWORD_LEN
      ) {
        res.status(400).json({ error: "Please enter your current password." });
        return;
      }
      if (
        typeof newPassword !== "string" ||
        newPassword.length < MIN_PASSWORD_LEN ||
        newPassword.length > MAX_PASSWORD_LEN
      ) {
        res.status(400).json({
          error: `New password must be between ${MIN_PASSWORD_LEN} and ${MAX_PASSWORD_LEN} characters.`,
        });
        return;
      }

      const rows = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .limit(1);
      const user = rows[0];
      if (!user) {
        res.status(401).json({ error: "Unauthorized: please log in" });
        return;
      }
      if (!user.passwordHash) {
        res.status(400).json({
          error:
            "This account does not have a password set. Use Google sign-in or set a password first.",
        });
        return;
      }

      const ok = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!ok) {
        res.status(401).json({ error: "Current password is incorrect." });
        return;
      }

      const samePassword = await bcrypt.compare(newPassword, user.passwordHash);
      if (samePassword) {
        res
          .status(400)
          .json({ error: "New password must be different from the current one." });
        return;
      }

      const passwordHash = await bcrypt.hash(newPassword, 12);
      // Increment session_version atomically in SQL so two concurrent
      // password-change requests for the same account can never collide
      // on the same "next" version.
      const updated = await db
        .update(usersTable)
        .set({
          passwordHash,
          sessionVersion: sql`${usersTable.sessionVersion} + 1`,
        })
        .where(eq(usersTable.id, userId))
        .returning({
          id: usersTable.id,
          sessionVersion: usersTable.sessionVersion,
        });
      const row = updated[0];
      if (!row) {
        res.status(401).json({ error: "Unauthorized: please log in" });
        return;
      }
      // Re-issue the cookie for the current device with the new session
      // version so this browser stays signed in. Other devices' cookies
      // still embed the old version and will be rejected on next request.
      setSessionCookie(res, row.id, row.sessionVersion);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/auth/change-email",
  loginRateLimit,
  requireSession,
  async (req, res, next): Promise<void> => {
    try {
      const userId = req.user!.id;
      const currentPassword = req.body?.currentPassword;
      const newEmail = normalizeEmail(req.body?.newEmail);

      if (
        typeof currentPassword !== "string" ||
        currentPassword.length === 0 ||
        currentPassword.length > MAX_PASSWORD_LEN
      ) {
        res.status(400).json({ error: "Please enter your current password." });
        return;
      }
      if (!newEmail) {
        res.status(400).json({ error: "Please enter a valid email address." });
        return;
      }

      const rows = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .limit(1);
      const user = rows[0];
      if (!user) {
        res.status(401).json({ error: "Unauthorized: please log in" });
        return;
      }
      if (!user.passwordHash) {
        res.status(400).json({
          error:
            "This account signs in with Google, so its email is managed there.",
        });
        return;
      }

      const ok = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!ok) {
        res.status(401).json({ error: "Current password is incorrect." });
        return;
      }

      if (newEmail === user.email) {
        res
          .status(400)
          .json({ error: "New email must be different from your current one." });
        return;
      }

      try {
        const updated = await db
          .update(usersTable)
          .set({ email: newEmail })
          .where(eq(usersTable.id, userId))
          .returning();
        const row = updated[0];
        if (!row) {
          res.status(401).json({ error: "Unauthorized: please log in" });
          return;
        }
        res.json(publicUser(row));
      } catch (err) {
        if (isUniqueViolation(err)) {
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

router.post(
  "/auth/set-password",
  loginRateLimit,
  requireSession,
  async (req, res, next): Promise<void> => {
    try {
      const userId = req.user!.id;
      const newPassword = req.body?.newPassword;

      if (
        typeof newPassword !== "string" ||
        newPassword.length < MIN_PASSWORD_LEN ||
        newPassword.length > MAX_PASSWORD_LEN
      ) {
        res.status(400).json({
          error: `Password must be between ${MIN_PASSWORD_LEN} and ${MAX_PASSWORD_LEN} characters.`,
        });
        return;
      }

      const rows = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .limit(1);
      const user = rows[0];
      if (!user) {
        res.status(401).json({ error: "Unauthorized: please log in" });
        return;
      }
      if (user.passwordHash) {
        res.status(409).json({
          error:
            "A password is already set on this account. Use change password instead.",
        });
        return;
      }

      const passwordHash = await bcrypt.hash(newPassword, 12);
      await db
        .update(usersTable)
        .set({ passwordHash })
        .where(eq(usersTable.id, userId));
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/auth/google",
  requireSession,
  async (req, res, next): Promise<void> => {
    try {
      const userId = req.user!.id;
      const rows = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .limit(1);
      const user = rows[0];
      if (!user) {
        res.status(401).json({ error: "Unauthorized: please log in" });
        return;
      }
      if (!user.googleSub) {
        res.json(publicUser(user));
        return;
      }
      if (!user.passwordHash) {
        res.status(400).json({
          error:
            "Set a password before disconnecting Google so you don't lock yourself out.",
        });
        return;
      }
      const updated = await db
        .update(usersTable)
        .set({ googleSub: null })
        .where(eq(usersTable.id, userId))
        .returning();
      const row = updated[0];
      if (!row) {
        res.status(401).json({ error: "Unauthorized: please log in" });
        return;
      }
      res.json(publicUser(row));
    } catch (err) {
      next(err);
    }
  },
);

router.get("/auth/google/start", (req, res, next): void => {
  try {
    if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
      res
        .status(503)
        .send(
          "Google sign-in is not configured. Please set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET.",
        );
      return;
    }
    const state = crypto.randomBytes(24).toString("base64url");
    res.cookie(OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      signed: true,
      secure: process.env["NODE_ENV"] === "production",
      sameSite: "lax",
      maxAge: OAUTH_STATE_MAX_AGE_MS,
      path: "/",
    });
    const url = new URL(GOOGLE_AUTH_ENDPOINT);
    url.searchParams.set("client_id", GOOGLE_CLIENT_ID);
    url.searchParams.set("redirect_uri", getGoogleRedirectUri(req));
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("state", state);
    url.searchParams.set("access_type", "online");
    url.searchParams.set("prompt", "select_account");
    res.redirect(url.toString());
  } catch (err) {
    next(err);
  }
});

router.get(
  "/auth/google/callback",
  async (req, res, next): Promise<void> => {
    try {
      if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
        res.status(503).send("Google sign-in is not configured.");
        return;
      }

      const stateCookie =
        typeof req.signedCookies?.[OAUTH_STATE_COOKIE] === "string"
          ? (req.signedCookies[OAUTH_STATE_COOKIE] as string)
          : null;
      res.clearCookie(OAUTH_STATE_COOKIE, { path: "/" });

      if (typeof req.query["error"] === "string") {
        redirectWithError(res, "google");
        return;
      }

      const code =
        typeof req.query["code"] === "string" ? req.query["code"] : null;
      const stateQuery =
        typeof req.query["state"] === "string" ? req.query["state"] : null;

      if (
        !code ||
        !stateQuery ||
        !stateCookie ||
        stateQuery.length !== stateCookie.length ||
        !crypto.timingSafeEqual(
          Buffer.from(stateQuery),
          Buffer.from(stateCookie),
        )
      ) {
        redirectWithError(res, "google");
        return;
      }

      const tokenRes = await fetch(GOOGLE_TOKEN_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: GOOGLE_CLIENT_ID,
          client_secret: GOOGLE_CLIENT_SECRET,
          redirect_uri: getGoogleRedirectUri(req),
          grant_type: "authorization_code",
        }),
      });
      if (!tokenRes.ok) {
        redirectWithError(res, "google");
        return;
      }
      const tokens = (await tokenRes.json()) as {
        access_token?: string;
        id_token?: string;
      };
      if (!tokens.access_token) {
        redirectWithError(res, "google");
        return;
      }

      const userinfoRes = await fetch(GOOGLE_USERINFO_ENDPOINT, {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      if (!userinfoRes.ok) {
        redirectWithError(res, "google");
        return;
      }
      const profile = (await userinfoRes.json()) as {
        sub?: string;
        email?: string;
        email_verified?: boolean;
        name?: string;
      };
      if (
        !profile.sub ||
        !profile.email ||
        profile.email_verified !== true
      ) {
        redirectWithError(res, "google");
        return;
      }

      const email = profile.email.toLowerCase();
      const incomingDisplayName =
        typeof profile.name === "string" && profile.name.trim().length > 0
          ? profile.name.trim().slice(0, MAX_DISPLAY_NAME_LEN)
          : null;

      const bySub = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.googleSub, profile.sub))
        .limit(1);
      let user = bySub[0];

      if (!user) {
        const byEmail = await db
          .select()
          .from(usersTable)
          .where(eq(usersTable.email, email))
          .limit(1);
        const existing = byEmail[0];
        if (existing) {
          const updated = await db
            .update(usersTable)
            .set({
              googleSub: profile.sub,
              displayName: existing.displayName ?? incomingDisplayName,
            })
            .where(eq(usersTable.id, existing.id))
            .returning();
          user = updated[0] ?? existing;
        } else {
          try {
            const inserted = await db
              .insert(usersTable)
              .values({
                email,
                googleSub: profile.sub,
                displayName: incomingDisplayName,
                passwordHash: null,
              })
              .returning();
            user = inserted[0];
          } catch (err) {
            if ((err as { code?: string })?.code === "23505") {
              const retry = await db
                .select()
                .from(usersTable)
                .where(eq(usersTable.email, email))
                .limit(1);
              user = retry[0];
            } else {
              throw err;
            }
          }
        }
      }

      if (!user) {
        redirectWithError(res, "google");
        return;
      }

      setSessionCookie(res, user.id, user.sessionVersion);
      res.redirect(POST_LOGIN_REDIRECT);
    } catch (err) {
      next(err);
    }
  },
);

export default router;

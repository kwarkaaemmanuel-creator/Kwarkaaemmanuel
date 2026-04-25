import { Router, type IRouter } from "express";
import { SESSION_COOKIE, SESSION_VALUE } from "../middlewares/auth";
import { loginRateLimit } from "../middlewares/rate-limit";

const APP_PASSWORD = process.env["APP_PASSWORD"];

if (!APP_PASSWORD) {
  throw new Error("APP_PASSWORD environment variable must be set");
}

const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const router: IRouter = Router();

router.get("/auth/status", (req, res): void => {
  const isAuthed = req.signedCookies?.[SESSION_COOKIE] === SESSION_VALUE;
  res.json({ authenticated: isAuthed });
});

router.post("/auth/login", loginRateLimit, (req, res): void => {
  const { password } = req.body ?? {};
  if (typeof password !== "string" || password !== APP_PASSWORD) {
    res.status(401).json({ error: "Invalid password" });
    return;
  }
  res.cookie(SESSION_COOKIE, SESSION_VALUE, {
    httpOnly: true,
    signed: true,
    secure: process.env["NODE_ENV"] === "production",
    sameSite: "lax",
    maxAge: SESSION_MAX_AGE_MS,
    path: "/",
  });
  res.json({ authenticated: true });
});

router.post("/auth/logout", (_req, res): void => {
  res.clearCookie(SESSION_COOKIE, { path: "/" });
  res.json({ authenticated: false });
});

export default router;

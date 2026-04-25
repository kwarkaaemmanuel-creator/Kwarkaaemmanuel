import { type Request, type Response, type NextFunction } from "express";

const SESSION_COOKIE = "atlas_sess";
const SESSION_VALUE = "ok";

export function requireSession(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const sessionVal = req.signedCookies?.[SESSION_COOKIE];
  if (sessionVal !== SESSION_VALUE) {
    res.status(401).json({ error: "Unauthorized: please log in" });
    return;
  }
  next();
}

export { SESSION_COOKIE, SESSION_VALUE };

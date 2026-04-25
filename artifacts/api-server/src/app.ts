import express, { type Express } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import router, { healthRouter } from "./routes";
import authRouter from "./routes/auth";
import { logger } from "./lib/logger";
import { requireSession } from "./middlewares/auth";
import { generalRateLimit } from "./middlewares/rate-limit";

const SESSION_SECRET = process.env["SESSION_SECRET"];
if (!SESSION_SECRET) {
  throw new Error("SESSION_SECRET environment variable must be set");
}

const ALLOWED_ORIGIN = process.env["REPLIT_DEV_DOMAIN"]
  ? `https://${process.env["REPLIT_DEV_DOMAIN"]}`
  : undefined;

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

app.use(
  cors({
    origin: ALLOWED_ORIGIN ?? false,
    credentials: true,
  }),
);

app.use(express.json({ limit: "50kb" }));
app.use(express.urlencoded({ extended: true, limit: "50kb" }));
app.use(cookieParser(SESSION_SECRET));

app.use(generalRateLimit);

app.use("/api", healthRouter);
app.use("/api", authRouter);
app.use("/api", requireSession, router);

export default app;

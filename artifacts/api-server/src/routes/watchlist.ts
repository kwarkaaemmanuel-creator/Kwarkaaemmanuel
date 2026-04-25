import { Router, type IRouter } from "express";
import { db, watchlistTable } from "@workspace/db";
import { desc, eq, sql } from "drizzle-orm";
import {
  AddWatchlistItemBody,
  DeleteWatchlistItemParams,
  ListWatchlistResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();

const TICKER_RE = /^[A-Z][A-Z0-9.\-]{0,11}$/;
const MAX_WATCHLIST_ITEMS = 100;

router.get("/watchlist", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(watchlistTable)
    .orderBy(desc(watchlistTable.addedAt));
  res.json(ListWatchlistResponse.parse(rows));
});

router.post("/watchlist", async (req, res): Promise<void> => {
  const parsed = AddWatchlistItemBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const ticker = parsed.data.ticker.trim().toUpperCase();
  if (!TICKER_RE.test(ticker)) {
    res.status(400).json({ error: "Invalid ticker format." });
    return;
  }

  const existing = await db
    .select()
    .from(watchlistTable)
    .where(eq(watchlistTable.ticker, ticker))
    .limit(1);
  if (existing.length > 0) {
    res.status(201).json(existing[0]);
    return;
  }

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(watchlistTable);
  if (count >= MAX_WATCHLIST_ITEMS) {
    res.status(400).json({
      error: `Watchlist limit reached (${MAX_WATCHLIST_ITEMS}). Remove items before adding more.`,
    });
    return;
  }

  try {
    const [row] = await db
      .insert(watchlistTable)
      .values({ ticker, notes: parsed.data.notes ?? null })
      .returning();
    res.status(201).json(row);
  } catch (err) {
    if ((err as { code?: string })?.code === "23505") {
      const again = await db
        .select()
        .from(watchlistTable)
        .where(eq(watchlistTable.ticker, ticker))
        .limit(1);
      if (again.length > 0) {
        res.status(201).json(again[0]);
        return;
      }
    }
    throw err;
  }
});

router.delete("/watchlist/:id", async (req, res): Promise<void> => {
  const params = DeleteWatchlistItemParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  await db.delete(watchlistTable).where(eq(watchlistTable.id, params.data.id));
  res.sendStatus(204);
});

export default router;

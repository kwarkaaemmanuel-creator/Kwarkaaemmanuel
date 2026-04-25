import { Router, type IRouter } from "express";
import { db, watchlistTable } from "@workspace/db";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  AddWatchlistItemBody,
  DeleteWatchlistItemParams,
  ListWatchlistResponse,
  ListWatchlistResponseItem,
  UpdateWatchlistItemBody,
  UpdateWatchlistItemParams,
  UpdateWatchlistItemResponse,
} from "@workspace/api-zod";
import { fetchEarningsInfo } from "../lib/stocks";

const router: IRouter = Router();

const TICKER_RE = /^[A-Z][A-Z0-9.\-]{0,11}$/;
const MAX_WATCHLIST_ITEMS = 100;

router.get("/watchlist", async (req, res): Promise<void> => {
  const userId = req.user!.id;
  const rows = await db
    .select()
    .from(watchlistTable)
    .where(eq(watchlistTable.userId, userId))
    .orderBy(desc(watchlistTable.addedAt));

  const earningsResults = await Promise.allSettled(
    rows.map((r) => fetchEarningsInfo(r.ticker)),
  );
  const enriched = rows.map((row, i) => {
    const result = earningsResults[i];
    if (result.status === "fulfilled") {
      return {
        ...row,
        nextEarningsDate: result.value.nextEarningsDate,
        isEarningsDateEstimate: result.value.isEarningsDateEstimate,
      };
    }
    return { ...row, nextEarningsDate: null, isEarningsDateEstimate: null };
  });

  res.json(ListWatchlistResponse.parse(enriched));
});

router.post("/watchlist", async (req, res): Promise<void> => {
  const userId = req.user!.id;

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
    .where(
      and(eq(watchlistTable.userId, userId), eq(watchlistTable.ticker, ticker)),
    )
    .limit(1);
  if (existing.length > 0) {
    res.status(201).json(ListWatchlistResponseItem.parse(existing[0]));
    return;
  }

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(watchlistTable)
    .where(eq(watchlistTable.userId, userId));
  if (count >= MAX_WATCHLIST_ITEMS) {
    res.status(400).json({
      error: `Watchlist limit reached (${MAX_WATCHLIST_ITEMS}). Remove items before adding more.`,
    });
    return;
  }

  try {
    const rawTag = parsed.data.tag;
    const tag =
      rawTag === undefined || rawTag === null
        ? null
        : rawTag.trim() === ""
          ? null
          : rawTag.trim();
    const [row] = await db
      .insert(watchlistTable)
      .values({
        userId,
        ticker,
        notes: parsed.data.notes ?? null,
        tag,
      })
      .returning();
    res.status(201).json(ListWatchlistResponseItem.parse(row));
  } catch (err) {
    if ((err as { code?: string })?.code === "23505") {
      const again = await db
        .select()
        .from(watchlistTable)
        .where(
          and(
            eq(watchlistTable.userId, userId),
            eq(watchlistTable.ticker, ticker),
          ),
        )
        .limit(1);
      if (again.length > 0) {
        res.status(201).json(ListWatchlistResponseItem.parse(again[0]));
        return;
      }
    }
    throw err;
  }
});

router.patch("/watchlist/:id", async (req, res): Promise<void> => {
  const userId = req.user!.id;
  const params = UpdateWatchlistItemParams.safeParse(req.params);
  const body = UpdateWatchlistItemBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid request" });
    return;
  }

  const updates: { notes?: string | null; tag?: string | null } = {};
  if (Object.prototype.hasOwnProperty.call(body.data, "notes")) {
    const v = body.data.notes;
    updates.notes = v === undefined || v === null ? null : v;
  }
  if (Object.prototype.hasOwnProperty.call(body.data, "tag")) {
    const v = body.data.tag;
    updates.tag =
      v === undefined || v === null ? null : v.trim() === "" ? null : v.trim();
  }

  if (Object.keys(updates).length === 0) {
    const [existing] = await db
      .select()
      .from(watchlistTable)
      .where(
        and(
          eq(watchlistTable.id, params.data.id),
          eq(watchlistTable.userId, userId),
        ),
      )
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json(UpdateWatchlistItemResponse.parse(existing));
    return;
  }

  const [row] = await db
    .update(watchlistTable)
    .set(updates)
    .where(
      and(
        eq(watchlistTable.id, params.data.id),
        eq(watchlistTable.userId, userId),
      ),
    )
    .returning();
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(UpdateWatchlistItemResponse.parse(row));
});

router.delete("/watchlist/:id", async (req, res): Promise<void> => {
  const userId = req.user!.id;
  const params = DeleteWatchlistItemParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  await db
    .delete(watchlistTable)
    .where(
      and(
        eq(watchlistTable.id, params.data.id),
        eq(watchlistTable.userId, userId),
      ),
    );
  res.sendStatus(204);
});

export default router;

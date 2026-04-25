import { Router, type IRouter } from "express";
import {
  db,
  eventsTable,
  tasksTable,
  transactionsTable,
  inboxMessagesTable,
  watchlistTable,
} from "@workspace/db";
import { and, asc, desc, eq, gte, ne } from "drizzle-orm";
import { GetDashboardSummaryResponse } from "@workspace/api-zod";
import { aiRateLimit } from "../middlewares/rate-limit";
import { generateText } from "../lib/anthropic";
import {
  ASSISTANT_SYSTEM,
  buildAssistantContext,
  hasAnyUserData,
  EMPTY_BRIEFING_MESSAGE,
} from "../lib/context";
import { fetchEarningsInfo } from "../lib/stocks";

const router: IRouter = Router();

router.get("/dashboard/summary", async (req, res): Promise<void> => {
  const userId = req.user!.id;
  const now = new Date();
  const startOfDay = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  );
  const endOfDay = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
  );
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const [
    allEvents,
    allTasks,
    monthTxns,
    allRecentTxns,
    unreadMsgs,
    nextEvents,
    watchlistRows,
  ] = await Promise.all([
    db
      .select()
      .from(eventsTable)
      .where(
        and(eq(eventsTable.userId, userId), gte(eventsTable.startsAt, now)),
      ),
    db
      .select()
      .from(tasksTable)
      .where(eq(tasksTable.userId, userId)),
    db
      .select()
      .from(transactionsTable)
      .where(
        and(
          eq(transactionsTable.userId, userId),
          gte(transactionsTable.occurredAt, startOfMonth),
        ),
      ),
    db
      .select()
      .from(transactionsTable)
      .where(eq(transactionsTable.userId, userId))
      .orderBy(desc(transactionsTable.occurredAt))
      .limit(5),
    db
      .select()
      .from(inboxMessagesTable)
      .where(
        and(
          eq(inboxMessagesTable.userId, userId),
          ne(inboxMessagesTable.status, "replied"),
        ),
      ),
    db
      .select()
      .from(eventsTable)
      .where(
        and(eq(eventsTable.userId, userId), gte(eventsTable.startsAt, now)),
      )
      .orderBy(asc(eventsTable.startsAt))
      .limit(1),
    db
      .select({ ticker: watchlistTable.ticker })
      .from(watchlistTable)
      .where(eq(watchlistTable.userId, userId)),
  ]);

  // End of the 7th day after today (exclusive cutoff at midnight of day 8).
  // Compared on a calendar-day basis so an earnings release at any time
  // during the 7th day still counts, mirroring the watchlist badge logic.
  const cutoffExclusive = new Date(startOfDay);
  cutoffExclusive.setDate(cutoffExclusive.getDate() + 8);
  const earningsResults = await Promise.allSettled(
    watchlistRows.map((w) => fetchEarningsInfo(w.ticker)),
  );
  let earningsThisWeek = 0;
  for (const r of earningsResults) {
    if (r.status !== "fulfilled") continue;
    const d = r.value.nextEarningsDate;
    if (
      d &&
      d.getTime() >= startOfDay.getTime() &&
      d.getTime() < cutoffExclusive.getTime()
    ) {
      earningsThisWeek += 1;
    }
  }

  const tasksDueToday = allTasks.filter(
    (t) =>
      !t.completed &&
      t.dueAt &&
      t.dueAt >= startOfDay &&
      t.dueAt < endOfDay,
  ).length;
  const tasksOverdue = allTasks.filter(
    (t) => !t.completed && t.dueAt && t.dueAt < startOfDay,
  ).length;
  const openTasks = allTasks.filter((t) => !t.completed).length;

  let monthIncome = 0;
  let monthExpenses = 0;
  const categoryMap = new Map<string, number>();
  for (const t of monthTxns) {
    if (t.kind === "income") monthIncome += t.amount;
    else {
      monthExpenses += t.amount;
      const cat = t.category ?? "Other";
      categoryMap.set(cat, (categoryMap.get(cat) ?? 0) + t.amount);
    }
  }
  const topCategories = Array.from(categoryMap.entries())
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);

  const summary = {
    upcomingEvents: allEvents.length,
    tasksDueToday,
    tasksOverdue,
    openTasks,
    unreadMessages: unreadMsgs.length,
    monthIncome,
    monthExpenses,
    monthNet: monthIncome - monthExpenses,
    earningsThisWeek,
    topCategories,
    recentTransactions: allRecentTxns,
    nextEvent: nextEvents[0] ?? null,
  };

  res.json(GetDashboardSummaryResponse.parse(summary));
});

router.get("/dashboard/briefing", aiRateLimit, async (req, res): Promise<void> => {
  const userId = req.user!.id;

  // Bypass: brand-new accounts with no data in any of the four tables the
  // briefing actually narrates (events, tasks, transactions, inbox messages)
  // get a static welcome line instead of an Anthropic call. Without this,
  // every fresh dashboard load would burn a paid AI request just to have
  // the model narrate emptiness. Keep this check above buildAssistantContext
  // and generateText so we never hit the AI service when there's nothing
  // meaningful for it to say. If you change which tables the briefing reads
  // from (in buildAssistantContext), update hasAnyUserData to match so this
  // bypass stays in sync.
  if (!(await hasAnyUserData(userId))) {
    res.json({ briefing: EMPTY_BRIEFING_MESSAGE });
    return;
  }

  const ctx = await buildAssistantContext(userId);
  let briefing = "";
  try {
    briefing = await generateText({
      system: `${ASSISTANT_SYSTEM}\n\nWrite a short, warm daily briefing for the user (2-4 short paragraphs, no headers, no bullet points). Highlight the most important things in their day: what's next on the schedule, the most pressing tasks, anything notable about money this month, and any unread messages worth replying to. Sound human and grounded — not corporate. Reference specific items by name. If there's barely any data, acknowledge it gracefully and suggest something useful they could add.\n\nDATA:\n${ctx}`,
      messages: [{ role: "user", content: "Give me my briefing for today." }],
      maxTokens: 600,
    });
  } catch (err) {
    req.log.error({ err }, "Briefing error");
    briefing =
      "Good to see you. I couldn't reach my reasoning service to put together your briefing — try refreshing in a moment.";
  }
  res.json({ briefing });
});

export default router;

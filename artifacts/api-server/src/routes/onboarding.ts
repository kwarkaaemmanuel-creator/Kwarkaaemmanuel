import { Router, type IRouter } from "express";
import {
  db,
  usersTable,
  tasksTable,
  eventsTable,
  transactionsTable,
  inboxMessagesTable,
  preferencesTable,
} from "@workspace/db";
import { and, eq, like, sql } from "drizzle-orm";

const router: IRouter = Router();

const SAMPLE_PREFIX = "Sample: ";
const SAMPLE_INBOX_SENDER = "Mashwave Ai";

function publicUserFromRow(user: {
  id: number;
  email: string;
  displayName: string | null;
  passwordHash: string | null;
  googleSub: string | null;
  welcomedAt: Date | null;
}) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    hasPassword: user.passwordHash !== null,
    googleEmail: user.googleSub !== null ? user.email : null,
    welcomedAt: user.welcomedAt ? user.welcomedAt.toISOString() : null,
  };
}

router.post("/auth/welcome", async (req, res, next): Promise<void> => {
  try {
    const userId = req.user!.id;
    const now = new Date();
    const [updated] = await db
      .update(usersTable)
      .set({ welcomedAt: now })
      .where(eq(usersTable.id, userId))
      .returning();
    if (!updated) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    res.json(publicUserFromRow(updated));
  } catch (err) {
    next(err);
  }
});

router.post(
  "/onboarding/sample-data",
  async (req, res, next): Promise<void> => {
    try {
      const userId = req.user!.id;
      const now = new Date();

      const [
        existingTasks,
        existingEvents,
        existingTxns,
        existingMsgs,
        existingPrefs,
      ] = await Promise.all([
        db
          .select({ id: tasksTable.id })
          .from(tasksTable)
          .where(
            and(
              eq(tasksTable.userId, userId),
              like(tasksTable.title, `${SAMPLE_PREFIX}%`),
            ),
          ),
        db
          .select({ id: eventsTable.id })
          .from(eventsTable)
          .where(
            and(
              eq(eventsTable.userId, userId),
              like(eventsTable.title, `${SAMPLE_PREFIX}%`),
            ),
          ),
        db
          .select({ id: transactionsTable.id })
          .from(transactionsTable)
          .where(
            and(
              eq(transactionsTable.userId, userId),
              like(transactionsTable.description, `${SAMPLE_PREFIX}%`),
            ),
          ),
        db
          .select({ id: inboxMessagesTable.id })
          .from(inboxMessagesTable)
          .where(
            and(
              eq(inboxMessagesTable.userId, userId),
              eq(inboxMessagesTable.sender, SAMPLE_INBOX_SENDER),
            ),
          ),
        db
          .select({ id: preferencesTable.id })
          .from(preferencesTable)
          .where(
            and(
              eq(preferencesTable.userId, userId),
              like(preferencesTable.content, `${SAMPLE_PREFIX}%`),
            ),
          ),
      ]);

      const created = {
        tasks: 0,
        events: 0,
        transactions: 0,
        messages: 0,
        preferences: 0,
      };

      const startOfDay = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
      );
      const endOfToday = new Date(startOfDay);
      endOfToday.setHours(18, 0, 0, 0);
      const tomorrow10am = new Date(startOfDay);
      tomorrow10am.setDate(tomorrow10am.getDate() + 1);
      tomorrow10am.setHours(10, 0, 0, 0);

      if (existingTasks.length === 0) {
        const inserted = await db
          .insert(tasksTable)
          .values([
            {
              userId,
              title: `${SAMPLE_PREFIX}Try checking me off`,
              notes:
                "This is a demo task — tap the checkbox to mark it done, or delete it whenever you're ready.",
              priority: "medium",
              dueAt: endOfToday,
            },
            {
              userId,
              title: `${SAMPLE_PREFIX}Plan something fun this weekend`,
              notes: "Demo task — feel free to edit or delete.",
              priority: "low",
              dueAt: null,
            },
          ])
          .returning({ id: tasksTable.id });
        created.tasks = inserted.length;
      }

      if (existingEvents.length === 0) {
        const inserted = await db
          .insert(eventsTable)
          .values([
            {
              userId,
              title: `${SAMPLE_PREFIX}Coffee catch-up`,
              notes:
                "Demo event — your real schedule will live here. Delete this whenever.",
              location: "Local cafe",
              startsAt: tomorrow10am,
              endsAt: null,
            },
          ])
          .returning({ id: eventsTable.id });
        created.events = inserted.length;
      }

      if (existingTxns.length === 0) {
        const inserted = await db
          .insert(transactionsTable)
          .values([
            {
              userId,
              description: `${SAMPLE_PREFIX}Morning coffee`,
              category: "Food & Drink",
              amount: 4.5,
              kind: "expense",
              occurredAt: now,
            },
            {
              userId,
              description: `${SAMPLE_PREFIX}Freelance project`,
              category: "Income",
              amount: 500,
              kind: "income",
              occurredAt: now,
            },
          ])
          .returning({ id: transactionsTable.id });
        created.transactions = inserted.length;
      }

      if (existingMsgs.length === 0) {
        const inserted = await db
          .insert(inboxMessagesTable)
          .values([
            {
              userId,
              sender: "Mashwave Ai",
              avatarColor: "#6366f1",
              channel: "email",
              content:
                "Welcome aboard! This is a demo message so you can see how the inbox looks. Try the 'Suggest reply' button to see AI draft a response, then delete this whenever you'd like.",
              suggestedReply: null,
              status: "new",
            },
          ])
          .returning({ id: inboxMessagesTable.id });
        created.messages = inserted.length;
      }

      if (existingPrefs.length === 0) {
        const inserted = await db
          .insert(preferencesTable)
          .values([
            {
              userId,
              content: `${SAMPLE_PREFIX}I prefer concise, direct answers`,
              category: "communication",
            },
          ])
          .returning({ id: preferencesTable.id });
        created.preferences = inserted.length;
      }

      const [updated] = await db
        .update(usersTable)
        .set({ welcomedAt: now })
        .where(eq(usersTable.id, userId))
        .returning();

      res.json({
        user: publicUserFromRow(updated ?? { ...req.user!, welcomedAt: now }),
        created,
      });
    } catch (err) {
      next(err);
    }
  },
);

async function countSampleData(userId: number) {
  const [tasks, events, transactions, messages, preferences] = await Promise.all([
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(tasksTable)
      .where(
        and(
          eq(tasksTable.userId, userId),
          like(tasksTable.title, `${SAMPLE_PREFIX}%`),
        ),
      ),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(eventsTable)
      .where(
        and(
          eq(eventsTable.userId, userId),
          like(eventsTable.title, `${SAMPLE_PREFIX}%`),
        ),
      ),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(transactionsTable)
      .where(
        and(
          eq(transactionsTable.userId, userId),
          like(transactionsTable.description, `${SAMPLE_PREFIX}%`),
        ),
      ),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(inboxMessagesTable)
      .where(
        and(
          eq(inboxMessagesTable.userId, userId),
          eq(inboxMessagesTable.sender, SAMPLE_INBOX_SENDER),
        ),
      ),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(preferencesTable)
      .where(
        and(
          eq(preferencesTable.userId, userId),
          like(preferencesTable.content, `${SAMPLE_PREFIX}%`),
        ),
      ),
  ]);

  const counts = {
    tasks: tasks[0]?.n ?? 0,
    events: events[0]?.n ?? 0,
    transactions: transactions[0]?.n ?? 0,
    messages: messages[0]?.n ?? 0,
    preferences: preferences[0]?.n ?? 0,
  };
  return {
    ...counts,
    total:
      counts.tasks +
      counts.events +
      counts.transactions +
      counts.messages +
      counts.preferences,
  };
}

router.get(
  "/onboarding/sample-data",
  async (req, res, next): Promise<void> => {
    try {
      const counts = await countSampleData(req.user!.id);
      res.json(counts);
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/onboarding/sample-data",
  async (req, res, next): Promise<void> => {
    try {
      const userId = req.user!.id;

      const [tasks, events, transactions, messages, preferences] =
        await Promise.all([
          db
            .delete(tasksTable)
            .where(
              and(
                eq(tasksTable.userId, userId),
                like(tasksTable.title, `${SAMPLE_PREFIX}%`),
              ),
            )
            .returning({ id: tasksTable.id }),
          db
            .delete(eventsTable)
            .where(
              and(
                eq(eventsTable.userId, userId),
                like(eventsTable.title, `${SAMPLE_PREFIX}%`),
              ),
            )
            .returning({ id: eventsTable.id }),
          db
            .delete(transactionsTable)
            .where(
              and(
                eq(transactionsTable.userId, userId),
                like(transactionsTable.description, `${SAMPLE_PREFIX}%`),
              ),
            )
            .returning({ id: transactionsTable.id }),
          db
            .delete(inboxMessagesTable)
            .where(
              and(
                eq(inboxMessagesTable.userId, userId),
                eq(inboxMessagesTable.sender, SAMPLE_INBOX_SENDER),
              ),
            )
            .returning({ id: inboxMessagesTable.id }),
          db
            .delete(preferencesTable)
            .where(
              and(
                eq(preferencesTable.userId, userId),
                like(preferencesTable.content, `${SAMPLE_PREFIX}%`),
              ),
            )
            .returning({ id: preferencesTable.id }),
        ]);

      const removed = {
        tasks: tasks.length,
        events: events.length,
        transactions: transactions.length,
        messages: messages.length,
        preferences: preferences.length,
      };
      res.json({
        ...removed,
        total:
          removed.tasks +
          removed.events +
          removed.transactions +
          removed.messages +
          removed.preferences,
      });
    } catch (err) {
      next(err);
    }
  },
);

export default router;

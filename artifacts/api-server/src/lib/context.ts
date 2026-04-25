import { db } from "@workspace/db";
import {
  eventsTable,
  tasksTable,
  transactionsTable,
  preferencesTable,
} from "@workspace/db";
import { and, desc, eq, gte } from "drizzle-orm";

export async function buildAssistantContext(userId: number): Promise<string> {
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const [events, tasks, prefs, txns] = await Promise.all([
    db
      .select()
      .from(eventsTable)
      .where(
        and(eq(eventsTable.userId, userId), gte(eventsTable.startsAt, now)),
      )
      .orderBy(eventsTable.startsAt)
      .limit(8),
    db
      .select()
      .from(tasksTable)
      .where(eq(tasksTable.userId, userId))
      .orderBy(desc(tasksTable.createdAt))
      .limit(20),
    db
      .select()
      .from(preferencesTable)
      .where(eq(preferencesTable.userId, userId))
      .orderBy(desc(preferencesTable.createdAt)),
    db
      .select()
      .from(transactionsTable)
      .where(
        and(
          eq(transactionsTable.userId, userId),
          gte(transactionsTable.occurredAt, startOfMonth),
        ),
      )
      .orderBy(desc(transactionsTable.occurredAt))
      .limit(20),
  ]);

  const fmt = (d: Date) => d.toISOString();

  const lines: string[] = [];
  lines.push(`Today is ${now.toDateString()}, time ${now.toTimeString()}.`);
  lines.push("");
  lines.push("UPCOMING EVENTS:");
  if (events.length === 0) lines.push("  (none)");
  for (const e of events) {
    lines.push(
      `  - ${fmt(e.startsAt)}: ${e.title}${e.location ? ` @ ${e.location}` : ""}${e.notes ? ` — ${e.notes}` : ""}`,
    );
  }

  lines.push("");
  lines.push("TASKS:");
  if (tasks.length === 0) lines.push("  (none)");
  for (const t of tasks) {
    lines.push(
      `  - [${t.completed ? "x" : " "}] (${t.priority}) ${t.title}${t.dueAt ? ` due ${fmt(t.dueAt)}` : ""}`,
    );
  }

  lines.push("");
  lines.push("THIS MONTH'S TRANSACTIONS:");
  if (txns.length === 0) lines.push("  (none)");
  let income = 0;
  let expense = 0;
  for (const t of txns) {
    if (t.kind === "income") income += t.amount;
    else expense += t.amount;
    lines.push(
      `  - ${fmt(t.occurredAt)} ${t.kind} $${t.amount.toFixed(2)} ${t.description}${t.category ? ` [${t.category}]` : ""}`,
    );
  }
  lines.push(
    `  TOTAL income: $${income.toFixed(2)}, expenses: $${expense.toFixed(2)}, net: $${(income - expense).toFixed(2)}`,
  );

  lines.push("");
  lines.push("LEARNED PREFERENCES & HABITS:");
  if (prefs.length === 0) lines.push("  (none yet)");
  for (const p of prefs) {
    lines.push(`  - ${p.category ? `[${p.category}] ` : ""}${p.content}`);
  }

  return lines.join("\n");
}

export const ASSISTANT_SYSTEM = `You are Mashwave Ai, a calm, intelligent personal assistant who helps the user manage their schedule, money, tasks, and conversations. You speak warmly but concisely — like a thoughtful chief-of-staff. You use the user's actual data (provided below) to give specific, grounded advice. You never invent events, transactions, or facts that aren't in the data. When the user mentions a habit, preference, or recurring fact about themselves, acknowledge that you'll remember it. Keep replies short and useful unless the user asks for more depth. Never use emojis.`;

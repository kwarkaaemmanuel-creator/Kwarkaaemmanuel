import {
  pgTable,
  serial,
  text,
  timestamp,
  boolean,
  doublePrecision,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const chatMessagesTable = pgTable("chat_messages", {
  id: serial("id").primaryKey(),
  role: text("role").notNull(),
  content: text("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const eventsTable = pgTable("events", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  notes: text("notes"),
  location: text("location"),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const tasksTable = pgTable("tasks", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  notes: text("notes"),
  priority: text("priority").default("medium").notNull(),
  dueAt: timestamp("due_at", { withTimezone: true }),
  completed: boolean("completed").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const transactionsTable = pgTable("transactions", {
  id: serial("id").primaryKey(),
  description: text("description").notNull(),
  category: text("category"),
  amount: doublePrecision("amount").notNull(),
  kind: text("kind").notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const inboxMessagesTable = pgTable("inbox_messages", {
  id: serial("id").primaryKey(),
  sender: text("sender").notNull(),
  avatarColor: text("avatar_color"),
  channel: text("channel").notNull(),
  content: text("content").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  suggestedReply: text("suggested_reply"),
  status: text("status").default("new").notNull(),
  repliedAt: timestamp("replied_at", { withTimezone: true }),
});

export const preferencesTable = pgTable("preferences", {
  id: serial("id").primaryKey(),
  content: text("content").notNull(),
  category: text("category"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const watchlistTable = pgTable(
  "watchlist",
  {
    id: serial("id").primaryKey(),
    ticker: text("ticker").notNull(),
    notes: text("notes"),
    addedAt: timestamp("added_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    tickerUnique: uniqueIndex("watchlist_ticker_unique").on(table.ticker),
  }),
);

/**
 * Per-user data isolation regression suite.
 *
 * Signs up two real users (User A and User B) against the live Express app via
 * supertest, seeds rows owned by each user in every per-user table, then asserts
 * that User B can never see, modify, or delete User A's rows through any of the
 * scoped routes.
 *
 * Cross-user reads must return ONLY User B's rows; cross-user writes (PATCH /
 * DELETE / POST send-reply / suggest-reply / clear chat) must NOT touch User A's
 * data — the row must still exist in the DB after the attempt.
 *
 * Contract notes:
 * - PATCH and POST routes that look up a row scoped by `userId` return 404 when
 *   the row belongs to another user, so those tests assert status 404 AND that
 *   the DB row is unchanged.
 * - DELETE routes currently return 204 unconditionally (the underlying drizzle
 *   `delete().where(and(eq(id), eq(userId)))` matches zero rows for cross-user
 *   attempts). The isolation guarantee is therefore enforced by the WHERE
 *   clause, not the status code, so those tests assert that the row still
 *   exists in the DB after the cross-user DELETE — which is the property that
 *   actually matters for privacy.
 *
 * Network notes:
 * - The watchlist GET handler enriches each row with a Yahoo Finance call. To
 *   keep the suite fast and isolation-only, the test seeds rows with synthetic
 *   tickers (`ZX{hex}A` / `ZX{hex}B`) that do not exist on Yahoo so the
 *   enrichment fails fast inside the route's `Promise.allSettled`.
 *
 * Test data is namespaced by random UUID emails so the suite is safe to run
 * against any database that already contains real users; cleanup deletes both
 * test users at the end and per-user tables cascade.
 */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import request from "supertest";
import { eq } from "drizzle-orm";
import {
  db,
  pool,
  usersTable,
  tasksTable,
  eventsTable,
  transactionsTable,
  inboxMessagesTable,
  preferencesTable,
  chatMessagesTable,
  watchlistTable,
} from "@workspace/db";
import app from "../app";

const PASSWORD = "isolation-test-pw-12345";

type TestUser = {
  id: number;
  email: string;
  agent: ReturnType<typeof request.agent>;
};

async function signUpUser(): Promise<TestUser> {
  const email = `iso-${crypto.randomUUID()}@isolation.test`;
  const agent = request.agent(app);
  const res = await agent
    .post("/api/auth/signup")
    .send({ email, password: PASSWORD });
  if (res.status !== 201) {
    throw new Error(`signup failed (${res.status}): ${res.text}`);
  }
  const id = res.body?.user?.id;
  if (typeof id !== "number") {
    throw new Error(`signup did not return numeric user id: ${res.text}`);
  }
  return { id, email, agent };
}

let userA: TestUser;
let userB: TestUser;

describe("Per-user data isolation", () => {
  before(async () => {
    userA = await signUpUser();
    userB = await signUpUser();
  });

  after(async () => {
    // Cascade deletes wipe every per-user row this suite created.
    await db.delete(usersTable).where(eq(usersTable.id, userA.id));
    await db.delete(usersTable).where(eq(usersTable.id, userB.id));
    await pool.end();
  });

  describe("tasks", () => {
    let taskA: number;
    let taskB: number;

    before(async () => {
      const [a] = await db
        .insert(tasksTable)
        .values({
          userId: userA.id,
          title: "A's private task",
          priority: "high",
          completed: false,
        })
        .returning();
      const [b] = await db
        .insert(tasksTable)
        .values({
          userId: userB.id,
          title: "B's own task",
          priority: "medium",
          completed: false,
        })
        .returning();
      taskA = a!.id;
      taskB = b!.id;
    });

    it("GET /api/tasks returns only User B's tasks", async () => {
      const res = await userB.agent.get("/api/tasks");
      assert.equal(res.status, 200);
      const ids = (res.body as Array<{ id: number }>).map((r) => r.id);
      assert.ok(ids.includes(taskB), "expected User B's task in response");
      assert.ok(
        !ids.includes(taskA),
        "User B must NOT see User A's task in /api/tasks",
      );
    });

    it("PATCH /api/tasks/:id with User A's id returns 404 and does not modify the row", async () => {
      const res = await userB.agent
        .patch(`/api/tasks/${taskA}`)
        .send({ completed: true, title: "PWNED" });
      assert.equal(res.status, 404);
      const [row] = await db
        .select()
        .from(tasksTable)
        .where(eq(tasksTable.id, taskA));
      assert.ok(row, "User A's task must still exist");
      assert.equal(row.completed, false, "completed must not have been flipped");
      assert.equal(row.title, "A's private task", "title must not have changed");
    });

    it("DELETE /api/tasks/:id with User A's id does not delete the row", async () => {
      const res = await userB.agent.delete(`/api/tasks/${taskA}`);
      // Endpoint always returns 204 — we verify by checking the DB.
      assert.equal(res.status, 204);
      const [row] = await db
        .select()
        .from(tasksTable)
        .where(eq(tasksTable.id, taskA));
      assert.ok(row, "User A's task must still exist after User B's DELETE");
    });
  });

  describe("events", () => {
    let eventA: number;
    let eventB: number;

    before(async () => {
      const [a] = await db
        .insert(eventsTable)
        .values({
          userId: userA.id,
          title: "A's secret meeting",
          startsAt: new Date(),
        })
        .returning();
      const [b] = await db
        .insert(eventsTable)
        .values({
          userId: userB.id,
          title: "B's calendar entry",
          startsAt: new Date(),
        })
        .returning();
      eventA = a!.id;
      eventB = b!.id;
    });

    it("GET /api/events returns only User B's events", async () => {
      const res = await userB.agent.get("/api/events");
      assert.equal(res.status, 200);
      const ids = (res.body as Array<{ id: number }>).map((r) => r.id);
      assert.ok(ids.includes(eventB));
      assert.ok(!ids.includes(eventA), "User B must NOT see User A's events");
    });

    it("PATCH /api/events/:id with User A's id returns 404 and does not modify", async () => {
      const res = await userB.agent
        .patch(`/api/events/${eventA}`)
        .send({ title: "HIJACKED", startsAt: new Date().toISOString() });
      assert.equal(res.status, 404);
      const [row] = await db
        .select()
        .from(eventsTable)
        .where(eq(eventsTable.id, eventA));
      assert.ok(row);
      assert.equal(row.title, "A's secret meeting");
    });

    it("DELETE /api/events/:id with User A's id does not delete the row", async () => {
      const res = await userB.agent.delete(`/api/events/${eventA}`);
      assert.equal(res.status, 204);
      const [row] = await db
        .select()
        .from(eventsTable)
        .where(eq(eventsTable.id, eventA));
      assert.ok(row, "User A's event must still exist");
    });
  });

  describe("transactions", () => {
    let txnA: number;
    let txnB: number;

    before(async () => {
      const [a] = await db
        .insert(transactionsTable)
        .values({
          userId: userA.id,
          description: "A's private transaction",
          amount: 99.99,
          kind: "expense",
          occurredAt: new Date(),
        })
        .returning();
      const [b] = await db
        .insert(transactionsTable)
        .values({
          userId: userB.id,
          description: "B's transaction",
          amount: 12.5,
          kind: "expense",
          occurredAt: new Date(),
        })
        .returning();
      txnA = a!.id;
      txnB = b!.id;
    });

    it("GET /api/transactions returns only User B's transactions", async () => {
      const res = await userB.agent.get("/api/transactions");
      assert.equal(res.status, 200);
      const ids = (res.body as Array<{ id: number }>).map((r) => r.id);
      assert.ok(ids.includes(txnB));
      assert.ok(!ids.includes(txnA), "User B must NOT see User A's transactions");
    });

    it("DELETE /api/transactions/:id with User A's id does not delete the row", async () => {
      const res = await userB.agent.delete(`/api/transactions/${txnA}`);
      assert.equal(res.status, 204);
      const [row] = await db
        .select()
        .from(transactionsTable)
        .where(eq(transactionsTable.id, txnA));
      assert.ok(row, "User A's transaction must still exist");
    });
  });

  describe("inbox messages", () => {
    let msgA: number;
    let msgB: number;

    before(async () => {
      const [a] = await db
        .insert(inboxMessagesTable)
        .values({
          userId: userA.id,
          sender: "A's contact",
          channel: "email",
          content: "Sensitive A message",
          status: "new",
        })
        .returning();
      const [b] = await db
        .insert(inboxMessagesTable)
        .values({
          userId: userB.id,
          sender: "B's contact",
          channel: "email",
          content: "B inbox message",
          status: "new",
        })
        .returning();
      msgA = a!.id;
      msgB = b!.id;
    });

    it("GET /api/messages returns only User B's messages", async () => {
      const res = await userB.agent.get("/api/messages");
      assert.equal(res.status, 200);
      const ids = (res.body as Array<{ id: number }>).map((r) => r.id);
      assert.ok(ids.includes(msgB));
      assert.ok(!ids.includes(msgA), "User B must NOT see User A's messages");
    });

    it("POST /api/messages/:id/suggest-reply on User A's message returns 404 without invoking AI", async () => {
      // The route looks the message up scoped to req.user.id BEFORE calling
      // the AI service, so a 404 here also proves no AI prompt was generated
      // with User A's message content.
      const res = await userB.agent.post(
        `/api/messages/${msgA}/suggest-reply`,
      );
      assert.equal(res.status, 404);
      const [row] = await db
        .select()
        .from(inboxMessagesTable)
        .where(eq(inboxMessagesTable.id, msgA));
      assert.ok(row);
      assert.equal(row.status, "new", "status must not have changed");
      assert.equal(row.suggestedReply, null);
    });

    it("POST /api/messages/:id/send-reply on User A's message returns 404 and does not modify", async () => {
      const res = await userB.agent
        .post(`/api/messages/${msgA}/send-reply`)
        .send({ reply: "I have hijacked your inbox." });
      assert.equal(res.status, 404);
      const [row] = await db
        .select()
        .from(inboxMessagesTable)
        .where(eq(inboxMessagesTable.id, msgA));
      assert.ok(row);
      assert.equal(row.status, "new");
      assert.equal(row.suggestedReply, null);
      assert.equal(row.repliedAt, null);
    });
  });

  describe("preferences", () => {
    let prefA: number;
    let prefB: number;

    before(async () => {
      const [a] = await db
        .insert(preferencesTable)
        .values({
          userId: userA.id,
          content: "A prefers tea",
          category: "personal",
        })
        .returning();
      const [b] = await db
        .insert(preferencesTable)
        .values({
          userId: userB.id,
          content: "B prefers coffee",
          category: "personal",
        })
        .returning();
      prefA = a!.id;
      prefB = b!.id;
    });

    it("GET /api/preferences returns only User B's preferences", async () => {
      const res = await userB.agent.get("/api/preferences");
      assert.equal(res.status, 200);
      const ids = (res.body as Array<{ id: number }>).map((r) => r.id);
      assert.ok(ids.includes(prefB));
      assert.ok(
        !ids.includes(prefA),
        "User B must NOT see User A's preferences",
      );
    });

    it("DELETE /api/preferences/:id with User A's id does not delete the row", async () => {
      const res = await userB.agent.delete(`/api/preferences/${prefA}`);
      assert.equal(res.status, 204);
      const [row] = await db
        .select()
        .from(preferencesTable)
        .where(eq(preferencesTable.id, prefA));
      assert.ok(row, "User A's preference must still exist");
    });
  });

  describe("chat history", () => {
    let chatA: number;
    let chatB: number;

    before(async () => {
      const [a] = await db
        .insert(chatMessagesTable)
        .values({
          userId: userA.id,
          role: "user",
          content: "A's private chat message",
        })
        .returning();
      const [b] = await db
        .insert(chatMessagesTable)
        .values({
          userId: userB.id,
          role: "user",
          content: "B's chat message",
        })
        .returning();
      chatA = a!.id;
      chatB = b!.id;
    });

    it("GET /api/assistant/chat returns only User B's chat history", async () => {
      const res = await userB.agent.get("/api/assistant/chat");
      assert.equal(res.status, 200);
      const ids = (res.body as Array<{ id: number }>).map((r) => r.id);
      assert.ok(ids.includes(chatB));
      assert.ok(
        !ids.includes(chatA),
        "User B must NOT see User A's chat history",
      );
    });

    it("DELETE /api/assistant/chat as User B does not delete User A's chat history", async () => {
      const res = await userB.agent.delete("/api/assistant/chat");
      assert.equal(res.status, 204);

      const [aRow] = await db
        .select()
        .from(chatMessagesTable)
        .where(eq(chatMessagesTable.id, chatA));
      assert.ok(aRow, "User A's chat message must still exist");

      const [bRow] = await db
        .select()
        .from(chatMessagesTable)
        .where(eq(chatMessagesTable.id, chatB));
      assert.equal(
        bRow,
        undefined,
        "User B's chat message should have been cleared by DELETE",
      );
    });
  });

  describe("change-password ends other devices' sessions", () => {
    let device1: ReturnType<typeof request.agent>;
    let device2: ReturnType<typeof request.agent>;
    let testEmail: string;

    before(async () => {
      // Sign up a fresh user on "device 1", then log the same account in
      // separately on "device 2" so we have two valid session cookies.
      testEmail = `pw-rotate-${crypto.randomUUID()}@isolation.test`;
      device1 = request.agent(app);
      device2 = request.agent(app);

      const signup = await device1
        .post("/api/auth/signup")
        .send({ email: testEmail, password: PASSWORD });
      assert.equal(signup.status, 201);

      const login = await device2
        .post("/api/auth/login")
        .send({ email: testEmail, password: PASSWORD });
      assert.equal(login.status, 200);

      // Sanity: both devices currently authenticated.
      const a = await device1.get("/api/auth/status");
      const b = await device2.get("/api/auth/status");
      assert.equal(a.body.authenticated, true);
      assert.equal(b.body.authenticated, true);
    });

    after(async () => {
      // Remove the test user; cascade deletes any per-user rows.
      await db.delete(usersTable).where(eq(usersTable.email, testEmail));
    });

    it("the device that changed the password stays signed in; other devices are forced out", async () => {
      const newPw = "rotated-pw-67890!";
      const change = await device1.post("/api/auth/change-password").send({
        currentPassword: PASSWORD,
        newPassword: newPw,
      });
      assert.equal(change.status, 204);

      // Device 1 (which changed the password) keeps a valid cookie.
      const stillIn = await device1.get("/api/auth/status");
      assert.equal(stillIn.status, 200);
      assert.equal(stillIn.body.authenticated, true);

      // Device 2 (the "other device") still holds its old cookie, but the
      // server must now reject it because the session version moved.
      const kickedOut = await device2.get("/api/auth/status");
      assert.equal(kickedOut.status, 200);
      assert.equal(
        kickedOut.body.authenticated,
        false,
        "other device's pre-change cookie must no longer authenticate",
      );

      // Authenticated routes on the kicked device must return 401.
      const protectedRes = await device2.get("/api/tasks");
      assert.equal(
        protectedRes.status,
        401,
        "other device must be forced back to login on protected routes",
      );
    });
  });

  describe("watchlist", () => {
    let wlA: number;
    let wlB: number;
    // Use unique fake tickers so we never collide with whatever real tickers
    // either user might already have, and so Yahoo Finance fails fast on the
    // earnings enrichment call.
    const tickerA = `ZX${crypto.randomBytes(2).toString("hex").toUpperCase()}A`;
    const tickerB = `ZX${crypto.randomBytes(2).toString("hex").toUpperCase()}B`;

    before(async () => {
      const [a] = await db
        .insert(watchlistTable)
        .values({
          userId: userA.id,
          ticker: tickerA,
          notes: "A's private watchlist note",
        })
        .returning();
      const [b] = await db
        .insert(watchlistTable)
        .values({
          userId: userB.id,
          ticker: tickerB,
          notes: "B's note",
        })
        .returning();
      wlA = a!.id;
      wlB = b!.id;
    });

    it("GET /api/watchlist returns only User B's watchlist items", async () => {
      const res = await userB.agent.get("/api/watchlist");
      assert.equal(res.status, 200);
      const ids = (res.body as Array<{ id: number }>).map((r) => r.id);
      assert.ok(ids.includes(wlB));
      assert.ok(
        !ids.includes(wlA),
        "User B must NOT see User A's watchlist items",
      );
    });

    it("PATCH /api/watchlist/:id with User A's id returns 404 and does not modify", async () => {
      const res = await userB.agent
        .patch(`/api/watchlist/${wlA}`)
        .send({ notes: "STOLEN", tag: "compromised" });
      assert.equal(res.status, 404);
      const [row] = await db
        .select()
        .from(watchlistTable)
        .where(eq(watchlistTable.id, wlA));
      assert.ok(row);
      assert.equal(row.notes, "A's private watchlist note");
      assert.equal(row.tag, null);
    });

    it("DELETE /api/watchlist/:id with User A's id does not delete the row", async () => {
      const res = await userB.agent.delete(`/api/watchlist/${wlA}`);
      assert.equal(res.status, 204);
      const [row] = await db
        .select()
        .from(watchlistTable)
        .where(eq(watchlistTable.id, wlA));
      assert.ok(row, "User A's watchlist item must still exist");
    });
  });
});

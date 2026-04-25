/**
 * Regression test for the empty-account briefing bypass.
 *
 * `GET /api/dashboard/briefing` normally calls Anthropic to write a friendly
 * paragraph. For brand-new accounts with no events, tasks, transactions, or
 * inbox messages, that AI call is pure waste — the model can only narrate
 * emptiness. The route short-circuits in that case and returns a static
 * welcome line (`EMPTY_BRIEFING_MESSAGE`) instead.
 *
 * This test pins down the bypass:
 *   1. A freshly signed-up user with no rows anywhere gets EXACTLY the
 *      static welcome line back. If the bypass is removed, the response
 *      will be either an Anthropic-generated paragraph (with a key) or
 *      the generic error fallback (without a key) — both differ from the
 *      static text and fail this assertion.
 *   2. As soon as that same user has any row in events / tasks /
 *      transactions / inbox messages, the bypass MUST stop firing — i.e.
 *      the response must NO LONGER be the static welcome line. We seed
 *      one task and assert the response changes.
 *
 * Notes:
 * - We deliberately don't mock Anthropic. The bypass must not depend on
 *   the AI client being available; it has to short-circuit before any
 *   network call. After we seed data, the fallback path may run and
 *   return the generic "I couldn't reach my reasoning service" string —
 *   that's fine: it's still not the static welcome line, which is what
 *   the test cares about.
 * - Test users are namespaced by random UUID emails so this is safe to
 *   run against any database; cleanup deletes the test user (cascades
 *   per-user rows).
 */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import request from "supertest";
import { eq } from "drizzle-orm";
import { db, pool, usersTable, tasksTable } from "@workspace/db";
import app from "../app";
import { EMPTY_BRIEFING_MESSAGE } from "../lib/context";

const PASSWORD = "briefing-bypass-test-pw-12345";

let testUser: {
  id: number;
  email: string;
  agent: ReturnType<typeof request.agent>;
};

describe("Dashboard briefing bypass for empty accounts", () => {
  before(async () => {
    const email = `briefing-bypass-${crypto.randomUUID()}@isolation.test`;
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
    testUser = { id, email, agent };
  });

  after(async () => {
    await db.delete(usersTable).where(eq(usersTable.id, testUser.id));
    await pool.end();
  });

  it("returns the static welcome line for a fresh account with no data", async () => {
    const res = await testUser.agent.get("/api/dashboard/briefing");
    assert.equal(res.status, 200);
    assert.equal(
      res.body?.briefing,
      EMPTY_BRIEFING_MESSAGE,
      "fresh account must hit the bypass and get the static welcome line, not an AI call",
    );
  });

  it("stops bypassing once the user has at least one row", async () => {
    await db.insert(tasksTable).values({
      userId: testUser.id,
      title: "Anything counts as data",
      priority: "low",
      completed: false,
    });

    const res = await testUser.agent.get("/api/dashboard/briefing");
    assert.equal(res.status, 200);
    assert.notEqual(
      res.body?.briefing,
      EMPTY_BRIEFING_MESSAGE,
      "once the user has data, the briefing must stop returning the static welcome line",
    );
  });
});

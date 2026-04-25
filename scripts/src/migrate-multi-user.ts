/**
 * One-shot, idempotent migration that upgrades Atlas from a single shared
 * password to per-user accounts and scopes private data by user_id.
 *
 * Safe to run repeatedly. Should run BEFORE `drizzle-kit push` so that the
 * resulting live schema already matches the declared schema and push is a
 * no-op for these tables.
 *
 * Behavior:
 *   1. Creates the `users` table if missing.
 *   2. If APP_PASSWORD is set and no users exist, seeds a default owner
 *      (email: owner@atlas.local) so the existing single-user installation
 *      keeps working with the same password.
 *   3. Adds user_id to every per-user table (watchlist, chat_messages,
 *      events, tasks, transactions, inbox_messages, preferences),
 *      backfills with the default owner (or deletes orphan rows if no
 *      owner exists), sets NOT NULL, adds the FK, and creates the right
 *      uniqueness/index for each table. Idempotent.
 */
import pg from "pg";
import bcrypt from "bcryptjs";

const { Pool } = pg;

async function tableExists(
  client: pg.PoolClient,
  table: string,
): Promise<boolean> {
  const r = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = $1
     ) AS exists`,
    [table],
  );
  return r.rows[0]?.exists ?? false;
}

async function columnExists(
  client: pg.PoolClient,
  table: string,
  column: string,
): Promise<boolean> {
  const r = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2
     ) AS exists`,
    [table, column],
  );
  return r.rows[0]?.exists ?? false;
}

async function indexExists(
  client: pg.PoolClient,
  index: string,
): Promise<boolean> {
  const r = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT FROM pg_indexes
       WHERE schemaname = 'public' AND indexname = $1
     ) AS exists`,
    [index],
  );
  return r.rows[0]?.exists ?? false;
}

async function constraintExists(
  client: pg.PoolClient,
  constraint: string,
): Promise<boolean> {
  const r = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT FROM information_schema.table_constraints
       WHERE constraint_schema = 'public' AND constraint_name = $1
     ) AS exists`,
    [constraint],
  );
  return r.rows[0]?.exists ?? false;
}

/**
 * Adds user_id to a table if missing, backfills it with `defaultOwnerId`
 * (or deletes orphan rows if no users exist yet), sets NOT NULL, and adds
 * the FK + a non-unique btree index on user_id.
 *
 * Pass `extra` to do any post-step idempotent index work (e.g. swapping
 * a single-column unique index for a compound one on the watchlist).
 */
async function addUserIdColumn(
  client: pg.PoolClient,
  table: string,
  defaultOwnerId: number | undefined,
  fkConstraintName: string,
  userIndexName: string | null,
): Promise<void> {
  if (!(await tableExists(client, table))) return;

  const hasUserId = await columnExists(client, table, "user_id");
  if (!hasUserId) {
    await client.query(
      `ALTER TABLE "${table}" ADD COLUMN "user_id" integer`,
    );
  }

  // Always backfill / clean up any NULL user_id rows. This handles both
  // freshly-added columns AND partial earlier runs that managed to add
  // the column but failed before NOT NULL was enforced.
  if (defaultOwnerId !== undefined) {
    const updated = await client.query(
      `UPDATE "${table}" SET "user_id" = $1 WHERE "user_id" IS NULL`,
      [defaultOwnerId],
    );
    if ((updated.rowCount ?? 0) > 0) {
      console.log(
        `[migrate-multi-user] Backfilled ${updated.rowCount} ${table} row(s) to default owner.`,
      );
    }
  } else {
    const deleted = await client.query(
      `DELETE FROM "${table}" WHERE "user_id" IS NULL`,
    );
    if ((deleted.rowCount ?? 0) > 0) {
      console.warn(
        `[migrate-multi-user] Deleted ${deleted.rowCount} orphan ${table} row(s) (no users available to own them).`,
      );
    }
  }

  // Enforce NOT NULL idempotently. Postgres errors on SET NOT NULL when
  // any row is still NULL, but the backfill above guarantees there are
  // none. ALTER COLUMN ... SET NOT NULL is a no-op when already set.
  await client.query(
    `ALTER TABLE "${table}" ALTER COLUMN "user_id" SET NOT NULL`,
  );

  if (!(await constraintExists(client, fkConstraintName))) {
    await client.query(
      `ALTER TABLE "${table}"
         ADD CONSTRAINT "${fkConstraintName}"
         FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE`,
    );
  }

  if (userIndexName && !(await indexExists(client, userIndexName))) {
    await client.query(
      `CREATE INDEX "${userIndexName}" ON "${table}" ("user_id")`,
    );
  }
}

async function main(): Promise<void> {
  const DATABASE_URL = process.env["DATABASE_URL"];
  if (!DATABASE_URL) {
    throw new Error("DATABASE_URL must be set");
  }

  const pool = new Pool({ connectionString: DATABASE_URL });
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // 1. Create users table (matches drizzle schema exactly).
    await client.query(`
      CREATE TABLE IF NOT EXISTS "users" (
        "id" serial PRIMARY KEY NOT NULL,
        "email" text NOT NULL,
        "password_hash" text,
        "display_name" text,
        "google_sub" text,
        "created_at" timestamp with time zone DEFAULT now() NOT NULL
      )
    `);
    if (!(await indexExists(client, "users_email_unique"))) {
      await client.query(
        `CREATE UNIQUE INDEX "users_email_unique" ON "users" ("email")`,
      );
    }

    // Add session_version so we can invalidate other devices' cookies after
    // a password change. Existing rows default to 0, matching the drizzle
    // schema default. Idempotent: adds the column only if missing, then
    // backfills any pre-existing NULLs and enforces NOT NULL.
    if (!(await columnExists(client, "users", "session_version"))) {
      await client.query(
        `ALTER TABLE "users" ADD COLUMN "session_version" integer NOT NULL DEFAULT 0`,
      );
    } else {
      await client.query(
        `UPDATE "users" SET "session_version" = 0 WHERE "session_version" IS NULL`,
      );
      await client.query(
        `ALTER TABLE "users" ALTER COLUMN "session_version" SET DEFAULT 0`,
      );
      await client.query(
        `ALTER TABLE "users" ALTER COLUMN "session_version" SET NOT NULL`,
      );
    }

    // 2. Seed default owner from APP_PASSWORD if no users exist.
    const APP_PASSWORD = process.env["APP_PASSWORD"];
    let defaultOwnerId: number | undefined;

    const userCountRes = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM "users"`,
    );
    const userCount = parseInt(userCountRes.rows[0]?.count ?? "0", 10);

    if (userCount === 0 && APP_PASSWORD) {
      const passwordHash = await bcrypt.hash(APP_PASSWORD, 12);
      const inserted = await client.query<{ id: number }>(
        `INSERT INTO "users" ("email", "password_hash", "display_name")
         VALUES ($1, $2, $3) RETURNING "id"`,
        ["owner@atlas.local", passwordHash, "Owner"],
      );
      defaultOwnerId = inserted.rows[0]?.id;
      console.log(
        `[migrate-multi-user] Seeded default owner (id=${defaultOwnerId}, email=owner@atlas.local). Use the existing APP_PASSWORD to log in.`,
      );
    } else if (userCount > 0) {
      const first = await client.query<{ id: number }>(
        `SELECT "id" FROM "users" ORDER BY "id" ASC LIMIT 1`,
      );
      defaultOwnerId = first.rows[0]?.id;
    }

    // 3. Migrate watchlist (special-cased because it uses a compound
    //    unique index instead of a plain user_id index).
    await addUserIdColumn(
      client,
      "watchlist",
      defaultOwnerId,
      "watchlist_user_id_users_id_fk",
      null,
    );
    if (await tableExists(client, "watchlist")) {
      // Drop the old single-column unique index if it lingers.
      if (await indexExists(client, "watchlist_ticker_unique")) {
        await client.query(`DROP INDEX "watchlist_ticker_unique"`);
      }
      // Create the new compound unique index.
      if (!(await indexExists(client, "watchlist_user_ticker_unique"))) {
        await client.query(
          `CREATE UNIQUE INDEX "watchlist_user_ticker_unique"
             ON "watchlist" ("user_id", "ticker")`,
        );
      }
    }

    // 4. Scope every other private table to a user.
    const PRIVATE_TABLES: Array<{
      table: string;
      fk: string;
      idx: string;
    }> = [
      {
        table: "chat_messages",
        fk: "chat_messages_user_id_users_id_fk",
        idx: "chat_messages_user_idx",
      },
      {
        table: "events",
        fk: "events_user_id_users_id_fk",
        idx: "events_user_idx",
      },
      {
        table: "tasks",
        fk: "tasks_user_id_users_id_fk",
        idx: "tasks_user_idx",
      },
      {
        table: "transactions",
        fk: "transactions_user_id_users_id_fk",
        idx: "transactions_user_idx",
      },
      {
        table: "inbox_messages",
        fk: "inbox_messages_user_id_users_id_fk",
        idx: "inbox_messages_user_idx",
      },
      {
        table: "preferences",
        fk: "preferences_user_id_users_id_fk",
        idx: "preferences_user_idx",
      },
    ];

    for (const { table, fk, idx } of PRIVATE_TABLES) {
      await addUserIdColumn(client, table, defaultOwnerId, fk, idx);
    }

    await client.query("COMMIT");
    console.log("[migrate-multi-user] Done.");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("[migrate-multi-user] FAILED:", err);
  process.exit(1);
});

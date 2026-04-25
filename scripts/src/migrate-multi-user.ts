/**
 * One-shot, idempotent migration that upgrades Atlas from a single shared
 * password to per-user accounts and scopes the watchlist by user_id.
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
 *   3. Adds user_id to the watchlist table, backfills with the default
 *      owner (or deletes orphan rows if no owner exists), sets NOT NULL,
 *      adds the FK and the (user_id, ticker) unique index, and drops the
 *      old (ticker) unique index.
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
        "password_hash" text NOT NULL,
        "display_name" text,
        "created_at" timestamp with time zone DEFAULT now() NOT NULL
      )
    `);
    if (!(await indexExists(client, "users_email_unique"))) {
      await client.query(
        `CREATE UNIQUE INDEX "users_email_unique" ON "users" ("email")`,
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

    // 3. Migrate watchlist table.
    if (await tableExists(client, "watchlist")) {
      const hasUserId = await columnExists(client, "watchlist", "user_id");

      if (!hasUserId) {
        await client.query(
          `ALTER TABLE "watchlist" ADD COLUMN "user_id" integer`,
        );

        if (defaultOwnerId !== undefined) {
          const updated = await client.query(
            `UPDATE "watchlist" SET "user_id" = $1 WHERE "user_id" IS NULL`,
            [defaultOwnerId],
          );
          if ((updated.rowCount ?? 0) > 0) {
            console.log(
              `[migrate-multi-user] Backfilled ${updated.rowCount} watchlist row(s) to default owner.`,
            );
          }
        } else {
          const deleted = await client.query(
            `DELETE FROM "watchlist" WHERE "user_id" IS NULL`,
          );
          if ((deleted.rowCount ?? 0) > 0) {
            console.warn(
              `[migrate-multi-user] Deleted ${deleted.rowCount} orphan watchlist row(s) (no users available to own them).`,
            );
          }
        }

        await client.query(
          `ALTER TABLE "watchlist" ALTER COLUMN "user_id" SET NOT NULL`,
        );
      }

      // Foreign key (idempotent).
      if (!(await constraintExists(client, "watchlist_user_id_users_id_fk"))) {
        await client.query(
          `ALTER TABLE "watchlist"
             ADD CONSTRAINT "watchlist_user_id_users_id_fk"
             FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE`,
        );
      }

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

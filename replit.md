# Mashwave Ai App

Mashwave Ai App (formerly "Atlas") is a calm, intelligent personal assistant that manages your schedule, money, tasks, and conversations. It learns your habits over time and drafts replies to your incoming messages. Note: the session cookie name `atlas_sess` and the seeded owner email `owner@atlas.local` remain as legacy identifiers — do not rename them or existing sessions / the bootstrap user will break.

## Architecture
- **Frontend**: `artifacts/assistant` — React + Vite, wouter routing, TanStack Query, shadcn/ui, served at `/`.
- **API**: `artifacts/api-server` — Express + Pino, Drizzle ORM over Postgres, served at `/api`.
- **Spec**: `lib/api-spec/openapi.yaml` drives generated React Query hooks and Zod validators.
- **DB schema**: `lib/db/src/schema/index.ts` — users, plus per-user tables chat_messages, events, tasks, transactions, inbox_messages, preferences, watchlist. Every per-user table has a NOT NULL `user_id` FK to `users(id) ON DELETE CASCADE`, plus a btree index on `user_id` (watchlist instead has a compound unique index on (user_id, ticker)).
- **AI**: Anthropic via Replit AI Integrations (`claude-haiku-4-5`). System prompt + injected user-data context lives in `artifacts/api-server/src/lib/context.ts`.

## Required Environment Secrets
All secrets are managed via Replit Secrets (never stored in source code):

| Secret | Purpose |
|---|---|
| `APP_PASSWORD` | One-time bootstrap password. On first migration, if no users exist, the default owner account (`owner@atlas.local`) is seeded with this password. After multi-user support shipped, ongoing logins use per-user email/password. |
| `SESSION_SECRET` | Used to cryptographically sign session cookies |
| `AI_INTEGRATIONS_ANTHROPIC_BASE_URL` | Anthropic proxy base URL (Replit AI integration) |
| `AI_INTEGRATIONS_ANTHROPIC_API_KEY` | Anthropic proxy API key (Replit AI integration) |
| `DATABASE_URL` | PostgreSQL connection string (Replit managed) |

## Security Model
- **Authentication**: Per-user accounts (email + bcrypt-hashed password). Session cookie (`atlas_sess`) is the user id, signed with `SESSION_SECRET` via `cookie-parser`. Sessions last 7 days. `req.user` is populated by `requireSession` middleware which looks up the user from the cookie on every request.
- **Public routes**: `GET /api/healthz`, `GET /api/auth/status`, `POST /api/auth/login`, `POST /api/auth/signup`, `POST /api/auth/logout`.
- **Protected routes**: All other `/api/*` routes require a valid session. Any 401 response redirects the frontend to the login page.
- **Profile / account**: `PATCH /api/auth/me` updates the current user's display name; `POST /api/auth/change-password` rotates the password (validates the current password, rejects setting the same password, rejects accounts with no password hash); `POST /api/auth/set-password` lets a Google-only user (no `password_hash`) add an initial password (rejects with 409 if a password is already set). `DELETE /api/auth/google` clears `users.google_sub` so the user can disconnect Google sign-in, but only when the account still has a `password_hash` (otherwise returns 400 with a "set a password first" message); if Google was already not connected, it is a no-op that returns the user unchanged. The `AuthUser` returned by `/auth/status` includes both a `hasPassword` boolean and a `googleEmail` (the connected Google account email, or `null`). The frontend `/profile` page (sidebar nav: "Profile") shows a "Set a password" form when `hasPassword` is false, otherwise the "Change password" form, plus a "Sign-in methods" section listing email+password and Google with connect/disconnect controls (the disconnect button is disabled when there's no password). The user is shared across the app via a small React context (`artifacts/assistant/src/lib/auth-context.tsx`) so the sidebar user panel reflects display-name updates without a reload.
- **Per-user data**: Every private table (watchlist, chat_messages, events, tasks, transactions, inbox_messages, preferences) is scoped per user via a NOT NULL `user_id` FK with cascade delete. Every read, insert, update, and delete in `routes/{assistant,events,tasks,transactions,messages,preferences,dashboard,watchlist,onboarding}.ts` filters by `req.user.id`. The AI context builder in `lib/context.ts` takes `userId` and only pulls that user's events/tasks/transactions/preferences.
- **Onboarding**: New accounts start empty, but `users.welcomed_at` (nullable timestamp) tracks whether they've completed the welcome flow. `AuthUser.welcomedAt` exposes this to the client. When null, the frontend renders a one-screen welcome dialog (`artifacts/assistant/src/components/welcome-dialog.tsx`) with a tour of each section and two CTAs: "Start fresh" → `POST /api/auth/welcome` (just marks welcomed), or "Try with sample data" → `POST /api/onboarding/sample-data` (idempotent: seeds clearly-labelled `Sample:` rows for tasks/events/transactions/preferences and a single inbox message from sender "Mashwave Ai", then marks welcomed). The Preferences page also exposes a "Load samples" button so anyone who skipped initially can opt in later, plus a "Remove sample data" panel that appears whenever sample rows still exist (driven by `GET /api/onboarding/sample-data`, which counts remaining `Sample:`-prefixed rows / "Mashwave Ai" inbox messages); clicking it calls `DELETE /api/onboarding/sample-data`, which mirrors the seeding filters and deletes only the current user's sample rows across tasks, events, transactions, preferences, and inbox messages, then returns per-section counts so the UI can toast a summary and hide the panel. Sample rows are regular per-user rows — writable, deletable, and only visible to the user who seeded them. All three endpoints live in `routes/onboarding.ts`.
- **Rate limiting**: 120 req/min globally; 15 req/min on AI-backed endpoints (`POST /assistant/chat`, `POST /messages/:id/suggest-reply`, `GET /dashboard/briefing`, `GET /stocks/:ticker/analysis`); 10 failed attempts per 15 min on `POST /auth/login`, `POST /auth/signup`, `POST /auth/change-password`, and `POST /auth/set-password`.
- **Input limits**: 50 kb request body; chat content max 4000 chars; reply text max 2000 chars.
- **CORS**: Restricted to `https://${REPLIT_DEV_DOMAIN}` with `credentials: true`.

## Notable behaviors
- Chat replies that include `REMEMBER: <text>` lines are auto-extracted into the preferences table and hidden from the user-visible reply.
- Inbox messages are seeded conversation samples; "Send" marks them replied locally (real WhatsApp send/receive needs a paid third-party API).
- The dashboard summary loads instantly; the AI-generated daily briefing streams in afterward without blocking the page.

## Tests
- `pnpm test` runs the workspace test suites. Currently the `@workspace/api-server` package has `src/test/per-user-isolation.test.ts` (Node's built-in `node:test` runner via `tsx`, supertest against the Express app). The suite signs up two random throwaway users, seeds a row in every per-user table for User A and one for User B, then asserts that as User B: GETs on tasks, events, transactions, messages, preferences, chat history, and watchlist return only User B's rows; and PATCH/DELETE/POST send-reply/suggest-reply against User A's row IDs return 404 (or no-op for endpoints that always return 204) and leave User A's row intact in the DB. Test users are deleted on cleanup; cascade FKs wipe their per-user rows. The `test` validation command runs `pnpm test`.

## Migrations
Drizzle uses `push` (no formal migrations). When a schema change can't be applied with a clean `push` (e.g. adding a NOT NULL column with no default to a non-empty table), put the data migration in `scripts/src/*.ts` and wire it into `scripts/post-merge.sh` to run **before** `pnpm --filter db push`. The script must be idempotent so repeated runs are safe. Example: `scripts/src/migrate-multi-user.ts` adds the users table, seeds the default owner from `APP_PASSWORD`, and backfills `watchlist.user_id`.

## Stocks page
- `/stocks` page lets the user search any public ticker, view fundamentals + a 1-year price chart with 50/200-day SMAs, get an AI-generated informational summary, and maintain a persistent watchlist (capped at 100 tickers).
- Watchlist sidebar items are expandable: each item shows a chevron toggle that reveals an inline editor for an optional tag (e.g. `long-term`, `earnings watch`) and free-form notes (max 280 chars). Tags render as a small chip next to the ticker when set. Edits are saved via `PATCH /api/watchlist/:id` (notes/tag are both optional and nullable; empty values are stored as `NULL`).
- Above the watchlist, a row of tag-filter chips ("All" + one chip per distinct tag in use) lets the user focus on one theme. Selecting a specific tag shows a flat filtered list; "All" shows items grouped under collapsible per-tag headings (with an "Untagged" group last). The active filter and per-group collapsed state persist in `sessionStorage` (`stocks.watchlist.tagFilter`, `stocks.watchlist.collapsedGroups`) so they survive navigation and reload within a session.
- Yahoo Finance data via `yahoo-finance2` v3 in `artifacts/api-server/src/lib/stocks.ts`; quote (10-min TTL) and history (30-min TTL) caches are bounded LRU (200 entries).
- Analysis endpoint: prompt forbids buy/sell/hold recommendations; AI JSON output is Zod-validated and scanned by a regex policy guard — on violation or schema failure, a deterministic fallback is returned.
- Disclaimer banner at the top and a longer disclaimer paragraph at the bottom of the page; the analysis card includes its own short disclaimer line.

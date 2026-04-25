# Atlas — AI Personal Assistant

Atlas is a calm, intelligent personal assistant that manages your schedule, money, tasks, and conversations. It learns your habits over time and drafts replies to your incoming messages.

## Architecture
- **Frontend**: `artifacts/assistant` — React + Vite, wouter routing, TanStack Query, shadcn/ui, served at `/`.
- **API**: `artifacts/api-server` — Express + Pino, Drizzle ORM over Postgres, served at `/api`.
- **Spec**: `lib/api-spec/openapi.yaml` drives generated React Query hooks and Zod validators.
- **DB schema**: `lib/db/src/schema/index.ts` — chat_messages, events, tasks, transactions, inbox_messages, preferences, watchlist (unique index on ticker).
- **AI**: Anthropic via Replit AI Integrations (`claude-haiku-4-5`). System prompt + injected user-data context lives in `artifacts/api-server/src/lib/context.ts`.

## Required Environment Secrets
All secrets are managed via Replit Secrets (never stored in source code):

| Secret | Purpose |
|---|---|
| `APP_PASSWORD` | Password entered on the login screen to access Atlas |
| `SESSION_SECRET` | Used to cryptographically sign session cookies |
| `AI_INTEGRATIONS_ANTHROPIC_BASE_URL` | Anthropic proxy base URL (Replit AI integration) |
| `AI_INTEGRATIONS_ANTHROPIC_API_KEY` | Anthropic proxy API key (Replit AI integration) |
| `DATABASE_URL` | PostgreSQL connection string (Replit managed) |

## Security Model
- **Authentication**: Session cookie (`atlas_sess`) signed with `SESSION_SECRET` via `cookie-parser`. Login validates `APP_PASSWORD`; sessions last 7 days.
- **Public routes**: `GET /api/healthz`, `GET /api/auth/status`, `POST /api/auth/login`, `POST /api/auth/logout`.
- **Protected routes**: All other `/api/*` routes require a valid session. Any 401 response redirects the frontend to the login page.
- **Rate limiting**: 120 req/min globally; 15 req/min on AI-backed endpoints (`POST /assistant/chat`, `POST /messages/:id/suggest-reply`, `GET /dashboard/briefing`, `GET /stocks/:ticker/analysis`); 10 failed attempts per 15 min on `POST /auth/login`.
- **Input limits**: 50 kb request body; chat content max 4000 chars; reply text max 2000 chars.
- **CORS**: Restricted to `https://${REPLIT_DEV_DOMAIN}` with `credentials: true`.

## Notable behaviors
- Chat replies that include `REMEMBER: <text>` lines are auto-extracted into the preferences table and hidden from the user-visible reply.
- Inbox messages are seeded conversation samples; "Send" marks them replied locally (real WhatsApp send/receive needs a paid third-party API).
- The dashboard summary loads instantly; the AI-generated daily briefing streams in afterward without blocking the page.

## Stocks page
- `/stocks` page lets the user search any public ticker, view fundamentals + a 1-year price chart with 50/200-day SMAs, get an AI-generated informational summary, and maintain a persistent watchlist (capped at 100 tickers).
- Yahoo Finance data via `yahoo-finance2` v3 in `artifacts/api-server/src/lib/stocks.ts`; quote (10-min TTL) and history (30-min TTL) caches are bounded LRU (200 entries).
- Analysis endpoint: prompt forbids buy/sell/hold recommendations; AI JSON output is Zod-validated and scanned by a regex policy guard — on violation or schema failure, a deterministic fallback is returned.
- Disclaimer banner at the top and a longer disclaimer paragraph at the bottom of the page; the analysis card includes its own short disclaimer line.

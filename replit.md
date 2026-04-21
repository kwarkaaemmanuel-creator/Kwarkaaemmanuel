# Atlas — AI Personal Assistant

Atlas is a calm, intelligent personal assistant that manages your schedule, money, tasks, and conversations. It learns your habits over time and drafts replies to your incoming messages.

## Architecture
- **Frontend**: `artifacts/assistant` — React + Vite, wouter routing, TanStack Query, shadcn/ui, served at `/`.
- **API**: `artifacts/api-server` — Express + Pino, Drizzle ORM over Postgres, served at `/api`.
- **Spec**: `lib/api-spec/openapi.yaml` drives generated React Query hooks and Zod validators.
- **DB schema**: `lib/db/src/schema/index.ts` — chat_messages, events, tasks, transactions, inbox_messages, preferences.
- **AI**: Anthropic via Replit AI Integrations (`claude-haiku-4-5`). System prompt + injected user-data context lives in `artifacts/api-server/src/lib/context.ts`.

## Notable behaviors
- Chat replies that include `REMEMBER: <text>` lines are auto-extracted into the preferences table and hidden from the user-visible reply.
- Inbox messages are seeded conversation samples; "Send" marks them replied locally (real WhatsApp send/receive needs a paid third-party API).
- The dashboard summary loads instantly; the AI-generated daily briefing streams in afterward without blocking the page.

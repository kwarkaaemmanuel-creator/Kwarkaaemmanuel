# Threat Model

## Project Overview

Atlas is an AI personal-assistant application for a single user’s schedule, finances, tasks, preferences, and message drafting. The production application consists of a React + Vite frontend in `artifacts/assistant` and an Express + Drizzle + PostgreSQL API in `artifacts/api-server`, with Anthropic used server-side for chat, reply suggestions, and daily briefings.

Production-scope assumptions for this scan:
- `artifacts/mockup-sandbox` is dev-only and not deployed.
- `NODE_ENV` is `production` in deployed environments.
- TLS is provided by the platform.

## Assets

- **Personal assistant data** — calendar events, task lists, transactions, inbox messages, learned preferences, and chat history. This is highly sensitive personal data and includes behavioral and financial information.
- **Assistant outputs and automations** — AI-generated replies, briefings, and remembered preferences. Tampering can mislead the user, poison long-term memory, or trigger unsafe downstream behavior.
- **Application secrets** — database connection string and Anthropic integration credentials. Exposure would enable direct data access or third-party API abuse.
- **Database integrity** — the Postgres data backing all assistant features. Unauthorized writes would corrupt schedules, finances, memories, and conversation history.

## Trust Boundaries

- **Browser to API** — all frontend actions cross into `artifacts/api-server/src/routes/*`. The browser is untrusted; every non-public endpoint must authenticate and authorize requests server-side.
- **API to PostgreSQL** — route handlers and assistant context builders query and mutate the database through Drizzle. Any missing access control at the API layer exposes the full personal dataset.
- **API to Anthropic** — server routes send user data and assistant context to an external model provider. Only intended data should cross this boundary, and attacker-controlled prompts must not gain broader access than the caller already has.
- **Public vs authenticated surface** — `/api/healthz` can be public; assistant, dashboard, preferences, tasks, events, transactions, and inbox routes are privacy-sensitive and should be treated as authenticated surfaces.
- **Production vs dev-only** — `artifacts/mockup-sandbox`, generated build output, and utility scripts are out of scope unless separately proven reachable from the production app.

## Scan Anchors

- Production frontend entry: `artifacts/assistant/src/main.tsx`, `artifacts/assistant/src/App.tsx`
- Production backend entry: `artifacts/api-server/src/index.ts`, `artifacts/api-server/src/app.ts`
- Highest-risk API areas: `artifacts/api-server/src/routes/*.ts`, `artifacts/api-server/src/lib/context.ts`
- Sensitive data model: `lib/db/src/schema/index.ts`
- API contract: `lib/api-spec/openapi.yaml`
- Usually ignore as dev-only: `artifacts/mockup-sandbox/**`, `scripts/**`, generated outputs

## Threat Categories

### Spoofing

The application handles a single user’s highly sensitive personal data, so the API must reliably distinguish the real user from everyone else. All non-health routes must require a valid authenticated identity, and any future webhook or external callback must be authenticated before it can affect user data.

### Tampering

Events, tasks, transactions, inbox state, preferences, and chat history must only be writable by the legitimate user or a tightly scoped trusted integration. Server-side validation must constrain request bodies, but validation alone is not enough: mutating routes must also enforce authentication and object-level authorization.

### Information Disclosure

The API exposes schedules, finances, message contents, chat logs, and learned preferences. These routes must never be publicly readable, AI context construction must only include data the caller is authorized to access, and logs/error responses must avoid leaking secrets or sensitive record contents.

### Denial of Service

AI-backed routes and broad list endpoints can be more expensive than simple CRUD. Publicly reachable endpoints that trigger model calls or unbounded repeated reads must be protected by authentication and, where appropriate, rate limiting or quotas so an attacker cannot consume compute or degrade availability.

### Elevation of Privilege

Because the app currently has one logical owner, any missing server-side authorization effectively becomes full privilege escalation. The system must ensure that no unauthenticated caller — and no lower-privileged caller if multi-user support is added later — can read or mutate assistant data, clear chat history, or invoke AI actions over another user’s data.

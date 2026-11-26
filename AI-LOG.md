# AI-LOG.md

## 1. AI Tools & Models Used
- **Google Gemini:** Used as an architectural reviewer and technical sounding board—breaking the assignment into incremental phases, stress-testing concurrency and database edge cases before writing code, and reviewing generated modules for security and correctness.
- **Google Antigravity IDE:** Used as the primary coding agent inside my workspace to scaffold the TypeScript/Express project structure, generate Prisma models and migrations, implement middleware and provider adapters, and draft Jest/Supertest integration tests from scoped prompts.

## 2. Where the AI Was Wrong or Misleading (and How I Caught It)
 1. "Antigravity imported/validated process.env in src/config/env.ts without calling import 'dotenv/config' first, causing startup validation to fail locally even with a valid .env file. I caught it immediately when running npm run dev and fixed the module load order." 

- **Redis `lazyConnect` vs. Graceful Shutdown (`src/db/redis.ts` & `src/server.ts`):**
  - *What happened:* During Phase 1 scaffolding, Antigravity configured `ioredis` with `lazyConnect: true` while also calling `redis.quit()` unconditionally inside the `SIGINT`/`SIGTERM` shutdown handler.
  - *How I caught it:* While reviewing the generated lifecycle code before moving to Phase 2, I noticed that if the server receives a termination signal before any Redis command (like `/health` or rate limiting) has actually opened a socket, `ioredis` with `lazyConnect: true` can throw or hang depending on connection state.
  - *Fix:* Guarded the shutdown cleanup so `redis.quit()` is only invoked when `redis.status === 'ready'` or `'connecting'`, falling back to `redis.disconnect()` otherwise.
- **Snake_Case SQL Identifiers vs. Prisma Model Names (`src/repositories/budget.repository.ts`):**
  - *What happened:* When implementing the raw atomic `INSERT ... ON CONFLICT` query, the initial draft used camelCase Prisma field names (`"apiKeyId"`, `"requestCount"`), whereas `prisma/schema.prisma` mapped tables and columns to PostgreSQL snake_case (`"daily_usages"`, `"api_key_id"`, `"request_count"`).
  - *How I caught it:* Inspected `prisma/migrations/*_init/migration.sql` before finalizing `budget.repository.ts` and aligned every identifier in the raw SQL query with the exact DDL in PostgreSQL.
- **Middleware Ordering for Request IDs and Budget Preservation (`src/app.ts` & `src/routes/chat.routes.ts`):**
  - *What happened:* Initially, `express.json()` ran before `requestIdMiddleware` (causing `400 INVALID_JSON` errors to lack a real `requestId`), and `budgetMiddleware` ran before `validateBody(chatCompletionSchema)` (allowing malformed `400` requests to consume a daily quota slot).
  - *Fix:* Moved `requestIdMiddleware` ahead of `express.json()` in `src/app.ts` and reordered the chat route chain to `[authMiddleware, rateLimitMiddleware, validateBody(chatCompletionSchema), budgetMiddleware]`.
- **Deterministic Mock Triggers for Integration Testing (`src/providers/mock.provider.ts`):**
  - *What happened:* Testing single-retry recovery and `AbortController` timeouts against live external APIs is flaky and slow in CI.
  - *Fix:* Added deterministic prompt triggers (`__SIMULATE_TRANSIENT_ONCE__`, `__SIMULATE_TIMEOUT__`, and `__SIMULATE_ERROR__`) to `MockProvider` so Jest/Supertest integration tests deterministically verify retry recovery, `504` timeouts, and `502` failure logging.

## 3. Where I Overrode the AI's Suggestion (and Why)
- **Keeping a Modular Monolith & Request-Count Budgets Instead of Over-Engineering:**
  - *What happened:* When scaffolding a gateway service, AI tools tend to default toward heavy abstractions—suggesting message queues (like BullMQ) for async usage logging, multi-tier token pre-reservation engines, or unnecessary wrapper classes.
  - *Why I overrode it:* Although I have built BullMQ/Redis worker systems before, introducing async queue workers for a weekend MVP adds deployment complexity and risks losing billing records if a worker crashes. I explicitly constrained the architecture to a single-process modular monolith using TypeScript, Express, PostgreSQL (Prisma), and Redis (`ioredis`), with synchronous usage persistence and atomic PostgreSQL request-count quotas (`INSERT ... ON CONFLICT`) that I can reason about from first principles and prove correct under concurrency.

## 4. How I Stayed in Control of Code I Didn't Type by Hand
- **Phase-by-Phase Gating:** Rather than asking Antigravity to generate the whole service in one shot, I broke development into 11 small phases (foundation, schema, auth, atomic budgets, provider adapter, usage logging, resilience, rate limiting, tests, deployment, docs) and verified `npm run build` and local endpoints after each step.
- **Secrets & Credential Boundaries:** I audited `src/config/env.ts` (Zod fail-fast validation) and `.gitignore` manually to verify that upstream provider keys (`OPENAI_API_KEY`) live strictly in server environment variables, and that virtual API keys are hashed with HMAC-SHA256 + a server-side pepper before touching PostgreSQL so plaintext keys are never persisted.
- **Budget & Concurrency Logic:** Instead of trusting ORM-level read-then-write checks, I reviewed the raw atomic SQL upsert logic on `DailyUsage` line-by-line to confirm PostgreSQL row-level locking prevents two simultaneous requests from consuming the final daily quota slot.
- **Provider & Retry Boundaries:** I inspected the provider adapter to ensure timeouts are enforced, retries happen at most once strictly on transient network/5xx/429 failures (never on `400`/`401` client errors), and failed upstream calls are still logged in `UsageLog`.

## 5. Something I Learned From Scratch This Weekend
- **Atomic Quota Enforcement (`INSERT ... ON CONFLICT`) & Fail-Closed Rate Limiting:**
  - *What was new:* While I had used PostgreSQL and Redis in previous projects, I had never combined an HMAC-peppered API key gateway with race-condition-proof daily quota enforcement and fail-closed Redis rate limiting.
  - *How I got up to speed:* I mapped out the exact race condition where two parallel requests check `requestCount < dailyLimit` at the same millisecond and both pass. After studying how PostgreSQL's `INSERT ... ON CONFLICT DO UPDATE ... WHERE request_count < limit` serializes conflicting writes at the row level, I implemented it in the budget repository and wrote concurrent Supertest tests firing parallel requests at a key with a limit of 2 to verify only 2 succeed and the rest cleanly receive HTTP `429`/`402`.
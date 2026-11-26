# Minimal LLM Gateway

A production-oriented **Minimal LLM Gateway** built with **TypeScript, Node.js, Express, PostgreSQL (Prisma ORM), Redis (`ioredis`), Zod, Helmet, and Docker**.

It sits between client applications and external LLM providers, enforcing virtual API key authentication, fail-closed per-key Redis rate limiting, atomic PostgreSQL daily request budgets, bounded single-retry resilience, and per-request usage/cost logging.

---

## Request Lifecycle Architecture

```text
Client Request (Authorization: Bearer gw_...)
   │
   ▼
[1. Helmet + RequestIdMiddleware]   ──► Attaches X-Request-Id (UUID)
   │
   ▼
[2. express.json (1MB limit)]       ──► Parses JSON body
   │
   ▼
[3. AuthMiddleware]                 ──► HMAC-SHA256(token, API_KEY_PEPPER)
   │                                    Looks up VirtualApiKey in PostgreSQL
   ▼
[4. RateLimitMiddleware (Redis)]    ──► Atomic Lua INCR + EXPIRE (60s window)
   │                                    Fail-closed: Redis error -> 503
   ▼
[5. ValidateBody (Zod)]             ──► Rejects invalid payloads & stream: true (400)
   │                                    Runs BEFORE budget check to preserve quota
   ▼
[6. BudgetMiddleware (PostgreSQL)]  ──► Atomic INSERT ... ON CONFLICT ... WHERE
   │                                    Admitted requests count even if LLM fails
   ▼
[7. GatewayService]                 ──► ProviderRegistry (mock | openai)
   │                                    AbortController timeout + max 1 transient retry
   ▼
[8. Usage & Cost Persistence]       ──► Writes UsageLog (200 or 5xx) + DailyUsage spend
   │
   ▼
JSON Response (+ X-Request-Id & X-RateLimit-* headers)
```

---

## Quickstart

### Option A: Docker Compose (Recommended)

Starts PostgreSQL, Redis, and the production-built gateway container (running `prisma migrate deploy` automatically on boot):

```bash
docker compose up --build
```

Verify health:

```bash
curl http://localhost:3000/health
```

*(Note: To seed development keys against the Dockerized PostgreSQL instance, run `npm run db:seed` with `DATABASE_URL` pointing to `localhost:5432`.)*

### Option B: Local Development

1. **Install dependencies & configure environment:**

```bash
npm install
cp .env.example .env
```

Ensure PostgreSQL and Redis are running locally and update `DATABASE_URL`, `REDIS_URL`, and `API_KEY_PEPPER` (minimum 32 characters) in `.env`.

2. **Run database migrations and seed development keys:**

```bash
npm run db:migrate -- --name init
npm run db:seed
```

The seed script creates two deterministic keys:
- `gw_test_standard_key_0000000000000001` (`dailyRequestLimit: 100`, `rateLimitPerMin: 20`)
- `gw_test_lowbudget_key_000000000000002` (`dailyRequestLimit: 2`, `rateLimitPerMin: 10`)

3. **Start the dev server:**

```bash
npm run dev
```

---

## API Endpoints

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Checks PostgreSQL (`SELECT 1`) and Redis (`PING`) with a 2s timeout. Returns `200` (`ok`) or `503` (`degraded`). |
| `GET` | `/v1/me` | Bearer | Returns metadata and quota limits for the authenticated virtual API key. |
| `POST` | `/v1/chat/completions` | Bearer | Non-streaming chat completion proxy with rate limiting, atomic daily budget, timeout, 1x retry, and usage logging. |
| `GET` | `/v1/usage` | Bearer | Returns recent `UsageLog` entries for the authenticated key (`?limit=1..100`, default `50`). |
| `GET` | `/v1/usage/summary` | Bearer | Returns aggregated token counts, request count, and estimated USD spend for the authenticated key. |

---

## Example Requests

### Chat Completion (`POST /v1/chat/completions`)

```bash
curl -X POST http://localhost:3000/v1/chat/completions \
  -H "Authorization: Bearer gw_test_standard_key_0000000000000001" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gpt-4o-mini",
    "messages": [
      { "role": "user", "content": "Explain atomic SQL upserts in one sentence." }
    ]
  }'
```

### Usage Summary (`GET /v1/usage/summary`)

```bash
curl http://localhost:3000/v1/usage/summary \
  -H "Authorization: Bearer gw_test_standard_key_0000000000000001"
```

---

## Running Tests

The integration test suite uses **Jest** and **Supertest** against the real Express app, PostgreSQL, and Redis (with `LLM_PROVIDER=mock` for deterministic provider simulation):

```bash
npm run build
npm test
```

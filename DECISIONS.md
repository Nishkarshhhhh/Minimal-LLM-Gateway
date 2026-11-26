# Architectural Decisions (`DECISIONS.md`)

This document captures the key engineering trade-offs made in the Minimal LLM Gateway.

---

## 1. Modular Monolith Over Microservices
- **Decision:** Structure the application as a single Express.js process with strict internal module boundaries (`routes → controllers → services → repositories/providers`).
- **Rationale:** Separating auth, rate limiting, budget checks, and proxying into separate microservices would add network latency, distributed tracing complexity, and deployment overhead without solving any real bottleneck at this scale. A modular monolith keeps the request lifecycle easy to reason about, test with Supertest, and containerize.

## 2. HMAC-SHA256 + Server Pepper for Virtual API Keys
- **Decision:** Hash virtual API keys with `HMAC-SHA256` using a server-side `API_KEY_PEPPER` instead of `bcrypt` or `argon2`.
- **Rationale:** Passwords are low-entropy and require intentionally slow hashing to resist offline brute-force attacks. Virtual API keys are high-entropy random tokens (`24`+ random bytes), which are immune to dictionary attacks. Slow hashing on every API request would add ~100ms of CPU overhead and create a CPU-exhaustion DoS vector. `HMAC-SHA256` is fast, deterministic (enabling `O(1)` indexed lookups on `key_hash`), and protected against rainbow tables by `API_KEY_PEPPER`.

## 3. Atomic PostgreSQL `INSERT ... ON CONFLICT ... WHERE` for Daily Quotas
- **Decision:** Enforce per-key daily request budgets using a single atomic PostgreSQL upsert-with-guard on `daily_usages(api_key_id, usage_date)` rather than a read-then-write ORM check.
- **Rationale:** Under concurrent load, two requests reading `request_count < limit` simultaneously would both pass and exceed the quota. PostgreSQL's `ON CONFLICT ("api_key_id", "usage_date") DO UPDATE ... WHERE "request_count" < $limit RETURNING "request_count"` serializes conflicting writes at the row level, guaranteeing strict quota enforcement. Admitted requests remain counted even if the upstream provider later fails, preventing abuse via failing prompts.

## 4. Fail-Closed Redis Lua Fixed-Window Rate Limiter
- **Decision:** Use an atomic Redis Lua script (`INCR` + conditional `EXPIRE` on first hit) for per-minute rate limiting, and fail closed with HTTP `503 RATE_LIMITER_UNAVAILABLE` if Redis is unreachable.
- **Rationale:** The Lua script eliminates the race condition between `INCR` and `EXPIRE` in a single round-trip. Failing closed rather than failing open ensures a Redis outage never exposes downstream LLM provider credits to unbounded traffic spikes.

## 5. Bounded 1-Retry + `AbortController` Per-Attempt Timeout Policy
- **Decision:** Enforce a per-attempt `AbortController` timeout (`PROVIDER_TIMEOUT_MS`) and allow at most **1 retry** (`maxRetries = 1`) after `PROVIDER_RETRY_DELAY_MS`, strictly on transient errors (`429`, `502`, `503`, `504`, `AbortError`, network `TypeError`).
- **Rationale:** Bounding retries to 1 avoids tail-latency amplification and retry storms while recovering cleanly from transient upstream blips. Client errors (`400`, `401`, `403`, `404`, `422`) are never retried.

## 6. Non-Streaming Completions & `Decimal(12, 6)` Cost Accounting
- **Decision:** Support only non-streaming `chat/completions` (`stream: true` is rejected with `400 VALIDATION_ERROR`) and store USD cost estimates in PostgreSQL `DECIMAL(12, 6)`.
- **Rationale:** Non-streaming responses provide exact `usage` token counts from the provider before returning to the client, enabling accurate synchronous `UsageLog` persistence. Using fixed-point `Decimal(12, 6)` avoids IEEE-754 floating-point rounding drift in micro-cent LLM billing totals.

## 7. Production Roadmap
To evolve this MVP into a multi-tenant production platform without rewriting the core:
1. **Admin Key-Management Endpoints:** Add `POST /admin/keys`, `PATCH /admin/keys/:id/revoke`, and key rotation endpoints behind an `ADMIN_API_KEY` or OIDC admin guard.
2. **Streaming (SSE) Token Accounting:** Support `stream: true` with `stream_options: { include_usage: true }` and SSE chunk pass-through, persisting `UsageLog` on stream completion.
3. **Observability & Metrics:** Export Prometheus counters/histograms (`gateway_requests_total`, `gateway_provider_latency_ms`, `gateway_budget_rejections_total`) and structured `pino` JSON logs.

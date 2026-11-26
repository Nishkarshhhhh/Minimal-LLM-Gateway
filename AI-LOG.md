AI Usage Log - Minimal LLM Gateway

Tools Used
Gemini for planning the architecture, talking through concurrency edge cases, and writing prompts.
Google Antigravity IDE for generating the TypeScript boilerplate, Prisma schema, middleware, and Jest tests.

How I Worked
Instead of asking the AI to dump the whole project in one go, I broke the build into 10 small steps (setup, database schema, auth, atomic daily budgets, mock/OpenAI providers, usage logs, retries, Redis rate limiting, tests, and Docker). After each step, I ran tsc and tested the endpoints locally in PowerShell before moving to the next part.

Notes & Fixes Along the Way

1. Windows .env file issue
When I first created .env in Windows, Prisma could not find the database URL because the file actually got saved as .env.txt. Renamed it properly and updated .gitignore so secrets stay out of git.

2. SQL column names in raw upsert query
For the daily request limit, I wanted an atomic PostgreSQL upsert so parallel requests would not bypass the quota. The first draft of the raw SQL query used camelCase column names from the Prisma model, which would fail against the actual snake_case columns created in migration.sql (api_key_id, usage_date, request_count, daily_limit). Checked the generated migration file and fixed the SQL column names before running it.

3. Middleware order bugs
During local testing with malformed JSON, the error response returned requestId as "unknown" because express.json() was mounted before requestIdMiddleware in app.ts. Moved requestIdMiddleware to the very top of the middleware chain so even JSON parse errors get a proper request ID.
Also noticed that if a client sent an invalid request body (like stream: true), the budget middleware was running before body validation and burning a daily request slot. Reordered the route middleware to auth -> rateLimit -> validateBody -> budget so bad requests fail early without touching the quota.

4. PowerShell curl quoting
Windows PowerShell kept breaking JSON strings when passing them to curl.exe, which actually helped verify that the global error handler catches SyntaxError and returns a clean 400 INVALID_JSON response. Switched to Invoke-RestMethod and Invoke-WebRequest -UseBasicParsing for manual testing.

5. Deterministic testing for retries and timeouts
To verify the single transient retry and timeout behavior without relying on flaky external APIs, I added two test triggers in MockProvider (__SIMULATE_TRANSIENT_ONCE__ and __SIMULATE_TIMEOUT__). That let me confirm in Jest that a 502 on the first attempt retries once and succeeds, and that 10 concurrent requests against a limit of 3 allow strictly 3 through.

6. Docker startup port conflict
When testing docker compose up --build, the Redis and gateway containers failed to bind ports 6379 and 3000 because my local dev server and standalone Phase 1 containers were still running. Stopped those first, verified prisma migrate deploy ran cleanly on container boot, and checked GET /health.
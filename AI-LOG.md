======================================================================
PROJECT JOURNAL: MINIMAL LLM GATEWAY
Date: November 26, 2026
Tools: Gemini (architecture & debugging), Google Antigravity IDE (code generation)
======================================================================

[ Entry 1: Planning & Setup ]

    Before writing any code, I used Gemini to map out the request lifecycle and
    figure out how to handle concurrency without overcomplicating the stack.
    Instead of generating the entire project in one prompt, I broke the build
    into 10 smaller stages (setup, Prisma schema, auth, atomic daily budgets,
    provider adapters, usage tracking, retries, Redis rate limiting, tests, and
    Docker) and verified each piece locally with tsc and PowerShell.

    Hit a small snag early on: Windows saved my initial environment file as
    .env.txt instead of .env, so Prisma couldn't find DATABASE_URL. Fixed the
    filename and double-checked .gitignore so local secrets never get tracked.


[ Entry 2: Atomic Daily Quotas & SQL Column Mismatch ]

    To stop parallel requests from bypassing the daily request limit, I needed
    an atomic PostgreSQL upsert rather than a separate SELECT followed by an
    UPDATE. Antigravity's first draft of the raw SQL query used camelCase field
    names from the Prisma schema (apiKeyId, requestCount).

    When I checked the generated migration.sql file, the actual database columns
    were snake_case (api_key_id, usage_date, request_count, daily_limit). I
    caught the mismatch before running it, updated the raw query to match the
    exact column names, and verified the upsert under load.


[ Entry 3: Middleware Order Bugs ]

    While testing malformed JSON payloads locally, the API returned "unknown"
    for the requestId because express.json() was mounted before
    requestIdMiddleware in app.ts. Moving requestIdMiddleware to the top of the
    pipeline fixed it so even JSON syntax errors carry a proper trace ID.

    I also noticed that invalid chat payloads (like stream: true) were hitting
    budgetMiddleware before body validation and wasting a daily quota slot.
    Reordered the route pipeline to:

        auth -> rateLimit -> validateBody -> budget

    Now bad payloads get rejected immediately at 400 without touching Postgres.


[ Entry 4: Local Testing & Deterministic Failure Triggers ]

    Windows PowerShell kept stripping double quotes when passing JSON strings
    to curl.exe. Ironically, that proved the global error handler catches JSON
    SyntaxErrors cleanly and returns 400 INVALID_JSON. Switched to PowerShell's
    Invoke-RestMethod and Invoke-WebRequest -UseBasicParsing for manual checks.

    To test retries and timeouts reliably without depending on flaky external
    APIs, I added two triggers inside MockProvider:
        1. __SIMULATE_TRANSIENT_ONCE__ (fails with 502 on try 1, succeeds on retry)
        2. __SIMULATE_TIMEOUT__ (holds the request until AbortController fires)

    That made it straightforward to write Jest + Supertest integration tests
    covering retry recovery, 504 timeouts, Redis rate limits, and 10 parallel
    requests racing against a daily limit of 3.


[ Entry 5: Docker Compose Verification ]

    Running docker compose up --build failed on the first try because ports
    3000 and 6379 were already bound by my local dev server and standalone
    containers from earlier testing. Stopped the local processes, brought the
    Compose stack up cleanly, verified that prisma migrate deploy ran on boot,
    and confirmed GET /health returned 200 OK.
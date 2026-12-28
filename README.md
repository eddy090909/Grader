# TA Grading Assistant

Grade intro-Python assignments for NEON: upload the Canvas submissions zip, the app runs every submission in a
browser sandbox (Pyodide), AI grades against the rubric with evidence, and the TA reviews and approves in batches.

**Tests decide correctness, the AI explains and handles judgment calls, the TA inputs the final grade.**
Nothing is ever published to students automatically.

## Stack

Next.js (App Router, TypeScript) · Tailwind · Supabase (Postgres, Auth, RLS on every table) · Anthropic API
(server only) · Pyodide in Web Workers · Vercel + Vercel Cron · Vitest · Playwright.

## Local development

Requires Node 20+ and Docker (for the local Supabase stack).

```bash
npm install                 # also copies the Pyodide runtime into public/pyodide
npm run db:start            # local Supabase (Postgres, Auth, Mailpit) — prints keys
npm run db:reset            # apply migrations + seed the sample assignment
cp .env.example .env.local  # fill in the keys printed by db:start
npm run dev:mock-ai         # canned AI responses, no API spend
```

Sign in with any email: local magic-link emails land in Mailpit at http://127.0.0.1:54324.
The sample class is in `seed/canvas-submissions.zip` (assignment “Positive / negative / zero, repeat 10 times”).

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server with the real Anthropic API (needs `ANTHROPIC_API_KEY`; without it, tests-only mode) |
| `npm run dev:mock-ai` | Dev server with canned AI responses |
| `npm run dev:preview` | Mock AI + a password test account (`preview@example.org`) + Supabase proxied through the app, so it can be opened from another device or preview pane. Local stack only; never set `NEXT_PUBLIC_DEV_PREVIEW` in production |
| `npm test` | Vitest unit tests |
| `npm run build && npm run test:e2e` | Playwright happy path (mock AI; needs the local Supabase stack) |
| `npm run eval:models` | Grades the seed submissions with both models and compares them (`MOCK_AI=1` for a dry run) |
| `npm run seed` | Upserts the sample assignment into any Supabase project (uses `.env.local`) |

## Deploying (Vercel + Supabase)

1. Create a Supabase project; run the SQL in `supabase/migrations/` (or `supabase db push`), then `npm run seed`.
2. In Supabase Auth: enable Email (magic link) and Google; add `https://<your-domain>/auth/callback` to redirect URLs.
3. In Vercel, set every variable from `.env.example`. `vercel.json` schedules the daily cleanup cron, which
   calls `/api/cron/cleanup` with `Authorization: Bearer $CRON_SECRET`.
4. Optional Canvas integration: set `CANVAS_TOKEN_ENCRYPTION_KEY`; each TA connects their own token in Settings.
5. Run `npm run eval:models` once with real keys before launch.

## How grading works

- **Sandbox**: each test runs the student's program in a Pyodide worker with `input()` fed from the test, 5 s timeout
  (the worker is killed and replaced), stdout/stderr/exception + line captured, `js`/`pyodide.http`/`pyodide.ffi`
  imports blocked. Up to 3 workers.
- **Cost tiers** (`src/lib/grading/tiers.ts`): all tests pass and no style items → no AI call; all pass with style
  items → a short style-only call; otherwise the default model; escalate to the stronger model on low confidence,
  repeated invalid output, or crash/timeout with partial-credit items; tests-only when the monthly cap is reached
  or no key is configured.
- **One AI call per request**: the browser drives grading one submission per request (max 5 in flight); the server
  keeps retry/escalation state on the grade row, so every request fits a short serverless time limit.
- **Validation** (`src/lib/grading/validate.ts`): deductions need evidence, points are clamped, test-linked items
  follow the tests.
- **Privacy**: the AI sees only `Student N` and code with the student's name scrubbed. Student data is deleted on
  export (default) or after 30 days by the cron job; anonymous class stats are kept.

See `PROGRESS.md` for status by phase.

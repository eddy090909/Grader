# Progress

## Phase 1 — Core ✅

**Acceptance:** 50 unit tests pass (`npm test`), Playwright happy path + admin test pass in mock-AI mode
against a local Supabase stack (`npm run build && npm run test:e2e`), typecheck and lint clean.

### What works
- **Auth & access**: open sign-up via email magic link or Google (Supabase Auth). Profiles created by trigger;
  `ADMIN_EMAILS` accounts are promoted to admin on sign-in. RLS on every table: a TA only sees their own sessions,
  submissions, results and grades; the assignment library is shared (creator or admin can edit/delete).
  Column-level grants stop TAs from writing usage counters, profile roles/caps or grade accounting fields
  (verified with a two-user check).
- **Usage caps**: per-account monthly cap of AI-graded submissions (`DEFAULT_MONTHLY_CAP`, admin-editable). When
  it's hit, grading switches to tests-only mode with a banner; nothing already graded is lost.
- **Assignment library & setup**: search, create/edit, structured rubric rows (points, severity, linked tests,
  partial credit), “Paste rubric” → AI converts to rows to confirm, “Draft tests with AI” (keep/discard each),
  hand-written tests, “Try on reference solution” (runs the tests in the sandbox and warns on failures).
  Grading is blocked until an assignment has at least one test.
- **Upload**: Canvas zip parsing with a tolerant filename parser (late files, `-1` re-upload suffixes, odd names
  grouped by prefix and flagged), non-`.py` files listed, grouping preview where the TA can rename students,
  toggle late, and move files; the TA is asked once per session for the entry file when it can't be detected.
- **Sandbox**: Pyodide Web Workers (3), all files written to the virtual FS (multi-file imports work), entry
  detection, `input()` echo + `EOFError` with “Program asked for more input than the test provides.”, 5 s timeout
  with worker replacement, exception type/message/line in the student's file, best-effort import blocking,
  three match modes, live progress.
- **AI grading** (server, one call per request): structured output via a strict `submit_grade` tool, shared parts
  (instructions, rubric, tests, rules) first with prompt caching, code with line numbers, run results.
  Validation drops evidence-less deductions, clamps points, and enforces the test-linked rules. Minor deductions
  are recorded but only subtracted when the TA ticks “deduct”.
- **Cost tiers**: deterministic (no call), style-only, default model, escalation (low confidence, invalid output
  twice, crash/timeout + partial credit, or TA's “Re-grade with stronger model”; both results kept in
  `grades.history`), tests-only fallback. Tokens, calls, escalations and estimated cost tracked per call
  (`src/config/pricing.ts`); “This class cost about $X” on the review screen; totals on the admin page.
- **Review**: queue colors, mistake-groups view (one AI call per session merges issue tags) with “Apply to all in
  group” / “Don't deduct for anyone” / “Subtract for all” (minor), student list with expandable detail (code with
  cited lines highlighted, per-test input/expected/actual/error, deductions with severity, final score, comments),
  Approve → opens next unapproved, “Approve all green”, `j`/`k`/`a`/`e`/`Enter` shortcuts, per-submission error
  state with Retry.
- **Export**: simple CSV and Canvas gradebook fill (matched by Canvas user ID, choose the column); confirm dialog
  naming unapproved students; “Delete student data now” (default yes) after export.
- **Privacy & retention**: AI sees only `Student N`; student names (and, for Canvas `lastnamefirstname` keys, the
  first/last name parts) are scrubbed from code. Daily Vercel Cron (`vercel.json`) purges sessions past
  `expires_at`; anonymous class stats are kept in `session_stats`.
- **Admin page**: accounts with usage, cap editor, estimated spend, escalation rate; library assignments with
  edit/delete.
- **Tooling**: `npm run dev:mock-ai`, seed assignment + 8-submission Canvas zip (`seed/`), `npm run eval:models`
  (runs tests in Pyodide under Node, grades with both models, prints scores, diff, deduction agreement, cost,
  flags diffs > 1 point).

### Small additions beyond the spec (no behavior changes)
- Deductions carry an `issue_tag` so mistake groups can be linked to the exact deductions they contain.
- Extra internal columns: `grades.status/error/history/pending_step/validation_failures/cost_usd/...`,
  `grading_sessions.mistake_groups/entry_choice/session_cost_usd`, and a `session_stats` table for the anonymous
  aggregates kept after deletion.
- `grading_mode` also has `deterministic` (all tests passed, no AI call needed) to tell it apart from tests-only.
- Partial-credit cap when a linked test fails: at most `points × max(fraction of linked tests passed, 0.5)`, and
  always below full marks.

### Not verified / left for later
- The real Anthropic call path is type-checked and mirrors the mock end to end, but has **not** been run against the
  live API here (no key in this environment). Run `npm run eval:models` with real keys before launch.
- Google OAuth needs provider credentials in Supabase; only the magic-link path is exercised by tests.

## Phase 2 — Smarter
Not started.

## Phase 3 — Canvas integration
Not started.

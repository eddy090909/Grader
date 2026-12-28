# Progress

## Phase 1 — Core ✅

**Acceptance:** unit tests pass (`npm test`), Playwright happy path + admin test pass in mock-AI mode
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

## Phase 2 — Smarter ✅

**Acceptance:** 58 unit tests pass; Playwright (3 tests: Phase 1 happy path, admin caps, Phase 2 path) passes in
mock-AI mode; typecheck and lint clean.

### What works
- **Overrides become shared rules**: when a TA changes a deduction's points or removes it (in a student's detail or
  on a mistake-group card), an “Apply to all similar?” panel offers to apply the same change to every other student
  with that mistake, and to save it as an assignment rule (`{"match": "…", "action": "never deduct"}` or
  `{"match": "…", "points": N}`). Rules live on the shared assignment (any TA grading it can add one; a newer rule
  for the same mistake replaces the older one), are included in every grading prompt, and are listed on the
  assignment page where the rule's author, the assignment's creator or an admin can remove them. The setup form no
  longer overwrites rules when saving.
- **Calibration (“Grade 2 yourself first”)**: optional checkbox on the upload screen. After the tests run, grading
  pauses and the TA scores two contrasting submissions by hand (per-item points, optional notes and comment;
  “Pick another”, or skip). Those examples, with their anonymized code and test results, go into the cached shared
  part of the prompt as few-shot calibration; the hand-graded submissions keep the TA's scores as final.
- **Class insights panel**: after grading, the most common mistake groups with % of students and a one-line summary
  (“60% missed the zero case; …”), ignoring deductions the TA removed.
- **Similarity flag**: comments/whitespace stripped, strings and identifiers replaced with placeholders, Jaccard on
  token 5-grams across all of a submission's files; > 0.9 adds a private, neutral note (“Similar to another
  submission (Student X)”) shown only to the TA with a 🔒 label. Never exported, never in comments, never red-queued.
  Computed server-side in the per-session grouping step.
- **Editable student comments with a tone toggle**: brief or encouraging (per session, applies to all suggested
  comments and the export); edited comments stick, with “reset to suggested”.
- Mock AI honors assignment rules, so rules can be seen working end to end without API spend.

### Notes
- On the seed class, honest submissions score up to 0.87 similarity (intro programs are naturally alike), so
  the 0.9 threshold sits close to normal variation. Programs under 25 tokens are ignored.
- Rules are applied through the prompt (as specified), not by the validator, so a real model may still need the
  TA to apply a group change now and then.

## Phase 3 — Canvas integration ✅

**Acceptance:** 67 unit tests pass; Playwright (4 tests, including a Phase 3 path against a fake Canvas API)
passes in mock-AI mode; typecheck and lint clean.

### What works
- **Canvas personal access token per TA, stored encrypted**: Settings → Canvas. The token is checked against
  `/api/v1/users/self`, then stored AES-256-GCM encrypted (`canvas_credentials`, no RLS access for users at all;
  only the server reads it). Only the last 4 characters are ever shown. Disconnect removes it.
- **Pull submissions directly from Canvas**: on the upload screen, “Pull from Canvas” → course → assignment →
  submissions are fetched page by page (each request short), `.py` attachments downloaded on the server, real
  student names, Canvas user/submission IDs and late flags filled in, then the same grouping preview as the zip.
  Non-`.py` attachments and students with no Python files are listed.
- **Push approved grades and comments to SpeedGrader**: export page → “Post to Canvas…” shows every student, score
  and comment that will be sent, lists who won't be (unapproved / no Canvas ID), and requires ticking
  “I've checked every student and score above” before anything is posted. One request per student; per-student
  results; already-posted grades are skipped unless the TA chooses to re-post. The server refuses unapproved grades
  and requests without the confirmation flag. The similarity note is never sent.
- **Safety**: Canvas base URL must be https (http://localhost only with `CANVAS_ALLOW_HTTP=1` for tests), no IPs;
  the token is only sent to that origin (file downloads on other hosts rely on Canvas's verifier URL).

### Decision to confirm
- Token encryption uses a new server-only env var, **`CANVAS_TOKEN_ENCRYPTION_KEY`** (in `.env.example`). Without
  it, Canvas features are off and the app works exactly as in Phases 1–2. Tell me if you'd prefer Supabase Vault.

### Not verified
- Tested against a fake Canvas API (`tests/e2e/fake-canvas.ts`) that mirrors the real endpoints; not yet run
  against a real Canvas instance.

## Review round 1 — improvements to the existing app

Architecture and core logic unchanged. 76 unit tests and all 4 Playwright tests pass on a production build.

- **Saving is safe and visible**: per-grade save queue (one write in flight, later edits merged, last value wins)
  replaces keystroke-level overlapping writes that could leave a stale value. A save indicator shows
  Saving… / saved / Not saved — Retry; review-screen `alert()` popups removed. Approve is optimistic.
- **Triage**: labeled queue pills with icons (not color-only), a one-line reason per student
  (`src/lib/grading/triage.ts`), needs-you-first ordering (switchable), all-approved banner linking to export.
- **Student detail**: plain-language summary on each failed test, highlighted code lines show their reason,
  score field layout fixed (conflicting widths), out-of-range scores flagged and can't be approved.
- **Phone layout**: header nav and queue counts wrap properly; narrow screens hide secondary table columns.
- **Onboarding/speed**: "Try the sample class" on the sample assignment; the Pyodide sandbox warms up during
  the grouping preview.
- **Dev preview mode** (`npm run dev:preview`, `NEXT_PUBLIC_DEV_PREVIEW=1`): proxies the browser's Supabase calls
  through the app at `/sb`, fixed auth cookie name, password sign-in for a local test account. Off by default.

## Review round 2 — suggested items applied

82 unit tests and all 4 Playwright tests pass on a production build.

- **Exact monthly cap**: migration `20261228000000_usage_reservation.sql` adds `reserve_usage_slot` /
  `release_usage_slot`. A submission's slot is reserved atomically (conditional row-locked UPDATE) *before* its
  AI call, idempotent per submission via `grades.counted_in_usage`; released if the call fails outright.
  Checked locally: 16 parallel reservations against a cap of 3 counted exactly 3.
  Behaviour note: a submission now counts once AI work starts and returns output (including one that later falls
  back to tests-only after invalid AI output); before, only a valid AI result counted.
- **Approved-grade warning**: changing a deduction on an approved grade so the suggested score moves shows
  "Already approved at X — suggested is now Y" with Approve Y / Unapprove / Keep X. "Apply to all similar"
  lists students who were already approved and kept their old score (`approvalDrift` in `gradeOps.ts`).
- **Shortcuts**: `?` opens a shortcut list, `r` retries the selected student's failed grading and unsaved edits,
  `Esc` closes the open student.
- **Row reason fix**: a failing test whose deduction the TA removed reads "1 test failed · no points taken off",
  not "All tests pass".

Not done: live API evaluation (`npm run eval:models`) needs your Anthropic key.

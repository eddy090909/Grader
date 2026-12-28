import "server-only";
// Grades one submission per request. Each request makes at most ONE AI call, so it fits
// in a short serverless time limit. Multi-step work (retry after invalid output, escalation)
// is driven by the client calling again while the response says `status: "continue"`.

import { capFor, recordUsage, releaseUsageSlot, reserveUsageSlot, usageThisMonth, type SessionUser } from "../auth";
import { createAdminClient } from "../supabase/server";
import { gradeSubmission, type AiCallResult } from "../ai";
import { lineCounts, scrubName } from "../ai/prompt";
import { config } from "../config";
import type { Assignment, CalibrationExample, Deduction, Flag, Grade, GradingMode, RunResult, SessionCalibration, Submission } from "../types";
import { numberLines } from "../ai/prompt";
import { queueColor } from "./queue";
import { computeItemScores, maxScore, totalScore } from "./scoring";
import { gradeFromTests, judgmentItems, planGrading, shouldEscalate } from "./tiers";
import { validateAiOutput } from "./validate";

export interface GradeStepResult {
  status: "done" | "continue" | "error";
  message?: string;
  retryable?: boolean;
  grade?: Partial<Grade>;
}

interface Loaded {
  submission: Submission;
  assignment: Assignment;
  results: RunResult[];
  grade: Grade | null;
  calibration: CalibrationExample[];
}

async function load(user: SessionUser, submissionId: string): Promise<Loaded | string> {
  const sb = user.supabase;
  const { data: submission } = await sb.from("submissions").select("*").eq("id", submissionId).maybeSingle<Submission>();
  if (!submission) return "Submission not found.";
  const { data: session } = await sb.from("grading_sessions").select("*").eq("id", submission.session_id).single();
  if (!session?.assignment_id) return "This session's assignment no longer exists.";
  const { data: assignment } = await sb.from("assignments").select("*").eq("id", session.assignment_id).maybeSingle<Assignment>();
  if (!assignment) return "This session's assignment no longer exists.";
  const { data: results } = await sb.from("run_results").select("*").eq("submission_id", submissionId);
  const { data: grade } = await sb.from("grades").select("*").eq("submission_id", submissionId).maybeSingle<Grade>();
  const calibration = await loadCalibration(user, session.calibration as SessionCalibration | null, assignment);
  return { submission, assignment, results: (results ?? []) as RunResult[], grade, calibration };
}

/** Few-shot examples from "Grade 2 yourself first": the TA's scores plus the (scrubbed) code they graded. */
async function loadCalibration(user: SessionUser, cal: SessionCalibration | null, assignment: Assignment): Promise<CalibrationExample[]> {
  const examples = cal?.examples ?? [];
  if (!examples.length) return [];
  const ids = examples.map((e) => e.submission_id);
  const { data: subs } = await user.supabase.from("submissions").select("id, student_name, files, run_results(test_id, passed)").in("id", ids);
  return examples.map((e) => {
    const sub = subs?.find((s) => s.id === e.submission_id);
    if (!sub) return e;
    const files = sub.files as Record<string, string>;
    const code = Object.keys(files)
      .sort()
      .map((f) => `### ${f}\n\`\`\`python\n${numberLines(scrubName(files[f], sub.student_name).slice(0, 6000))}\n\`\`\``)
      .join("\n");
    const results = ((sub.run_results ?? []) as { test_id: string; passed: boolean }[])
      .map((r) => `${assignment.tests.find((t) => t.id === r.test_id)?.name ?? r.test_id}: ${r.passed ? "passed" : "FAILED"}`)
      .join("; ");
    return { ...e, code, results };
  });
}

/** Flags derived from the run itself (independent of who grades it). */
function runFlags(sub: Submission, results: RunResult[]): Flag[] {
  const flags: Flag[] = [];
  const syntax = results.find((r) => r.exception && /SyntaxError|IndentationError|TabError/.test(r.exception.type));
  if (syntax) {
    flags.push({
      type: "syntax_error",
      message: `Syntax error${syntax.exception!.line ? ` on line ${syntax.exception!.line}` : ""}: the program can't run.`,
    });
  }
  if (Object.values(sub.files).every((c) => !c.trim())) flags.push({ type: "empty", message: "The submitted file is empty." });
  for (const p of sub.parse_flags ?? []) flags.push({ type: "parse", message: p });
  return flags;
}

function buildRecord(opts: {
  assignment: Assignment;
  results: RunResult[];
  deductions: Deduction[];
  unscored?: Set<string>;
  confidence: number | null;
  flags: Flag[];
  issueTags: string[];
  mode: GradingMode;
  model: string | null;
}): Partial<Grade> {
  const items = computeItemScores(opts.assignment.rubric_items, opts.deductions, opts.unscored);
  return {
    status: "done",
    error: null,
    items,
    deductions: opts.deductions,
    ai_score: totalScore(items),
    max_score: maxScore(opts.assignment.rubric_items),
    confidence: opts.confidence,
    flags: opts.flags,
    issue_tags: opts.issueTags,
    grading_mode: opts.mode,
    model_used: opts.model,
    queue_color: queueColor({ results: opts.results, deductions: opts.deductions, confidence: opts.confidence, flags: opts.flags }),
  };
}

// Grade writes use the service role: TAs may only edit review fields (see grants migration),
// so they can't tamper with usage accounting. Ownership was checked by load() under RLS.
async function save(_user: SessionUser, submissionId: string, patch: Partial<Grade> & Record<string, unknown>) {
  const { error } = await createAdminClient()
    .from("grades")
    .upsert({ submission_id: submissionId, ...patch, updated_at: new Date().toISOString() }, { onConflict: "submission_id" });
  if (error) throw new Error(`Couldn't save the grade: ${error.message}`);
}

function calibrationFinal(cal: CalibrationExample[], submissionId: string) {
  const ex = cal.find((c) => c.submission_id === submissionId);
  if (!ex) return { final_score: null };
  const total = Math.round(ex.items.reduce((s, i) => s + (Number(i.points_awarded) || 0), 0) * 100) / 100;
  return { final_score: total, ...(ex.comment ? { student_comment: ex.comment } : {}) };
}

export async function gradeStep(
  user: SessionUser,
  submissionId: string,
  opts: { forceEscalate?: boolean; reset?: boolean } = {},
): Promise<GradeStepResult> {
  const loaded = await load(user, submissionId);
  if (typeof loaded === "string") return { status: "error", message: loaded };
  const { submission, assignment, results } = loaded;
  let grade = loaded.grade;

  if (!assignment.tests.length) return { status: "error", message: "This assignment has no tests. Add at least one test before grading." };
  if (!results.length) return { status: "error", message: "Run the tests for this submission first." };
  if (grade?.approved && !opts.forceEscalate) return { status: "done", grade };
  if (opts.reset && grade) {
    await save(user, submissionId, { status: "pending", validation_failures: 0, pending_step: null, error: null });
    grade = { ...grade, status: "pending", validation_failures: 0 };
    grade.pending_step = null;
  }

  const pendingStep = opts.forceEscalate ? "escalate" : (grade?.pending_step ?? null);
  if (grade?.status === "done" && !pendingStep) return { status: "done", grade };

  const baseFlags = runFlags(submission, results);
  if (submission.entry_file === null && Object.keys(submission.files).length > 1) {
    baseFlags.push({ type: "entry_guessed", message: "Couldn't tell which file to run; ran the first file." });
  }

  // Availability: mock/real key, and the monthly cap (counted once per submission).
  const usage = await usageThisMonth(user.user.id);
  const cap = capFor(user.profile);
  const alreadyCounted = Boolean(grade?.counted_in_usage);
  let capReached = !alreadyCounted && usage.submissions_graded >= cap;
  const unavailableReason = !config.aiAvailable ? "no_key" : "cap";
  let plan = planGrading({ rubric: assignment.rubric_items, results, aiAvailable: config.aiAvailable && !capReached, unavailableReason });

  // The read above is only a fast path. Before an AI call, reserve the slot atomically so
  // parallel requests can't overshoot the cap (see the usage_reservation migration).
  let reserved = false;
  if (plan.mode !== "deterministic" && plan.mode !== "tests_only" && !alreadyCounted) {
    reserved = await reserveUsageSlot(user.user.id, submissionId, cap);
    if (!reserved) {
      capReached = true;
      plan = planGrading({ rubric: assignment.rubric_items, results, aiAvailable: false, unavailableReason: "cap" });
    }
  }

  // ---- No-AI paths -------------------------------------------------------------------------
  if (plan.mode === "deterministic" || plan.mode === "tests_only") {
    if (pendingStep === "escalate" && plan.mode === "tests_only" && grade?.status === "done") {
      return { status: "error", message: capReached ? "Monthly AI limit reached — can't re-grade with the stronger model." : "AI grading isn't available." };
    }
    const t = gradeFromTests(assignment.rubric_items, assignment.tests, results, plan.mode);
    const flags = [...baseFlags, ...t.flags];
    const record = buildRecord({
      assignment, results, deductions: t.deductions, unscored: t.unscored, confidence: t.confidence,
      flags, issueTags: t.issue_tags, mode: t.mode, model: null,
    });
    await save(user, submissionId, { ...record, pending_step: null, ...calibrationFinal(loaded.calibration, submissionId) });
    return { status: "done", grade: record, message: plan.mode === "tests_only" ? (plan.reason === "cap" ? "cap" : "no_key") : undefined };
  }

  // ---- AI paths ---------------------------------------------------------------------------
  const escalating = pendingStep === "escalate";
  const model = escalating ? config.modelEscalation : config.modelDefault;
  const scrubbed = Object.fromEntries(
    Object.entries(submission.files).map(([k, v]) => [k, scrubName(v, submission.student_name)]),
  );
  const styleItems = plan.mode === "style_only" ? judgmentItems(assignment.rubric_items) : undefined;

  const call: AiCallResult<unknown> = await gradeSubmission({
    model,
    assignment,
    calibration: loaded.calibration,
    anonLabel: submission.anon_label,
    files: scrubbed,
    entryFile: submission.entry_file,
    results,
    mode: plan.mode,
    styleItems,
    escalated: escalating,
  });

  // Token/cost accounting happens per call, whatever the outcome.
  // The submission was counted when its slot was reserved; give it back if the call failed outright.
  if (reserved && call.output === null) await releaseUsageSlot(user.user.id, submissionId);
  await recordUsage(user.user.id, {
    graded: 0,
    input: call.usage.input_tokens + (call.usage.cache_read_input_tokens ?? 0) + (call.usage.cache_creation_input_tokens ?? 0),
    output: call.usage.output_tokens,
    calls: 1,
    escalations: escalating ? 1 : 0,
    cost: call.costUsd,
  });
  const tokenPatch = {
    input_tokens: (grade?.input_tokens ?? 0) + call.usage.input_tokens + (call.usage.cache_read_input_tokens ?? 0) + (call.usage.cache_creation_input_tokens ?? 0),
    output_tokens: (grade?.output_tokens ?? 0) + call.usage.output_tokens,
    cost_usd: Number(grade?.cost_usd ?? 0) + call.costUsd,
  };

  if (call.output === null) {
    // API failure. If we were escalating and already have a default result, keep it.
    if (escalating && grade?.status === "done") {
      await save(user, submissionId, { ...tokenPatch, pending_step: null, flags: [...(grade.flags ?? []), { type: "grading_error", message: `Stronger model failed: ${call.error}` }] });
      return { status: "error", message: call.error, retryable: call.retryable };
    }
    await save(user, submissionId, { ...tokenPatch, status: "error", error: call.error ?? "AI error" });
    return { status: "error", message: call.error, retryable: call.retryable };
  }

  const validation = validateAiOutput(call.output, {
    rubric: assignment.rubric_items,
    tests: assignment.tests,
    results,
    lineCounts: lineCounts(submission.files),
    itemsInScope: plan.mode === "style_only" ? new Set(styleItems!.map((s) => s.id)) : undefined,
  });

  if (!validation.ok) {
    const failures = (grade?.validation_failures ?? 0) + 1;
    if (escalating) {
      // Stronger model also failed: keep any default result, else fall back to tests-only.
      if (grade?.status === "done") {
        await save(user, submissionId, { ...tokenPatch, pending_step: null });
        return { status: "done", grade };
      }
      const t = gradeFromTests(assignment.rubric_items, assignment.tests, results, "tests_only");
      const record = buildRecord({
        assignment, results, deductions: t.deductions, unscored: t.unscored, confidence: null,
        flags: [...baseFlags, ...t.flags, { type: "grading_error", message: "AI output was invalid; graded from tests only." }],
        issueTags: t.issue_tags, mode: "tests_only", model: null,
      });
      await save(user, submissionId, { ...record, ...tokenPatch, pending_step: null, validation_failures: failures });
      return { status: "done", grade: record };
    }
    await save(user, submissionId, {
      ...tokenPatch,
      status: "pending",
      validation_failures: failures,
      pending_step: failures >= 2 ? "escalate" : null,
      history: [...(grade?.history ?? []), { at: new Date().toISOString(), model, stage: "default", invalid: validation.error }],
    });
    return { status: "continue", message: `Output failed validation (${validation.error}).` };
  }

  const v = validation.value;
  const flags = [...baseFlags];
  const record = buildRecord({
    assignment, results, deductions: v.deductions, confidence: v.confidence, flags,
    issueTags: v.issue_tags, mode: escalating ? "escalated" : plan.mode === "style_only" ? "style_only" : "ai", model,
  });

  const historyEntry = { at: new Date().toISOString(), model, stage: escalating ? "escalation" : "default", result: { deductions: v.deductions, confidence: v.confidence, ai_score: record.ai_score, notes: v.notes } };
  const history = [...(grade?.history ?? []), historyEntry];

  const escalateReason = escalating
    ? null
    : opts.forceEscalate
      ? "TA asked for the stronger model."
      : shouldEscalate({ confidence: v.confidence, validationFailures: grade?.validation_failures ?? 0, results, rubric: assignment.rubric_items });

  await save(user, submissionId, {
    ...record,
    ...tokenPatch,
    history,
    pending_step: escalateReason ? "escalate" : null,
    // keep the review fresh after a re-grade; a hand-graded calibration example keeps the TA's score
    ...calibrationFinal(loaded.calibration, submissionId),
    approved: false,
    approved_at: null,
  });
  if (escalateReason) return { status: "continue", message: `Escalating: ${escalateReason}`, grade: record };
  return { status: "done", grade: record };
}

// Cost tiers: decide how much AI (if any) a submission needs.

import type { Deduction, Flag, GradingMode, RubricItem, RunResult, TestCase } from "../types";
import { round2 } from "./scoring";
import { normalizeTag, testFailureDeduction } from "./validate";

/** Items that need judgment: not checked by any test, or marked minor (style). */
export function judgmentItems(rubric: RubricItem[]): RubricItem[] {
  return rubric.filter((r) => r.severity === "minor" || r.linked_test_ids.length === 0);
}

export type GradingPlan =
  | { mode: "deterministic" }
  | { mode: "tests_only"; reason: "cap" | "no_key" }
  | { mode: "style_only"; itemsInScope: Set<string> }
  | { mode: "ai" };

export function planGrading(opts: {
  rubric: RubricItem[];
  results: RunResult[];
  aiAvailable: boolean;
  unavailableReason?: "cap" | "no_key";
}): GradingPlan {
  const allPass = opts.results.length > 0 && opts.results.every((r) => r.passed);
  const judgment = judgmentItems(opts.rubric);
  if (allPass && judgment.length === 0) return { mode: "deterministic" };
  if (!opts.aiAvailable) return { mode: "tests_only", reason: opts.unavailableReason ?? "no_key" };
  if (allPass) return { mode: "style_only", itemsInScope: new Set(judgment.map((j) => j.id)) };
  return { mode: "ai" };
}

export function shouldEscalate(opts: {
  confidence: number | null;
  validationFailures: number;
  results: RunResult[];
  rubric: RubricItem[];
}): string | null {
  if (opts.validationFailures >= 2) return "The default model's output failed validation twice.";
  if (opts.confidence !== null && opts.confidence < 0.6) return `Low confidence (${opts.confidence.toFixed(2)}).`;
  const crashed = opts.results.some((r) => r.exception || r.timed_out);
  const partial = opts.rubric.some((r) => r.partial_credit_allowed);
  if (crashed && partial) return "The program crashed or timed out and some rubric items allow partial credit.";
  return null;
}

export interface TestOnlyGrade {
  deductions: Deduction[];
  unscored: Set<string>;
  flags: Flag[];
  confidence: number | null;
  issue_tags: string[];
  mode: GradingMode;
}

/**
 * Grade from test results alone. Test-linked items are scored from pass/fail (each failing linked test
 * costs an equal share of the item). Non-test items are left for the TA, unless `fullMarksForJudgment`
 * (deterministic all-pass case, where there are none anyway).
 */
export function gradeFromTests(
  rubric: RubricItem[],
  tests: TestCase[],
  results: RunResult[],
  mode: "deterministic" | "tests_only",
): TestOnlyGrade {
  const deductions: Deduction[] = [];
  const unscored = new Set<string>();
  for (const item of rubric) {
    if (item.linked_test_ids.length === 0) {
      if (mode === "tests_only") unscored.add(item.id);
      continue;
    }
    const linked = item.linked_test_ids
      .map((id) => ({ test: tests.find((t) => t.id === id), result: results.find((r) => r.test_id === id) }))
      .filter((x) => x.test && x.result) as { test: TestCase; result: RunResult }[];
    if (!linked.length) continue;
    const share = item.points / linked.length;
    for (const { test, result } of linked) {
      if (!result.passed) deductions.push(testFailureDeduction(item, test, result, round2(share)));
    }
  }
  const flags: Flag[] = [];
  if (unscored.size) {
    const names = rubric.filter((r) => unscored.has(r.id)).map((r) => r.description);
    flags.push({ type: "needs_ta_score", message: `Score these yourself: ${names.join("; ")}.` });
  }
  const tags = [...new Set(deductions.map((d) => d.issue_tag!).filter(Boolean))].map(normalizeTag);
  return {
    deductions,
    unscored,
    flags,
    confidence: mode === "deterministic" ? 1 : null,
    issue_tags: tags,
    mode,
  };
}

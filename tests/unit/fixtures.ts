import type { RubricItem, RunResult, TestCase } from "@/lib/types";

export const tests: TestCase[] = [
  { id: "t_pos", name: "positive numbers", stdin_inputs: ["5"], expected: "positive", match: "contains", case_insensitive: true },
  { id: "t_zero", name: "zero input", stdin_inputs: ["0"], expected: "zero", match: "contains", case_insensitive: true },
  { id: "t_bad", name: "non-numeric input", stdin_inputs: ["abc", "1"], expected: "invalid", match: "contains", case_insensitive: true },
];

export const rubric: RubricItem[] = [
  { id: "r_pos", description: "Positive", points: 2, severity: "implementation", linked_test_ids: ["t_pos"], partial_credit_allowed: false },
  { id: "r_zero", description: "Zero", points: 2, severity: "implementation", linked_test_ids: ["t_zero"], partial_credit_allowed: false },
  { id: "r_bad", description: "Non-numeric", points: 2, severity: "implementation", linked_test_ids: ["t_bad"], partial_credit_allowed: true },
  { id: "r_style", description: "Style", points: 1, severity: "minor", linked_test_ids: [], partial_credit_allowed: true },
];

export function result(test_id: string, passed: boolean, extra: Partial<RunResult> = {}): RunResult {
  return { test_id, stdout: passed ? "ok" : "", stderr: "", exception: null, timed_out: false, passed, duration_ms: 10, ...extra };
}

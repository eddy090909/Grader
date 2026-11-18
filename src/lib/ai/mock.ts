// Canned AI responses for MOCK_AI=1. Deterministic heuristics over the real inputs,
// so the whole app (and the Playwright path) runs without API spend.

import { estimateCostUsd } from "@/config/pricing";
import type { MistakeGroup, RubricItem, TestCase } from "../types";
import type { AiCallResult, GradeRequest } from "./index";
import { buildAssignmentContext, buildSubmissionMessage, SYSTEM_PROMPT } from "./prompt";
import { normalizeTag } from "../grading/validate";

const fakeTokens = (s: string) => Math.ceil(s.length / 4);

function result<T>(model: string, output: T, inputText: string): AiCallResult<T> {
  const usage = {
    input_tokens: fakeTokens(inputText),
    output_tokens: fakeTokens(JSON.stringify(output)),
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
  };
  return { output, model, usage, costUsd: estimateCostUsd(model, usage) };
}

function tagForTest(test: TestCase, crashed: boolean, timedOut: boolean): string {
  const n = `${test.name} ${test.id}`.toLowerCase();
  if (timedOut) return "infinite loop";
  if (/zero/.test(n)) return "missing zero case";
  if (/non.?numeric|invalid|letters|text/.test(n)) return crashed ? "crash on non-numeric input" : "no input validation";
  if (/loop|ten|10|repeat|times/.test(n)) return "loop runs wrong number of times";
  if (/negative/.test(n)) return "wrong negative handling";
  if (/positive/.test(n)) return "wrong positive handling";
  return normalizeTag(`fails ${test.name}`);
}

function findStyleIssue(files: Record<string, string>): { file: string; line: number } | null {
  for (const [file, src] of Object.entries(files)) {
    const lines = src.split("\n");
    for (let i = 0; i < lines.length; i++) {
      // single-letter variable assignments other than loop counters, or no spaces around "="
      if (/^\s*(?![ijkn_]\b)[a-z]\d?\s*=(?!=)/.test(lines[i]) || /^\s*\w+=[^=]/.test(lines[i])) {
        return { file, line: i + 1 };
      }
    }
  }
  return null;
}

export async function gradeSubmission(req: GradeRequest): Promise<AiCallResult<unknown>> {
  const input = SYSTEM_PROMPT + buildAssignmentContext(req.assignment, req.calibration) + buildSubmissionMessage({ ...req, tests: req.assignment.tests });
  const rubric = req.assignment.rubric_items;
  const tests = req.assignment.tests;
  const deductions: unknown[] = [];
  const tags = new Set<string>();
  const inScope = (r: RubricItem) =>
    req.mode === "style_only" ? !!req.styleItems?.some((s) => s.id === r.id) : true;

  let anyCrash = false;
  if (req.mode === "ai") {
    for (const res of req.results.filter((r) => !r.passed)) {
      const test = tests.find((t) => t.id === res.test_id);
      if (!test) continue;
      const crashed = !!res.exception && !res.timed_out;
      anyCrash ||= crashed || res.timed_out;
      const tag = tagForTest(test, crashed, res.timed_out);
      tags.add(tag);
      for (const item of rubric.filter((r) => r.linked_test_ids.includes(test.id))) {
        const pts = item.partial_credit_allowed && crashed ? item.points / 2 : item.points;
        deductions.push({
          rubric_item_id: item.id,
          points: pts,
          severity: item.severity,
          evidence: crashed
            ? { type: "error", ref: `${res.exception!.type} in test ${test.name}` }
            : { type: "test", ref: test.name },
          reason_ta:
            tag === "missing zero case"
              ? "Missed the zero case: 0 isn't reported as zero."
              : tag === "infinite loop"
                ? "Program never finishes; a loop doesn't stop."
                : tag === "crash on non-numeric input"
                  ? `Crashes with ${res.exception?.type} when input isn't a number.`
                  : tag === "loop runs wrong number of times"
                    ? "Loop doesn't run exactly the required number of times."
                    : `Fails test '${test.name}'.`,
          hint_student:
            tag === "missing zero case"
              ? "What does your program print when the number is exactly 0? Check each of your conditions for that value."
              : tag === "infinite loop"
                ? "One of your loops never stops. What changes each time through it?"
                : tag === "crash on non-numeric input"
                  ? "Try typing a word instead of a number. How could your program notice that and ask again?"
                  : tag === "loop runs wrong number of times"
                    ? "Count how many times your loop runs. Does it match the instructions?"
                    : `Try your program with the inputs from '${test.name}' and compare the output with the instructions.`,
          issue_tag: tag,
        });
      }
    }
  }

  const style = rubric.filter((r) => (r.severity === "minor" || r.linked_test_ids.length === 0) && inScope(r));
  const issue = findStyleIssue(req.files);
  if (style.length && issue) {
    tags.add("unclear variable names");
    deductions.push({
      rubric_item_id: style[0].id,
      points: Math.min(1, style[0].points),
      severity: "minor",
      evidence: { type: "line", ref: `${issue.file}:${issue.line}` },
      reason_ta: "Single-letter names and cramped spacing make the code hard to read.",
      hint_student: "Give your variables names that say what they hold, and add spaces around = so the code is easier to read.",
      issue_tag: "unclear variable names",
    });
  }

  // Honor assignment rules like the real prompt asks the model to.
  const rules = req.assignment.rules ?? [];
  const ruleFor = (tag: string) =>
    rules.find((r) => {
      const m = normalizeTag(r.match);
      return m && (m.includes(tag) || tag.includes(m) || LABELS[tag]?.toLowerCase() === r.match.toLowerCase());
    });
  for (let i = deductions.length - 1; i >= 0; i--) {
    const d = deductions[i] as { issue_tag: string; points: number };
    const rule = ruleFor(d.issue_tag);
    if (rule?.action === "never deduct") deductions.splice(i, 1);
    else if (rule?.points !== undefined) d.points = rule.points;
  }

  const allPass = req.results.every((r) => r.passed);
  const confidence = req.escalated ? 0.82 : anyCrash ? 0.55 : allPass ? 0.92 : 0.78;
  const items = rubric.filter(inScope).map((r) => ({
    rubric_item_id: r.id,
    points_awarded: Math.max(
      0,
      r.points -
        (deductions as { rubric_item_id: string; points: number; severity: string }[])
          .filter((d) => d.rubric_item_id === r.id && d.severity === "implementation")
          .reduce((s, d) => s + d.points, 0),
    ),
  }));
  return result(req.model, { items, deductions, issue_tags: [...tags], confidence }, input);
}

export async function convertRubric(text: string, tests: TestCase[]): Promise<AiCallResult<{ rubric_items: Omit<RubricItem, "id">[] }>> {
  const rows = text
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter(Boolean)
    .map((line) => {
      const m = line.match(/\(?\s*(\d+(?:\.\d+)?)\s*(?:pts?|points?)\s*\)?/i);
      const points = m ? Number(m[1]) : 1;
      const description = line.replace(m?.[0] ?? "", "").replace(/[:\-–]\s*$/, "").trim() || line;
      const lower = description.toLowerCase();
      const minor = /style|comment|naming|name|readab|format/.test(lower);
      const linked = tests
        .filter((t) => lower.split(/\W+/).some((w) => w.length > 3 && t.name.toLowerCase().includes(w)))
        .map((t) => t.id);
      return {
        description,
        points,
        severity: (minor ? "minor" : "implementation") as RubricItem["severity"],
        linked_test_ids: minor ? [] : linked,
        partial_credit_allowed: !/all.or.nothing/i.test(line),
      };
    });
  return result("mock-default", { rubric_items: rows }, text);
}

export async function draftTests(title: string, instructions: string): Promise<AiCallResult<{ tests: Omit<TestCase, "id">[] }>> {
  const text = `${title}\n${instructions}`.toLowerCase();
  let tests: Omit<TestCase, "id">[];
  if (/positive/.test(text) && /negative/.test(text)) {
    tests = [
      { name: "positive numbers", stdin_inputs: ["5", "12", "3", "7", "1", "99", "8", "4", "6", "2"], expected: "positive", match: "contains", case_insensitive: true },
      { name: "negative numbers", stdin_inputs: ["-5", "-12", "-3", "-7", "-1", "-99", "-8", "-4", "-6", "-2"], expected: "negative", match: "contains", case_insensitive: true },
      { name: "zero input", stdin_inputs: ["0", "0", "0", "0", "0", "0", "0", "0", "0", "0"], expected: "zero", match: "contains", case_insensitive: true },
      { name: "non-numeric input", stdin_inputs: ["abc", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"], expected: "invalid", match: "contains", case_insensitive: true },
    ];
  } else {
    tests = [
      { name: "normal input", stdin_inputs: ["5"], expected: "5", match: "contains", case_insensitive: true },
      { name: "zero input", stdin_inputs: ["0"], expected: "0", match: "contains", case_insensitive: true },
      { name: "negative input", stdin_inputs: ["-3"], expected: "-3", match: "contains", case_insensitive: true },
    ];
  }
  return result("mock-default", { tests }, instructions);
}

const LABELS: Record<string, string> = {
  "missing zero case": "Missed the zero case",
  "crash on non-numeric input": "Crashes on non-numeric input",
  "no input validation": "Doesn't check for non-numeric input",
  "loop runs wrong number of times": "Loop runs the wrong number of times",
  "infinite loop": "Program never finishes (infinite loop)",
  "unclear variable names": "Unclear variable names / spacing",
};

export async function mergeIssueGroups(tags: { tag: string; count: number }[]): Promise<AiCallResult<{ groups: Omit<MistakeGroup, "id">[] }>> {
  const buckets = new Map<string, string[]>();
  for (const { tag } of tags) {
    const t = normalizeTag(tag);
    const key =
      /zero/.test(t) ? "missing zero case"
      : /infinite|never (finishes|stops)|timed? ?out/.test(t) ? "infinite loop"
      : /crash.*(numeric|input)|valueerror/.test(t) ? "crash on non-numeric input"
      : /(9|nine|wrong number|off by one|loop runs)/.test(t) ? "loop runs wrong number of times"
      : /name|spacing|style|readab/.test(t) ? "unclear variable names"
      : t;
    buckets.set(key, [...(buckets.get(key) ?? []), tag]);
  }
  const groups = [...buckets.entries()].map(([key, ts]) => ({
    label: LABELS[key] ?? key.charAt(0).toUpperCase() + key.slice(1),
    tags: ts,
  }));
  return result("mock-default", { groups }, tags.map((t) => t.tag).join("\n"));
}

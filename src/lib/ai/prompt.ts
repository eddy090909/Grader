// Prompt construction. Student names never reach the model: only anon_label, and code is scrubbed.

import type { Assignment, CalibrationExample, RubricItem, RunResult, TestCase } from "../types";

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Replace the student's known name (and each part of it, 3+ letters) with [student],
 * case-insensitively, on word boundaries.
 */
export function scrubName(code: string, studentName: string): string {
  const name = studentName.trim();
  if (!name) return code;
  const variants = new Set<string>([name]);
  for (const part of name.split(/[\s,._-]+/)) if (part.length >= 3) variants.add(part);
  // Canvas gives "lastnamefirstname" with no separator: also catch words that are its prefix
  // (last name) or suffix (first name), e.g. "John Smith" for "smithjohn".
  if (!/[\s,._-]/.test(name) && name.length >= 6) {
    const key = name.toLowerCase();
    for (const w of code.match(/[A-Za-z]{3,}/g) ?? []) {
      const lw = w.toLowerCase();
      if (lw !== key && lw.length < key.length && (key.startsWith(lw) || key.endsWith(lw))) variants.add(w);
    }
  }
  let out = code;
  // longest first so "Jane Doe" is replaced before "Jane"
  for (const v of [...variants].sort((a, b) => b.length - a.length)) {
    out = out.replace(new RegExp(`(?<![A-Za-z0-9])${escapeRegex(v)}(?![A-Za-z0-9])`, "gi"), "[student]");
  }
  return out;
}

export function numberLines(code: string): string {
  const lines = code.split("\n");
  const w = String(lines.length).length;
  return lines.map((l, i) => `${String(i + 1).padStart(w, " ")} | ${l}`).join("\n");
}

export const SYSTEM_PROMPT = `You are a careful, kind teaching assistant grading an intro Python assignment.

How grading works here:
- Automated tests already ran the student's program. Tests decide correctness. You explain results and make judgment calls (style, partial credit, things tests can't see).
- Grade only against the rubric items given. Each deduction must cite evidence: a line number in the student's code ("main.py:12"), a test (its name), or an error (the exception and test name). Deductions without evidence are discarded.
- If every test linked to a rubric item passed, do not deduct on that item unless a specific line shows the result is fake (for example, hard-coded expected output). Cite that line.
- If a linked test failed, the item cannot get full credit. Give partial credit only when the item allows it and the code shows real progress.
- Severity: "implementation" for wrong behavior; "minor" for style/readability nits. Minor deductions are shown to the TA but not subtracted unless the TA chooses to.
- reason_ta: at most 20 words, plain language, for the TA ("Missed the zero case: 0 prints 'negative'").
- hint_student: friendly and specific nudge that helps the student find the issue themselves. Never give the fixed code or the answer.
- issue_tag on each deduction and issue_tags overall: short normalized lowercase phrases naming the mistake, reusable across students (e.g. "missing zero case", "loop runs 9 times", "crash on non-numeric input", "unclear variable names").
- items: one entry per rubric item you were asked to grade, with points_awarded consistent with your deductions.
- confidence: 0 to 1, how sure you are this grade is right. Use below 0.6 when the code is hard to follow, results are ambiguous, or partial credit is a close call.
- Apply the assignment rules exactly when they match.
- Respond only by calling the submit_grade tool once.`;

export const STYLE_ONLY_NOTE = `Every automated test passed for this submission. Grade ONLY the style/judgment rubric items listed below; test-linked items already have full marks and must not be mentioned.`;

function rubricBlock(items: RubricItem[], tests: TestCase[]): string {
  return items
    .map((r) => {
      const linked = r.linked_test_ids
        .map((id) => tests.find((t) => t.id === id))
        .filter(Boolean)
        .map((t) => `"${t!.name}" (${t!.id})`);
      return `- id: ${r.id} | ${r.points} pts | ${r.severity} | partial credit ${r.partial_credit_allowed ? "allowed" : "not allowed"}${linked.length ? ` | linked tests: ${linked.join(", ")}` : " | no linked tests (judgment)"}\n  ${r.description}`;
    })
    .join("\n");
}

function testsBlock(tests: TestCase[]): string {
  return tests
    .map(
      (t) =>
        `- ${t.id} "${t.name}": inputs ${JSON.stringify(t.stdin_inputs)}; expects output that ${t.match === "contains" ? "contains" : t.match === "regex" ? "matches the regex" : "equals (whitespace-normalized)"} ${JSON.stringify(t.expected)}${t.case_insensitive ? " (case-insensitive)" : ""}`,
    )
    .join("\n");
}

/** The shared, cacheable part: identical for every submission in an assignment. */
export function buildAssignmentContext(
  a: Pick<Assignment, "title" | "instructions" | "rubric_items" | "tests" | "rules">,
  calibration?: CalibrationExample[] | null,
): string {
  const rules = a.rules?.length
    ? a.rules
        .map((r) => `- When the mistake is "${r.match}": ${r.action === "never deduct" ? "never deduct" : r.points !== undefined ? `deduct exactly ${r.points} point(s)` : "follow the note"}${r.rubric_item_id ? ` (rubric item ${r.rubric_item_id})` : ""}${r.note ? ` — ${r.note}` : ""}`)
        .join("\n")
    : "(none)";
  const calib = calibration?.length
    ? `\n\n# Calibration: submissions this TA graded by hand
Match this TA's strictness and partial-credit judgment when grading other submissions.
${calibration
        .map(
          (c) =>
            `\n## ${c.anon_label} (graded by the TA)${c.code ? `\n${c.code}` : ""}${c.results ? `\nTest results: ${c.results}` : ""}
TA's points: ${c.items.map((i) => `${i.rubric_item_id}=${i.points_awarded}${i.note ? ` ("${i.note}")` : ""}`).join(", ")}${c.comment ? `\nTA's comment: ${c.comment}` : ""}`,
        )
        .join("\n")}`
    : "";
  return `# Assignment: ${a.title}

## Instructions given to students
${a.instructions.trim() || "(none)"}

## Rubric
${rubricBlock(a.rubric_items, a.tests)}

## Tests
${testsBlock(a.tests)}

## Assignment rules (learned from TA decisions)
${rules}${calib}`;
}

function clip(s: string, n: number): string {
  return s.length > n ? s.slice(0, n) + `\n…[${s.length - n} more characters]` : s;
}

export function buildSubmissionMessage(opts: {
  anonLabel: string;
  files: Record<string, string>; // already scrubbed
  entryFile: string | null;
  tests: TestCase[];
  results: RunResult[];
  mode: "ai" | "style_only";
  styleItems?: RubricItem[];
}): string {
  const code = Object.entries(opts.files)
    .sort(([a], [b]) => (a === opts.entryFile ? -1 : b === opts.entryFile ? 1 : a.localeCompare(b)))
    .map(([name, src]) => `### ${name}${name === opts.entryFile ? " (entry file)" : ""}\n\`\`\`python\n${numberLines(clip(src, 12000))}\n\`\`\``)
    .join("\n\n");

  if (opts.mode === "style_only") {
    return `${STYLE_ONLY_NOTE}

Style items to grade:
${(opts.styleItems ?? []).map((r) => `- ${r.id} (${r.points} pts, ${r.severity}): ${r.description}`).join("\n")}

# Submission: ${opts.anonLabel}
${code}`;
  }

  const results = opts.results
    .map((r) => {
      const t = opts.tests.find((x) => x.id === r.test_id);
      const parts = [`- ${t?.name ?? r.test_id} (${r.test_id}): ${r.passed ? "PASSED" : "FAILED"}${r.timed_out ? " (timed out after 5s)" : ""}`];
      if (!r.passed) {
        parts.push(`  stdout:\n${clip(r.stdout, 1500).split("\n").map((l) => "    " + l).join("\n")}`);
        if (r.exception) parts.push(`  exception: ${r.exception.type}: ${r.exception.message}${r.exception.line ? ` (line ${r.exception.line}${r.exception.file ? ` in ${r.exception.file}` : ""})` : ""}`);
        if (r.note) parts.push(`  note: ${r.note}`);
        if (r.stderr && !r.exception) parts.push(`  stderr: ${clip(r.stderr, 500)}`);
      }
      return parts.join("\n");
    })
    .join("\n");

  return `# Submission: ${opts.anonLabel}
${code}

# Test results
${results || "(no results)"}`;
}

export function lineCounts(files: Record<string, string>): Record<string, number> {
  return Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.split("\n").length]));
}

// Review triage: a one-line "why" for each student and a needs-you-first order.
import type { Grade, MistakeGroup, QueueColor, RunResult } from "../types";
import { effectivePoints } from "./scoring";

/** Short plain-language reason a submission landed in its queue, for the student list. */
export function rowReason(
  results: RunResult[],
  grade: Pick<Grade, "status" | "deductions" | "flags" | "confidence" | "error"> | null,
  groups: MistakeGroup[] = [],
): string {
  if (!grade) return results.length ? "Waiting to be graded" : "Waiting to run";
  if (grade.status === "error") return grade.error ? `Grading failed: ${grade.error}` : "Grading failed";
  if (grade.status !== "done") return "Grading…";
  const timedOut = results.filter((r) => r.timed_out).length;
  const crash = results.find((r) => r.exception && !r.timed_out)?.exception;
  const applied = grade.deductions.filter((d) => effectivePoints(d) > 0 && d.severity === "implementation");
  const parts = [
    ...new Set(
      applied.map((d) => groups.find((g) => d.issue_tag && g.tags.includes(d.issue_tag))?.label ?? d.override_reason ?? d.reason_ta),
    ),
  ];

  // Fold run problems into the mistake labels instead of repeating them.
  const syntax = grade.flags?.find((f) => f.type === "syntax_error");
  if (syntax) parts.unshift(syntax.message.replace(/: the program can't run\.?$/, ""));
  else if (crash) {
    const detail = `${crash.type}${crash.line ? `, line ${crash.line}` : ""}`;
    const i = parts.findIndex((p) => /crash|error|exception/i.test(p));
    if (i >= 0) parts[i] = `${parts[i]} (${detail})`;
    else parts.unshift(`Crashes (${detail})`);
  }
  if (timedOut && !parts.some((p) => /loop|finish|time|hang|stop/i.test(p))) {
    parts.unshift(`Timed out on ${timedOut} test${timedOut > 1 ? "s" : ""}`);
  }

  if (!parts.length) {
    const minor = grade.deductions.filter((d) => d.severity === "minor" && !d.removed).length;
    const failed = results.filter((r) => !r.passed).length;
    if (grade.confidence !== null && grade.confidence < 0.6) parts.push("AI wasn't sure — check it");
    // e.g. the TA removed the deduction for a failing test: don't claim everything passes
    else if (failed) parts.push(`${failed} test${failed > 1 ? "s" : ""} failed · no points taken off`);
    else parts.push(minor ? `All tests pass · ${minor} style note${minor > 1 ? "s" : ""}` : "All tests pass");
  }
  const extra = parts.length > 2 ? ` +${parts.length - 2} more` : "";
  return parts.slice(0, 2).join(" · ") + extra;
}

const URGENCY: Record<QueueColor, number> = { red: 0, yellow: 1, green: 2 };

/**
 * Needs-you-first order: unapproved before approved, then red, yellow, green, then grading errors
 * and ungraded, keeping the original order within each bucket.
 */
export function urgencyRank(grade: Pick<Grade, "approved" | "status" | "queue_color"> | null): number {
  if (!grade || grade.status !== "done") return grade?.status === "error" ? -1 : 3;
  return (grade.approved ? 10 : 0) + (grade.queue_color ? URGENCY[grade.queue_color] : 1);
}

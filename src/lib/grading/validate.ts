// Server-side validation of the model's structured output.
// Tests decide correctness; the AI explains. This module enforces that contract.

import type {
  AiGradeOutput,
  Deduction,
  EvidenceType,
  RubricItem,
  RunResult,
  Severity,
  TestCase,
} from "../types";
import { round2 } from "./scoring";
import { describeFailure, hintForFailure } from "./testReasons";

export interface ValidationContext {
  rubric: RubricItem[];
  tests: TestCase[];
  results: RunResult[];
  /** filename -> number of lines, used to check line evidence */
  lineCounts: Record<string, number>;
  /** only these rubric items are graded by the AI (style-only mode); others are ignored */
  itemsInScope?: Set<string>;
}

export interface ValidatedGrade {
  deductions: Deduction[];
  issue_tags: string[];
  confidence: number;
  notes: string[]; // what the validator changed, for the TA/debugging
}

export type ValidationResult = { ok: true; value: ValidatedGrade } | { ok: false; error: string };

const EVIDENCE_TYPES: EvidenceType[] = ["line", "test", "error"];

export function truncateWords(s: string, max: number): string {
  const words = s.trim().split(/\s+/).filter(Boolean);
  return words.length <= max ? words.join(" ") : words.slice(0, max).join(" ") + "…";
}

export function normalizeTag(tag: string): string {
  return tag
    .toLowerCase()
    .replace(/[^a-z0-9=<>!+\-*/%' ]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[!'\-*/%+]+$/, "")
    .trim()
    .slice(0, 60);
}

let idCounter = 0;
export function newId(prefix = "d"): string {
  idCounter = (idCounter + 1) % 1e6;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/** Structural check: is this even the shape we asked for? Failures count toward escalation. */
export function checkShape(raw: unknown): { ok: true; value: AiGradeOutput } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Output is not an object" };
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.items)) return { ok: false, error: "Missing items array" };
  if (!Array.isArray(o.deductions)) return { ok: false, error: "Missing deductions array" };
  if (typeof o.confidence !== "number" || Number.isNaN(o.confidence)) {
    return { ok: false, error: "Missing numeric confidence" };
  }
  for (const d of o.deductions as unknown[]) {
    if (!d || typeof d !== "object") return { ok: false, error: "Deduction is not an object" };
    const dd = d as Record<string, unknown>;
    if (typeof dd.rubric_item_id !== "string") return { ok: false, error: "Deduction missing rubric_item_id" };
    if (typeof dd.points !== "number") return { ok: false, error: "Deduction missing points" };
  }
  return {
    ok: true,
    value: {
      items: o.items as AiGradeOutput["items"],
      deductions: o.deductions as AiGradeOutput["deductions"],
      issue_tags: Array.isArray(o.issue_tags) ? (o.issue_tags as unknown[]).filter((t): t is string => typeof t === "string") : [],
      confidence: o.confidence as number,
    },
  };
}

function hasValidEvidence(
  ev: unknown,
  ctx: ValidationContext,
): ev is { type: EvidenceType; ref: string } {
  if (!ev || typeof ev !== "object") return false;
  const e = ev as Record<string, unknown>;
  if (!EVIDENCE_TYPES.includes(e.type as EvidenceType)) return false;
  if (typeof e.ref !== "string" || e.ref.trim() === "") return false;
  if (e.type === "line") {
    // ref like "12", "L12", "main.py:12", "12-14"
    const m = e.ref.match(/(?:([\w.\-/]+\.py)\s*[:#]\s*)?L?(\d+)/i);
    if (!m) return false;
    const line = Number(m[2]);
    if (line < 1) return false;
    const counts = m[1] && ctx.lineCounts[m[1]] !== undefined ? [ctx.lineCounts[m[1]]] : Object.values(ctx.lineCounts);
    if (counts.length && !counts.some((c) => line <= c)) return false;
  }
  if (e.type === "test") {
    const ref = e.ref.toLowerCase();
    const known = ctx.tests.some((t) => ref.includes(t.id.toLowerCase()) || ref.includes(t.name.toLowerCase()));
    if (!known) return false;
  }
  return true;
}

function linkedStatus(item: RubricItem, ctx: ValidationContext) {
  const linked = item.linked_test_ids
    .map((id) => ({ test: ctx.tests.find((t) => t.id === id), result: ctx.results.find((r) => r.test_id === id) }))
    .filter((x): x is { test: TestCase; result: RunResult | undefined } => Boolean(x.test));
  const ran = linked.filter((x) => x.result);
  const failed = ran.filter((x) => !x.result!.passed) as { test: TestCase; result: RunResult }[];
  return { linked, ran, failed, allPassed: ran.length > 0 && failed.length === 0 };
}

/** Maximum points a test-linked item may keep when some linked tests failed. */
export function partialCreditCap(item: RubricItem, passed: number, total: number): number {
  if (!item.partial_credit_allowed || total === 0) return 0;
  const frac = Math.max(passed / total, 0.5);
  // strictly less than full marks: a failing test always costs something
  return round2(Math.min(item.points * frac, item.points - Math.min(0.5, item.points)));
}

/** Deduction synthesised from a failed test (used by tests-only mode and to enforce caps). */
export function testFailureDeduction(item: RubricItem, test: TestCase, result: RunResult, points: number): Deduction {
  return {
    id: newId(),
    rubric_item_id: item.id,
    points: round2(points),
    severity: item.severity,
    evidence: { type: result.exception && !result.timed_out ? "error" : "test", ref: result.exception && !result.timed_out ? `${test.name}: ${result.exception.type}${result.exception.line ? ` line ${result.exception.line}` : ""}` : test.name },
    reason_ta: truncateWords(describeFailure(test, result), 20),
    hint_student: hintForFailure(test, result),
    issue_tag: normalizeTag(`failed ${test.name}`),
    source: "tests",
  };
}

export function validateAiOutput(raw: unknown, ctx: ValidationContext): ValidationResult {
  const shape = checkShape(raw);
  if (!shape.ok) return shape;
  const out = shape.value;
  const notes: string[] = [];
  const byId = new Map(ctx.rubric.map((r) => [r.id, r]));
  const inScope = (id: string) => !ctx.itemsInScope || ctx.itemsInScope.has(id);

  // 1. Basic per-deduction checks.
  let deductions: Deduction[] = [];
  for (const d of out.deductions) {
    const item = byId.get(d.rubric_item_id);
    if (!item) {
      notes.push(`Dropped a deduction for unknown rubric item "${d.rubric_item_id}".`);
      continue;
    }
    if (!inScope(item.id)) {
      notes.push(`Dropped a deduction on "${item.description}" (not graded by AI in this mode).`);
      continue;
    }
    if (!hasValidEvidence(d.evidence, ctx)) {
      notes.push(`Dropped a deduction on "${item.description}" with no valid evidence.`);
      continue;
    }
    const pts = round2(Math.min(Math.abs(Number(d.points) || 0), item.points));
    if (pts <= 0) continue;
    const severity: Severity = item.severity === "minor" ? "minor" : d.severity === "minor" ? "minor" : "implementation";
    deductions.push({
      id: newId(),
      rubric_item_id: item.id,
      points: pts,
      severity,
      evidence: { type: d.evidence.type, ref: d.evidence.ref.trim().slice(0, 120) },
      reason_ta: truncateWords(String(d.reason_ta ?? "").trim() || "See evidence.", 20),
      hint_student: String(d.hint_student ?? "").trim().slice(0, 400) || "Take another look at this part of the instructions.",
      issue_tag: d.issue_tag ? normalizeTag(d.issue_tag) : undefined,
      source: "ai",
    });
  }

  // 2. Test-linked rules.
  for (const item of ctx.rubric) {
    if (!item.linked_test_ids.length || !inScope(item.id)) continue;
    const st = linkedStatus(item, ctx);
    if (!st.ran.length) continue;
    const mine = deductions.filter((d) => d.rubric_item_id === item.id);
    if (st.allPassed) {
      // Tests passed: only a cited line (e.g. hard-coded output) can justify a deduction.
      const bad = mine.filter((d) => d.evidence.type !== "line");
      if (bad.length) {
        notes.push(`Removed ${bad.length} deduction(s) on "${item.description}": its tests passed and no line was cited.`);
        deductions = deductions.filter((d) => !bad.includes(d));
      }
      continue;
    }
    // Some linked test failed: at most partial credit, and only if allowed.
    const passed = st.ran.length - st.failed.length;
    const cap = partialCreditCap(item, passed, st.ran.length);
    const implOff = mine.filter((d) => d.severity === "implementation").reduce((s, d) => s + d.points, 0);
    const awarded = item.points - implOff;
    if (awarded > cap + 1e-9) {
      const missing = round2(awarded - cap);
      const f = st.failed[0];
      deductions.push({ ...testFailureDeduction(item, f.test, f.result, missing), severity: "implementation" });
      notes.push(
        item.partial_credit_allowed
          ? `Capped "${item.description}" at ${cap} (a linked test failed).`
          : `Set "${item.description}" to 0 (a linked test failed and partial credit isn't allowed).`,
      );
    }
  }

  // 3. Clamp total deductions per item to the item's maximum.
  for (const item of ctx.rubric) {
    for (const sev of ["implementation", "minor"] as const) {
      let remaining = item.points;
      for (const d of deductions.filter((x) => x.rubric_item_id === item.id && x.severity === sev)) {
        if (d.points > remaining) {
          notes.push(`Clamped a deduction on "${item.description}" to the item maximum.`);
          d.points = round2(Math.max(0, remaining));
        }
        remaining -= d.points;
      }
    }
  }
  deductions = deductions.filter((d) => d.points > 0);

  // 4. Tags and confidence.
  const tags = new Set<string>();
  for (const t of out.issue_tags) {
    const n = normalizeTag(t);
    if (n) tags.add(n);
  }
  for (const d of deductions) if (d.issue_tag) tags.add(d.issue_tag);
  for (const d of deductions) {
    if (!d.issue_tag) {
      d.issue_tag = normalizeTag(truncateWords(d.reason_ta, 6).replace(/…$/, ""));
      if (d.issue_tag) tags.add(d.issue_tag);
    }
  }

  const confidence = Math.min(1, Math.max(0, Number(out.confidence)));
  return { ok: true, value: { deductions, issue_tags: [...tags].slice(0, 10), confidence, notes } };
}

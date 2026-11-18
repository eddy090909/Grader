import { describe, expect, it } from "vitest";
import { partialCreditCap, truncateWords, validateAiOutput } from "@/lib/grading/validate";
import { computeItemScores, totalScore } from "@/lib/grading/scoring";
import { result, rubric, tests } from "./fixtures";

const ctx = (results = [result("t_pos", true), result("t_zero", false), result("t_bad", true)]) => ({
  rubric,
  tests,
  results,
  lineCounts: { "main.py": 20 },
});

const ded = (over: Record<string, unknown>) => ({
  rubric_item_id: "r_zero",
  points: 2,
  severity: "implementation",
  evidence: { type: "test", ref: "zero input" },
  reason_ta: "Missed the zero case.",
  hint_student: "What happens with 0?",
  issue_tag: "missing zero case",
  ...over,
});

describe("validateAiOutput", () => {
  it("rejects output with the wrong shape", () => {
    expect(validateAiOutput(null, ctx()).ok).toBe(false);
    expect(validateAiOutput({ items: [], deductions: [] }, ctx()).ok).toBe(false);
    expect(validateAiOutput({ items: [], deductions: "x", confidence: 1 }, ctx()).ok).toBe(false);
  });

  it("drops deductions without evidence or with bad evidence", () => {
    const r = validateAiOutput(
      {
        items: [],
        deductions: [
          ded({ evidence: undefined }),
          ded({ evidence: { type: "line", ref: "" } }),
          ded({ evidence: { type: "line", ref: "main.py:99" } }), // beyond file length
          ded({ evidence: { type: "test", ref: "some unknown test" } }),
          ded({ evidence: { type: "telepathy", ref: "x" } }),
          ded({ rubric_item_id: "nope" }),
        ],
        issue_tags: [],
        confidence: 0.9,
      },
      ctx(),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // r_zero's test failed and partial credit isn't allowed, so the validator adds the deduction itself
    expect(r.value.deductions).toHaveLength(1);
    expect(r.value.deductions[0].source).toBe("tests");
    expect(r.value.notes.filter((n) => n.includes("no valid evidence"))).toHaveLength(5);
  });

  it("clamps points to the item maximum", () => {
    const r = validateAiOutput({ items: [], deductions: [ded({ points: 10 }), ded({ points: 1 })], issue_tags: [], confidence: 0.9 }, ctx());
    if (!r.ok) throw new Error();
    const total = r.value.deductions.filter((d) => d.rubric_item_id === "r_zero").reduce((s, d) => s + d.points, 0);
    expect(total).toBe(2);
    expect(r.value.deductions.every((d) => d.points <= 2)).toBe(true);
  });

  it("can't deduct on a test-linked item whose tests passed unless it cites a line", () => {
    const r = validateAiOutput(
      {
        items: [],
        deductions: [
          ded({ rubric_item_id: "r_pos", evidence: { type: "test", ref: "positive numbers" } }),
          ded({ rubric_item_id: "r_pos", points: 1, evidence: { type: "line", ref: "main.py:4" }, reason_ta: "Hard-coded output." }),
        ],
        issue_tags: [],
        confidence: 0.9,
      },
      ctx(),
    );
    if (!r.ok) throw new Error();
    const pos = r.value.deductions.filter((d) => d.rubric_item_id === "r_pos");
    expect(pos).toHaveLength(1);
    expect(pos[0].evidence.type).toBe("line");
  });

  it("gives zero on a failed test-linked item when partial credit isn't allowed", () => {
    const r = validateAiOutput({ items: [], deductions: [ded({ points: 0.5 })], issue_tags: [], confidence: 0.9 }, ctx());
    if (!r.ok) throw new Error();
    const items = computeItemScores(rubric, r.value.deductions);
    expect(items.find((i) => i.rubric_item_id === "r_zero")!.points_awarded).toBe(0);
  });

  it("allows at most partial credit on a failed item when allowed", () => {
    const results = [result("t_pos", true), result("t_zero", true), result("t_bad", false, { exception: { type: "ValueError", message: "bad", line: 3 } })];
    // AI awards full credit despite the failure -> capped
    const r = validateAiOutput({ items: [], deductions: [], issue_tags: [], confidence: 0.9 }, ctx(results));
    if (!r.ok) throw new Error();
    const bad = computeItemScores(rubric, r.value.deductions).find((i) => i.rubric_item_id === "r_bad")!;
    expect(bad.points_awarded).toBe(partialCreditCap(rubric[2], 0, 1));
    expect(bad.points_awarded!).toBeLessThan(2);
    expect(bad.points_awarded!).toBeGreaterThan(0);
    // AI's own partial deduction is respected when it's at least the cap
    const r2 = validateAiOutput({ items: [], deductions: [ded({ rubric_item_id: "r_bad", points: 1.5, evidence: { type: "error", ref: "ValueError" } })], issue_tags: [], confidence: 0.9 }, ctx(results));
    if (!r2.ok) throw new Error();
    expect(computeItemScores(rubric, r2.value.deductions).find((i) => i.rubric_item_id === "r_bad")!.points_awarded).toBe(0.5);
  });

  it("records minor deductions without subtracting them", () => {
    const r = validateAiOutput(
      { items: [], deductions: [ded({ rubric_item_id: "r_style", points: 1, severity: "implementation", evidence: { type: "line", ref: "3" } })], issue_tags: ["Unclear Names!"], confidence: 0.9 },
      ctx([result("t_pos", true), result("t_zero", true), result("t_bad", true)]),
    );
    if (!r.ok) throw new Error();
    expect(r.value.deductions[0].severity).toBe("minor");
    expect(totalScore(computeItemScores(rubric, r.value.deductions))).toBe(7);
    expect(r.value.issue_tags).toContain("unclear names");
  });

  it("ignores deductions outside the style-only scope", () => {
    const r = validateAiOutput(
      { items: [], deductions: [ded({ rubric_item_id: "r_pos", evidence: { type: "line", ref: "2" } })], issue_tags: [], confidence: 0.9 },
      { ...ctx([result("t_pos", true), result("t_zero", true), result("t_bad", true)]), itemsInScope: new Set(["r_style"]) },
    );
    if (!r.ok) throw new Error();
    expect(r.value.deductions).toHaveLength(0);
  });

  it("truncates reason_ta to 20 words and clamps confidence", () => {
    const long = Array.from({ length: 30 }, (_, i) => `w${i}`).join(" ");
    const r = validateAiOutput({ items: [], deductions: [ded({ reason_ta: long })], issue_tags: [], confidence: 4 }, ctx());
    if (!r.ok) throw new Error();
    expect(r.value.deductions[0].reason_ta.split(" ")).toHaveLength(20);
    expect(r.value.confidence).toBe(1);
    expect(truncateWords("a b c", 2)).toBe("a b…");
  });
});

import { describe, expect, it } from "vitest";
import { classInsights, insightSentence } from "@/lib/insights";
import type { Deduction } from "@/lib/types";

const d = (tag: string, removed = false): Deduction => ({
  id: tag, rubric_item_id: "r", points: 1, severity: "implementation", evidence: { type: "test", ref: "x" }, reason_ta: "", hint_student: "", issue_tag: tag, removed,
});

describe("class insights", () => {
  const groups = [
    { id: "g1", label: "Missed the zero case", tags: ["missing zero case", "zero not handled"] },
    { id: "g2", label: "Confused = and ==", tags: ["assignment vs comparison"] },
  ];
  const students = [
    { deductions: [d("missing zero case")] },
    { deductions: [d("zero not handled"), d("assignment vs comparison")] },
    { deductions: [d("missing zero case", true)] }, // removed by the TA: doesn't count
    { deductions: [] },
    { deductions: [d("missing zero case")] },
  ];
  it("counts students per group, ignoring removed deductions", () => {
    expect(classInsights(groups, students)).toEqual([
      { label: "Missed the zero case", count: 3, pct: 60 },
      { label: "Confused = and ==", count: 1, pct: 20 },
    ]);
  });
  it("writes a short summary", () => {
    expect(insightSentence(classInsights(groups, students))).toBe("60% missed the zero case; confused = and == (1 student)");
  });
});

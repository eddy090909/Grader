import { describe, expect, it } from "vitest";
import { rowReason, urgencyRank } from "@/lib/grading/triage";
import type { Deduction, Grade } from "@/lib/types";
import { result } from "./fixtures";

const ded = (over: Partial<Deduction>): Deduction => ({
  id: "d", rubric_item_id: "r", points: 2, severity: "implementation", evidence: { type: "test", ref: "x" },
  reason_ta: "Missed the zero case: 0 prints negative.", hint_student: "", issue_tag: "missing zero case", ...over,
});
const grade = (over: Partial<Grade> = {}) =>
  ({ status: "done", deductions: [], flags: [], confidence: 0.9, error: null, approved: false, queue_color: "green", ...over }) as Grade;

describe("rowReason", () => {
  const groups = [{ id: "g", label: "Missed the zero case", tags: ["missing zero case"] }];
  it("uses the mistake group's label for deductions", () => {
    expect(rowReason([result("a", false)], grade({ deductions: [ded({})] }), groups)).toBe("Missed the zero case");
  });
  it("folds crashes and timeouts into the mistake labels instead of repeating them", () => {
    const crashGroups = [{ id: "g", label: "Crashes on non-numeric input", tags: ["crash"] }, { id: "h", label: "Program never finishes (infinite loop)", tags: ["loop"] }];
    const crashRes = [result("a", false, { exception: { type: "ValueError", message: "", line: 5 } })];
    expect(rowReason(crashRes, grade({ deductions: [ded({ issue_tag: "crash" })] }), crashGroups)).toBe("Crashes on non-numeric input (ValueError, line 5)");
    const loopRes = [result("a", false, { timed_out: true })];
    expect(rowReason(loopRes, grade({ deductions: [ded({ issue_tag: "loop" })] }), crashGroups)).toBe("Program never finishes (infinite loop)");
  });

  it("leads with timeouts and crashes when no mistake explains them", () => {
    expect(rowReason([result("a", false, { timed_out: true }), result("b", false, { timed_out: true })], grade())).toBe("Timed out on 2 tests");
    expect(rowReason([result("a", false, { exception: { type: "ValueError", message: "", line: 5 } })], grade())).toBe("Crashes (ValueError, line 5)");
  });
  it("doesn't claim all tests pass when the TA removed the deduction for a failing test", () => {
    expect(rowReason([result("a", false), result("b", true)], grade({ deductions: [ded({ removed: true })] }), groups)).toBe(
      "1 test failed · no points taken off",
    );
  });
  it("ignores removed deductions and summarises clean submissions", () => {
    expect(rowReason([result("a", true)], grade({ deductions: [ded({ removed: true })] }))).toBe("All tests pass");
    expect(rowReason([result("a", true)], grade({ deductions: [ded({ severity: "minor" })] }))).toBe("All tests pass · 1 style note");
    expect(rowReason([result("a", true)], grade({ confidence: 0.4 }))).toBe("AI wasn't sure — check it");
  });
  it("limits to two reasons", () => {
    const ds = ["a", "b", "c"].map((x) => ded({ id: x, reason_ta: `Reason ${x}`, issue_tag: x }));
    expect(rowReason([result("a", false)], grade({ deductions: ds }))).toBe("Reason a · Reason b +1 more");
  });
  it("describes ungraded and failed grading", () => {
    expect(rowReason([], null)).toBe("Waiting to run");
    expect(rowReason([result("a", true)], grade({ status: "error", error: "AI service busy" }))).toBe("Grading failed: AI service busy");
  });
});

describe("urgencyRank", () => {
  it("orders errors, red, yellow, green, ungraded, then approved", () => {
    const ranks = [
      urgencyRank(grade({ status: "error" })),
      urgencyRank(grade({ queue_color: "red" })),
      urgencyRank(grade({ queue_color: "yellow" })),
      urgencyRank(grade({ queue_color: "green" })),
      urgencyRank(null),
      urgencyRank(grade({ queue_color: "red", approved: true })),
    ];
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
  });
});

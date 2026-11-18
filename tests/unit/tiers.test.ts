import { describe, expect, it } from "vitest";
import { gradeFromTests, planGrading, shouldEscalate } from "@/lib/grading/tiers";
import { computeItemScores, totalScore } from "@/lib/grading/scoring";
import { describeFailure } from "@/lib/grading/testReasons";
import { result, rubric, tests } from "./fixtures";

const allPass = tests.map((t) => result(t.id, true));
const testOnlyRubric = rubric.filter((r) => r.linked_test_ids.length > 0);

describe("planGrading", () => {
  it("skips AI when everything passes and there are no judgment items", () => {
    expect(planGrading({ rubric: testOnlyRubric, results: allPass, aiAvailable: true }).mode).toBe("deterministic");
    expect(planGrading({ rubric: testOnlyRubric, results: allPass, aiAvailable: false }).mode).toBe("deterministic");
  });
  it("uses a style-only call when everything passes and there are style items", () => {
    const p = planGrading({ rubric, results: allPass, aiAvailable: true });
    expect(p.mode).toBe("style_only");
    if (p.mode === "style_only") expect([...p.itemsInScope]).toEqual(["r_style"]);
  });
  it("uses the default model otherwise, and tests-only when AI is unavailable", () => {
    const failing = [result("t_pos", true), result("t_zero", false), result("t_bad", true)];
    expect(planGrading({ rubric, results: failing, aiAvailable: true }).mode).toBe("ai");
    expect(planGrading({ rubric, results: failing, aiAvailable: false, unavailableReason: "cap" })).toEqual({ mode: "tests_only", reason: "cap" });
  });
});

describe("shouldEscalate", () => {
  it("escalates on low confidence, repeated invalid output, or crash + partial credit", () => {
    expect(shouldEscalate({ confidence: 0.5, validationFailures: 0, results: allPass, rubric })).toMatch(/confidence/i);
    expect(shouldEscalate({ confidence: 0.9, validationFailures: 2, results: allPass, rubric })).toMatch(/twice/);
    const crash = [result("t_bad", false, { exception: { type: "ValueError", message: "", line: 1 } })];
    expect(shouldEscalate({ confidence: 0.9, validationFailures: 0, results: crash, rubric })).toMatch(/crashed/);
    expect(shouldEscalate({ confidence: 0.9, validationFailures: 0, results: crash, rubric: rubric.map((r) => ({ ...r, partial_credit_allowed: false })) })).toBeNull();
    expect(shouldEscalate({ confidence: 0.9, validationFailures: 0, results: allPass, rubric })).toBeNull();
  });
});

describe("gradeFromTests (tests-only mode)", () => {
  it("scores test-linked items from pass/fail and leaves the rest for the TA", () => {
    const res = [result("t_pos", true), result("t_zero", false, { stdout: "Enter: 0\nnegative" }), result("t_bad", true)];
    const g = gradeFromTests(rubric, tests, res, "tests_only");
    expect(g.unscored.has("r_style")).toBe(true);
    expect(g.flags[0].type).toBe("needs_ta_score");
    expect(g.deductions).toHaveLength(1);
    expect(g.deductions[0].reason_ta).toContain("Test 'zero input' failed");
    const items = computeItemScores(rubric, g.deductions, g.unscored);
    expect(totalScore(items)).toBe(4);
    expect(items.find((i) => i.rubric_item_id === "r_style")!.points_awarded).toBeNull();
  });

  it("describes failures in plain language", () => {
    expect(describeFailure(tests[1], result("t_zero", false, { stdout: "" }))).toBe("Test 'zero input' failed: expected 'zero', got nothing.");
    expect(describeFailure(tests[1], result("t_zero", false, { timed_out: true }))).toMatch(/didn't finish/);
    expect(describeFailure(tests[2], result("t_bad", false, { exception: { type: "ValueError", message: "invalid literal", line: 4 } }))).toMatch(/ValueError on line 4/);
  });
});

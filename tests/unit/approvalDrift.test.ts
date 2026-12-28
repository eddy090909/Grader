import { describe, expect, it, vi } from "vitest";
import type { Deduction, Grade } from "@/lib/types";
import { rubric } from "./fixtures";

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
const { approvalDrift, setDeduction } = await import("@/components/session/gradeOps");

const zero: Deduction = {
  id: "d1", rubric_item_id: "r_zero", points: 2, severity: "implementation",
  evidence: { type: "test", ref: "t_zero" }, reason_ta: "misses zero", hint_student: "",
};

function grade(p: Partial<Grade>): Grade {
  return { status: "done", approved: true, final_score: 5, deductions: [zero], items: [], ...p } as Grade;
}

describe("approvalDrift", () => {
  it("warns when a deduction change moves the score of an approved grade", () => {
    const g = grade({});
    expect(approvalDrift(rubric, g, setDeduction(g.deductions, "d1", { removed: true }))).toEqual({ approvedScore: 5, newSuggestion: 7 });
  });

  it("stays quiet for grades that aren't approved", () => {
    const g = grade({ approved: false });
    expect(approvalDrift(rubric, g, setDeduction(g.deductions, "d1", { removed: true }))).toBeNull();
  });

  it("stays quiet when the suggested score doesn't change", () => {
    const g = grade({});
    expect(approvalDrift(rubric, g, setDeduction(g.deductions, "d1", { reason_ta: "edited wording" }))).toBeNull();
  });

  it("stays quiet when the approved score already matches the new suggestion", () => {
    const g = grade({ final_score: 7 });
    expect(approvalDrift(rubric, g, setDeduction(g.deductions, "d1", { removed: true }))).toBeNull();
  });

  it("uses the suggestion as the approved score when none was stored", () => {
    const g = grade({ final_score: null });
    expect(approvalDrift(rubric, g, setDeduction(g.deductions, "d1", { override_points: 1 }))).toEqual({ approvedScore: 5, newSuggestion: 6 });
  });
});

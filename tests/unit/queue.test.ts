import { describe, expect, it } from "vitest";
import { queueColor } from "@/lib/grading/queue";
import type { Deduction } from "@/lib/types";
import { result } from "./fixtures";

const pass = [result("a", true), result("b", true)];
const impl: Deduction = { id: "1", rubric_item_id: "r", points: 1, severity: "implementation", evidence: { type: "line", ref: "3" }, reason_ta: "", hint_student: "" };
const minor: Deduction = { ...impl, id: "2", severity: "minor" };

describe("queueColor", () => {
  it("green: all pass, no implementation deductions, confidence >= 0.8", () => {
    expect(queueColor({ results: pass, deductions: [], confidence: 0.8, flags: [] })).toBe("green");
    expect(queueColor({ results: pass, deductions: [minor], confidence: 0.95, flags: [] })).toBe("green");
  });

  it("yellow: everything else", () => {
    expect(queueColor({ results: pass, deductions: [], confidence: 0.79, flags: [] })).toBe("yellow");
    expect(queueColor({ results: pass, deductions: [impl], confidence: 0.9, flags: [] })).toBe("yellow");
    expect(queueColor({ results: [result("a", false)], deductions: [], confidence: 0.9, flags: [] })).toBe("yellow");
    expect(queueColor({ results: pass, deductions: [], confidence: null, flags: [] })).toBe("yellow");
    expect(queueColor({ results: pass, deductions: [{ ...impl, removed: true }], confidence: 0.9, flags: [] })).toBe("green");
  });

  it("red: crash, timeout, low confidence, or a flag", () => {
    expect(queueColor({ results: [result("a", false, { exception: { type: "ValueError", message: "", line: 2 } })], deductions: [], confidence: 0.9, flags: [] })).toBe("red");
    expect(queueColor({ results: [result("a", false, { timed_out: true })], deductions: [], confidence: 0.9, flags: [] })).toBe("red");
    expect(queueColor({ results: pass, deductions: [], confidence: 0.59, flags: [] })).toBe("red");
    expect(queueColor({ results: pass, deductions: [], confidence: 0.9, flags: [{ type: "grading_error", message: "x" }] })).toBe("red");
  });

  it("private similarity notes and soft flags don't turn a submission red", () => {
    expect(queueColor({ results: pass, deductions: [], confidence: 0.9, flags: [{ type: "similar", message: "x", private: true }] })).toBe("green");
    expect(queueColor({ results: pass, deductions: [], confidence: 0.9, flags: [{ type: "parse", message: "x" }] })).toBe("green");
  });
});

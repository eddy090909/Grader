import { describe, expect, it } from "vitest";
import { numberLines, scrubName } from "@/lib/ai/prompt";
import { detectEntryFile } from "@/lib/grading/entry";
import { buildStudentComment } from "@/lib/grading/comments";
import { fillGradebook, parseGradebook, simpleCsv } from "@/lib/export";
import { estimateCostUsd } from "@/config/pricing";
import type { Deduction } from "@/lib/types";

describe("scrubName", () => {
  it("replaces the student's name case-insensitively", () => {
    expect(scrubName("# Jane Doe, CS101\n# by jane", "Jane Doe")).toBe("# [student], CS101\n# by [student]");
    expect(scrubName("# doejane wrote this", "doejane")).toBe("# [student] wrote this");
  });
  it("catches first/last name written in comments when only the Canvas key is known", () => {
    expect(scrubName("# John Smith - lab 3\nsmith = 1", "smithjohn")).toBe("# [student] [student] - lab 3\n[student] = 1");
    expect(scrubName("# Ann Lee\nannual = 2", "leeann")).toBe("# [student] [student]\nannual = 2");
  });
  it("doesn't replace inside other words", () => {
    expect(scrubName("annual = 1", "Ann Lee")).toBe("annual = 1");
  });
});

describe("detectEntryFile", () => {
  it("prefers the assignment entry filename, then __main__, then the only file", () => {
    expect(detectEntryFile({ "main.py": "", "h.py": "" }, "main.py").entry).toBe("main.py");
    expect(detectEntryFile({ "a.py": "x", "b.py": 'if __name__ == "__main__":\n  pass' }, null).entry).toBe("b.py");
    expect(detectEntryFile({ "solo.py": "" }, "main.py").entry).toBe("solo.py");
    expect(detectEntryFile({ "a.py": "", "b.py": "" }, null)).toMatchObject({ entry: null, reason: "ambiguous" });
    expect(detectEntryFile({ "a.py": "", "b.py": "" }, null, "b.py")).toMatchObject({ entry: "b.py", reason: "session_choice" });
  });
});

describe("student comments", () => {
  const d: Deduction = { id: "1", rubric_item_id: "r", points: 1, severity: "implementation", evidence: { type: "test", ref: "x" }, reason_ta: "", hint_student: "Check 0." };
  it("uses hints from applied deductions only", () => {
    expect(buildStudentComment([d])).toContain("Check 0.");
    expect(buildStudentComment([{ ...d, removed: true }])).toMatch(/Great work/);
    expect(buildStudentComment([{ ...d, severity: "minor" }])).toMatch(/Great work/);
    expect(buildStudentComment([{ ...d, severity: "minor", applied: true }], "brief")).toBe("• Check 0.");
  });
});

describe("export", () => {
  const rows = [
    { student_name: "doejane", canvas_user_id: "123", final_score: 9, ta_comment: "", student_comment: "Nice, \"really\"" },
    { student_name: "smithjohn", canvas_user_id: "999", final_score: 5, ta_comment: null, student_comment: null },
  ];
  it("simple CSV quotes properly", () => {
    const csv = simpleCsv(rows);
    expect(csv.split(/\r?\n/)[0]).toBe("Student name,Canvas user ID,Final score,TA comment,Student comment");
    expect(csv).toContain('"Nice, ""really"""');
  });
  it("fills the Canvas gradebook by user ID", () => {
    const gbCsv = "Student,ID,SIS User ID,SIS Login ID,Section,Lab 1 (555)\n    Points Possible,,,,,10\nDoe Jane,123,,,A,\nOther Kid,777,,,A,8\n";
    const gb = parseGradebook(gbCsv);
    if ("error" in gb) throw new Error(gb.error);
    expect(gb.assignmentColumns).toEqual([{ index: 5, name: "Lab 1 (555)" }]);
    const r = fillGradebook(gb, 5, rows);
    expect(r.matched).toBe(1);
    expect(r.unmatchedSubmissions).toEqual(["smithjohn"]);
    const lines = r.csv.split(/\r?\n/);
    expect(lines[2]).toBe("Doe Jane,123,,,A,9");
    expect(lines[3]).toBe("Other Kid,777,,,A,8");
    expect(lines[1]).toContain("Points Possible");
  });
  it("rejects files without an ID column", () => {
    expect(parseGradebook("a,b\n1,2")).toHaveProperty("error");
  });
});

describe("pricing", () => {
  it("estimates cost from tokens", () => {
    expect(estimateCostUsd("claude-haiku-5-5", { input_tokens: 1_000_000, output_tokens: 1_000_000 })).toBeCloseTo(0.6);
    expect(estimateCostUsd("unknown-model", { input_tokens: 1_000_000, output_tokens: 0 })).toBe(2);
  });
  it("numbers lines", () => {
    expect(numberLines("a\nb")).toBe("1 | a\n2 | b");
  });
});

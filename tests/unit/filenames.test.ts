import { describe, expect, it } from "vitest";
import { groupSubmissions, parseCanvasFilename, stripReuploadSuffix } from "@/lib/canvas/filenames";

describe("parseCanvasFilename", () => {
  it("parses a normal Canvas filename", () => {
    const p = parseCanvasFilename("doejane_123456_7890123_main.py");
    expect(p).toMatchObject({ studentKey: "doejane", isLate: false, canvasUserId: "123456", canvasSubmissionId: "7890123", originalFilename: "main.py", matched: true });
  });

  it("detects late submissions", () => {
    const p = parseCanvasFilename("smithjohn_LATE_234567_8901234_main.py");
    expect(p).toMatchObject({ studentKey: "smithjohn", isLate: true, canvasUserId: "234567", originalFilename: "main.py", matched: true });
  });

  it("is case-insensitive for LATE", () => {
    expect(parseCanvasFilename("smithjohn_late_234567_8901234_main.py").isLate).toBe(true);
  });

  it("strips re-upload suffixes", () => {
    expect(parseCanvasFilename("doejane_123456_7890123_main-1.py").originalFilename).toBe("main.py");
    expect(parseCanvasFilename("doejane_123456_7890123_main-12.py").originalFilename).toBe("main.py");
  });

  it("keeps underscores in the original filename", () => {
    expect(parseCanvasFilename("doejane_123456_7890123_my_helpers.py").originalFilename).toBe("my_helpers.py");
  });

  it("handles a path inside the zip", () => {
    expect(parseCanvasFilename("submissions/doejane_123456_7890123_main.py").studentKey).toBe("doejane");
  });

  it("handles filenames without a submission id", () => {
    const p = parseCanvasFilename("doejane_123456_main.py");
    expect(p).toMatchObject({ studentKey: "doejane", canvasUserId: "123456", originalFilename: "main.py", matched: true });
  });

  it("flags odd names and groups by the prefix before the first numeric id", () => {
    const p = parseCanvasFilename("garcia_maria_99_x.py");
    expect(p).toMatchObject({ matched: false, studentKey: "garcia_maria", canvasUserId: "99", originalFilename: "x.py" });
    const late = parseCanvasFilename("garcia_maria_LATE_99_x-1.py");
    expect(late).toMatchObject({ matched: false, studentKey: "garcia_maria", isLate: true, originalFilename: "x.py" });
    const noIds = parseCanvasFilename("garcia maria-final_attempt.py");
    expect(noIds).toMatchObject({ matched: false, studentKey: "garcia maria-final", canvasUserId: null, originalFilename: "attempt.py" });
  });

  it("flags names with no ids at all", () => {
    const p = parseCanvasFilename("homework.py");
    expect(p.matched).toBe(false);
    expect(p.studentKey).toBe("homework");
  });
});

describe("stripReuploadSuffix", () => {
  it("leaves hyphenated names without a number alone", () => {
    expect(stripReuploadSuffix("my-file.py")).toBe("my-file.py");
    expect(stripReuploadSuffix("main-2.py")).toBe("main.py");
  });
});

describe("groupSubmissions", () => {
  it("groups files per student, lists non-.py files and skips junk", () => {
    const g = groupSubmissions([
      { path: "leeann_345678_9012345_main.py", content: "import helpers" },
      { path: "leeann_345678_9012346_helpers.py", content: "def f(): pass" },
      { path: "doejane_123456_7890123_main.py", content: "print(1)" },
      { path: "doejane_123456_7890123_notes.txt", content: "" },
      { path: "__MACOSX/._doejane_123456_7890123_main.py", content: "" },
      { path: "smithjohn_LATE_234567_8901234_main.py", content: "print(2)" },
    ]);
    expect(g.students.map((s) => s.key)).toEqual(["doejane", "leeann", "smithjohn"]);
    expect(Object.keys(g.students[1].files).sort()).toEqual(["helpers.py", "main.py"]);
    expect(g.students[2].isLate).toBe(true);
    expect(g.ignored).toEqual(["doejane_123456_7890123_notes.txt"]);
  });

  it("keeps the latest re-upload when names collide", () => {
    const g = groupSubmissions([
      { path: "doejane_123456_7890123_main.py", content: "old" },
      { path: "doejane_123456_7890124_main-1.py", content: "new" },
    ]);
    expect(g.students[0].files["main.py"]).toBe("new");
    const g2 = groupSubmissions([
      { path: "doejane_123456_7890124_main-1.py", content: "new" },
      { path: "doejane_123456_7890123_main.py", content: "old" },
    ]);
    expect(g2.students[0].files["main.py"]).toBe("new");
  });

  it("flags unmatched files and empty submissions", () => {
    const g = groupSubmissions([{ path: "homework.py", content: "  " }]);
    expect(g.students[0].flags.some((f) => f.includes("didn't match"))).toBe(true);
    expect(g.students[0].flags).toContain("All files are empty.");
  });
});

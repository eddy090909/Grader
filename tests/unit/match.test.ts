import { describe, expect, it } from "vitest";
import { matchOutput, normalizeWhitespace } from "@/lib/grading/match";

describe("matchOutput", () => {
  it("contains, case-sensitive and insensitive", () => {
    expect(matchOutput("Enter: 0\nZero", { expected: "zero", match: "contains", case_insensitive: true }).passed).toBe(true);
    expect(matchOutput("Enter: 0\nZero", { expected: "zero", match: "contains", case_insensitive: false }).passed).toBe(false);
    expect(matchOutput("", { expected: "zero", match: "contains", case_insensitive: true }).passed).toBe(false);
  });

  it("exact_normalized collapses whitespace and trims", () => {
    expect(matchOutput("  Hello \n\n  world\t ", { expected: "Hello world", match: "exact_normalized", case_insensitive: false }).passed).toBe(true);
    expect(matchOutput("Hello world!", { expected: "Hello world", match: "exact_normalized", case_insensitive: false }).passed).toBe(false);
    expect(matchOutput("HELLO WORLD", { expected: "hello world", match: "exact_normalized", case_insensitive: true }).passed).toBe(true);
  });

  it("regex, multiline and case flag", () => {
    expect(matchOutput("a\nTotal: 42\nb", { expected: "^Total: \\d+$", match: "regex", case_insensitive: false }).passed).toBe(true);
    expect(matchOutput("total: 42", { expected: "^Total", match: "regex", case_insensitive: true }).passed).toBe(true);
    expect(matchOutput("total: 42", { expected: "^Total", match: "regex", case_insensitive: false }).passed).toBe(false);
  });

  it("reports an invalid regex as a failure with an error", () => {
    const r = matchOutput("x", { expected: "(", match: "regex", case_insensitive: false });
    expect(r.passed).toBe(false);
    expect(r.error).toMatch(/Invalid regex/);
  });

  it("normalizeWhitespace", () => {
    expect(normalizeWhitespace(" a \n b\t\tc ")).toBe("a b c");
  });
});

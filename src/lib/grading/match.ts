import type { TestCase } from "../types";

/** Collapse all runs of whitespace to a single space and trim. */
export function normalizeWhitespace(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

export interface MatchResult {
  passed: boolean;
  error?: string; // e.g. invalid regex
}

/** Decide whether program output satisfies a test's expectation. */
export function matchOutput(
  stdout: string,
  test: Pick<TestCase, "expected" | "match" | "case_insensitive">,
): MatchResult {
  const ci = test.case_insensitive;
  switch (test.match) {
    case "contains": {
      const hay = ci ? stdout.toLowerCase() : stdout;
      const needle = ci ? test.expected.toLowerCase() : test.expected;
      return { passed: hay.includes(needle) };
    }
    case "exact_normalized": {
      let a = normalizeWhitespace(stdout);
      let b = normalizeWhitespace(test.expected);
      if (ci) {
        a = a.toLowerCase();
        b = b.toLowerCase();
      }
      return { passed: a === b };
    }
    case "regex": {
      try {
        const re = new RegExp(test.expected, ci ? "im" : "m");
        return { passed: re.test(stdout) };
      } catch (e) {
        return { passed: false, error: `Invalid regex: ${(e as Error).message}` };
      }
    }
    default:
      return { passed: false, error: `Unknown match mode` };
  }
}

import type { RunResult, TestCase } from "../types";

function shorten(s: string, n = 60): string {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? one.slice(0, n - 1) + "…" : one;
}

/** Strip echoed "prompt + input" lines so "got" shows what the program actually printed last. */
export function lastMeaningfulLine(stdout: string): string {
  const lines = stdout
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && l !== "[output truncated]");
  return lines.length ? lines[lines.length - 1] : "";
}

/** Plain-language description of why a test failed. */
export function describeFailure(test: TestCase, result: RunResult): string {
  const head = `Test '${test.name}' failed`;
  if (result.timed_out) return `${head}: the program didn't finish in 5 seconds (possible infinite loop).`;
  if (result.note && /more input/i.test(result.note)) return `${head}: ${result.note}`;
  if (result.exception) {
    const where = result.exception.line ? ` on line ${result.exception.line}` : "";
    return `${head}: the program crashed with ${result.exception.type}${where} (${shorten(result.exception.message, 50)}).`;
  }
  const got = lastMeaningfulLine(result.stdout);
  return `${head}: expected '${shorten(test.expected, 40)}', got ${got ? `'${shorten(got, 40)}'` : "nothing"}.`;
}

/** Student-facing nudge for a failed test (no solution). */
export function hintForFailure(test: TestCase, result: RunResult): string {
  const inputs = test.stdin_inputs.length ? ` with the input${test.stdin_inputs.length > 1 ? "s" : ""} ${test.stdin_inputs.slice(0, 4).map((i) => JSON.stringify(i)).join(", ")}${test.stdin_inputs.length > 4 ? ", …" : ""}` : "";
  if (result.timed_out) return `Try running your program${inputs}. It seems to keep going forever — check that every loop has a way to stop.`;
  if (result.exception) return `Try running your program${inputs}. It stops with a ${result.exception.type} — what happens on that line with this input?`;
  return `Try running your program${inputs} and compare what it prints with what the instructions ask for.`;
}

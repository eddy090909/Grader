"use client";
import { matchOutput } from "../grading/match";
import type { RunResult, TestCase } from "../types";
import type { SandboxPool } from "./pool";

/** Run every test for one submission. Tests run in parallel across the pool. */
export async function runTests(
  pool: SandboxPool,
  files: Record<string, string>,
  entry: string,
  tests: TestCase[],
): Promise<RunResult[]> {
  return Promise.all(
    tests.map(async (test) => {
      const raw = await pool.run({ files, entry, inputs: test.stdin_inputs });
      const crashed = raw.exception !== null || raw.timed_out;
      const match = matchOutput(raw.stdout, test);
      // A crash fails the test even if the expected text was printed before it.
      const passed = !crashed && match.passed;
      return {
        test_id: test.id,
        stdout: raw.stdout,
        stderr: raw.stderr,
        exception: raw.exception,
        timed_out: raw.timed_out,
        passed,
        duration_ms: raw.duration_ms,
        note: raw.note ?? match.error ?? null,
      } satisfies RunResult;
    }),
  );
}

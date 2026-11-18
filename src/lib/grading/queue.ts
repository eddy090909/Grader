import type { Deduction, Flag, QueueColor, RunResult } from "../types";
import { effectivePoints } from "./scoring";

/** Flags that should not push a submission into the red queue on their own. */
const SOFT_FLAGS = new Set<Flag["type"]>(["similar", "entry_guessed", "parse", "needs_ta_score"]);

export interface QueueInput {
  results: RunResult[];
  deductions: Deduction[];
  confidence: number | null;
  flags: Flag[];
}

/**
 * Green: all tests pass, no implementation deductions, confidence >= 0.8.
 * Red: a crash, a timeout, confidence < 0.6, or a flag.
 * Yellow: everything else.
 */
export function queueColor({ results, deductions, confidence, flags }: QueueInput): QueueColor {
  const crashed = results.some((r) => r.exception !== null && !r.timed_out);
  const timedOut = results.some((r) => r.timed_out);
  const hardFlag = flags.some((f) => !SOFT_FLAGS.has(f.type));
  if (crashed || timedOut || hardFlag || (confidence !== null && confidence < 0.6)) return "red";

  const allPass = results.length > 0 && results.every((r) => r.passed);
  const implDeductions = deductions.some((d) => d.severity === "implementation" && effectivePoints(d) > 0);
  if (allPass && !implDeductions && confidence !== null && confidence >= 0.8) return "green";
  return "yellow";
}

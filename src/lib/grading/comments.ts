import type { Deduction } from "../types";
import { effectivePoints } from "./scoring";

export type Tone = "encouraging" | "brief";

const POSITIVE = {
  encouraging: "Great work — your program does everything the assignment asks. Keep it up!",
  brief: "Great work — all requirements met.",
};

const CLOSING = {
  encouraging: "You're close — nice effort, and keep going!",
  brief: "",
};

/** Student comment from the deductions that actually apply, plus a short encouraging line. */
export function buildStudentComment(deductions: Deduction[], tone: Tone = "encouraging"): string {
  const applied = deductions.filter((d) => effectivePoints(d) > 0);
  if (!applied.length) return POSITIVE[tone];
  const hints = [...new Set(applied.map((d) => d.hint_student.trim()).filter(Boolean))];
  const lines = hints.map((h) => `• ${h}`);
  const parts = tone === "encouraging" ? ["Good start! A few things to look at:", ...lines, CLOSING.encouraging] : lines;
  return parts.filter(Boolean).join("\n");
}

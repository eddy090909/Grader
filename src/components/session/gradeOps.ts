"use client";
import { buildStudentComment, type Tone } from "@/lib/grading/comments";
import { suggestedScore } from "@/lib/grading/scoring";
import { createClient } from "@/lib/supabase/client";
import type { Deduction, Grade, RubricItem } from "@/lib/types";
import type { Row } from "./useSessionData";

export function unscoredItems(g: Grade | null): Set<string> {
  return new Set((g?.items ?? []).filter((i) => i.points_awarded === null).map((i) => i.rubric_item_id));
}

export function suggestion(rubric: RubricItem[], g: Grade | null): number | null {
  if (!g || g.status !== "done") return null;
  return suggestedScore(rubric, g.deductions, unscoredItems(g));
}

export function finalScore(rubric: RubricItem[], g: Grade | null): number | null {
  if (!g) return null;
  return g.final_score ?? suggestion(rubric, g);
}

export function studentComment(g: Grade | null, tone: Tone = "encouraging"): string {
  if (!g) return "";
  return g.student_comment ?? buildStudentComment(g.deductions, tone);
}

export type GradePatch = Partial<Pick<Grade, "deductions" | "final_score" | "approved" | "approved_at" | "ta_comment" | "student_comment" | "flags">>;

export async function saveGrade(gradeId: string, patch: GradePatch) {
  const { error } = await createClient().from("grades").update(patch).eq("id", gradeId);
  if (error) throw new Error(error.message);
}

/** Apply a patch to a row's grade locally and persist it. */
export async function updateGrade(row: Row, patch: GradePatch, patchRow: (id: string, p: Partial<Row>) => void) {
  if (!row.grade) return;
  patchRow(row.id, { grade: { ...row.grade, ...patch } });
  await saveGrade(row.grade.id, patch);
}

export function setDeduction(deductions: Deduction[], id: string, patch: Partial<Deduction>): Deduction[] {
  return deductions.map((d) => (d.id === id ? { ...d, ...patch } : d));
}

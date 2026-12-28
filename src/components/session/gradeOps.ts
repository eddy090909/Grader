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

// ---------------------------------------------------------------------------------------------
// Saving. Each grade has its own queue: at most one write in flight, and edits made meanwhile are
// merged into the next write. Without this, fast typing sent overlapping writes of the whole
// deductions array that could land out of order and leave a stale value in the database.
// ---------------------------------------------------------------------------------------------

export type SaveState = { state: "idle" | "saving" | "saved" | "error"; message?: string };

interface Waiter {
  resolve: () => void;
  reject: (e: Error) => void;
}
interface Queue {
  pending: GradePatch | null;
  waiters: Waiter[];
  running: boolean;
  failed: boolean;
}

const queues = new Map<string, Queue>();
let saveState: SaveState = { state: "idle" };
const listeners = new Set<() => void>();

function setSaveState(next: SaveState) {
  saveState = next;
  listeners.forEach((l) => l());
}

export function subscribeSaveState(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
export const getSaveState = () => saveState;

function recomputeState() {
  const qs = [...queues.values()];
  if (qs.some((q) => q.running)) return setSaveState({ state: "saving" });
  if (qs.some((q) => q.failed)) return setSaveState({ state: "error", message: "Some changes weren't saved." });
  setSaveState({ state: "saved" });
}

async function drain(gradeId: string, q: Queue) {
  q.running = true;
  q.failed = false;
  recomputeState();
  while (q.pending) {
    const patch = q.pending;
    const waiters = q.waiters;
    q.pending = null;
    q.waiters = [];
    const { error } = await createClient().from("grades").update(patch).eq("id", gradeId);
    if (error) {
      // Keep the change so "Retry" can send it again; newer edits are merged on top.
      q.pending = { ...patch, ...(q.pending ?? {}) };
      q.waiters = [...waiters, ...q.waiters];
      q.failed = true;
      break;
    }
    waiters.forEach((w) => w.resolve());
  }
  q.running = false;
  if (q.failed) {
    const err = new Error("Couldn't save your change. Check your connection and retry.");
    const waiters = q.waiters;
    q.waiters = [];
    waiters.forEach((w) => w.reject(err));
  }
  recomputeState();
}

/** Persist a change to a grade. Resolves once this change (possibly merged with later ones) is saved. */
export function saveGrade(gradeId: string, patch: GradePatch): Promise<void> {
  let q = queues.get(gradeId);
  if (!q) {
    q = { pending: null, waiters: [], running: false, failed: false };
    queues.set(gradeId, q);
  }
  q.pending = { ...(q.pending ?? {}), ...patch };
  const done = new Promise<void>((resolve, reject) => q!.waiters.push({ resolve, reject }));
  if (!q.running) void drain(gradeId, q);
  return done;
}

/** Re-send every change that failed to save. */
export function retryFailedSaves() {
  for (const [id, q] of queues) if (q.failed && q.pending && !q.running) void drain(id, q);
}

/** Apply a patch to a row's grade locally and persist it. */
export async function updateGrade(row: Row, patch: GradePatch, patchRow: (id: string, p: Partial<Row>) => void) {
  if (!row.grade) return;
  patchRow(row.id, { grade: { ...row.grade, ...patch } });
  await saveGrade(row.grade.id, patch).catch(() => {}); // failures surface in the save indicator
}

export function setDeduction(deductions: Deduction[], id: string, patch: Partial<Deduction>): Deduction[] {
  return deductions.map((d) => (d.id === id ? { ...d, ...patch } : d));
}

/**
 * When a deduction changes on a grade that is already approved, the approved score stays as it was.
 * Returns both numbers if the change moves the suggested score, so the UI can warn; otherwise null.
 */
export function approvalDrift(
  rubric: RubricItem[],
  g: Grade | null,
  newDeductions: Deduction[],
): { approvedScore: number | null; newSuggestion: number } | null {
  if (!g?.approved || g.status !== "done") return null;
  const before = suggestion(rubric, g);
  const after = suggestedScore(rubric, newDeductions, unscoredItems(g));
  if (after === before) return null;
  const approvedScore = g.final_score ?? before;
  if (approvedScore === after) return null;
  return { approvedScore, newSuggestion: after };
}

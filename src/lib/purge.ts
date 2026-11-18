import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { MistakeGroup } from "./types";

/**
 * Delete a session's student data (submissions cascade to run results and grades),
 * keeping only anonymous aggregate stats.
 */
export async function purgeSession(admin: SupabaseClient, sessionId: string): Promise<{ deleted: number }> {
  const { data: session } = await admin.from("grading_sessions").select("*").eq("id", sessionId).single();
  if (!session || session.purged_at) return { deleted: 0 };

  const { data: subs } = await admin.from("submissions").select("id, grades(final_score, ai_score, max_score, issue_tags)").eq("session_id", sessionId);
  const rows = (subs ?? []) as { id: string; grades: { final_score: number | null; ai_score: number | null; max_score: number | null; issue_tags: string[] }[] | { final_score: number | null; ai_score: number | null; max_score: number | null; issue_tags: string[] } | null }[];
  const grades = rows.map((r) => (Array.isArray(r.grades) ? r.grades[0] : r.grades)).filter(Boolean) as { final_score: number | null; ai_score: number | null; max_score: number | null; issue_tags: string[] }[];

  if (rows.length && session.assignment_id) {
    const scores = grades.map((g) => Number(g.final_score ?? g.ai_score)).filter((n) => Number.isFinite(n));
    const groups = ((session.mistake_groups ?? []) as MistakeGroup[]).map((g) => ({
      label: g.label,
      count: grades.filter((gr) => gr.issue_tags?.some((t) => g.tags.includes(t))).length,
    }));
    await admin.from("session_stats").insert({
      assignment_id: session.assignment_id,
      submissions: rows.length,
      mean_score: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
      max_score: grades[0]?.max_score ?? null,
      issue_groups: groups,
    });
  }

  const { error } = await admin.from("submissions").delete().eq("session_id", sessionId);
  if (error) throw new Error(error.message);
  await admin
    .from("grading_sessions")
    .update({ status: "purged", purged_at: new Date().toISOString(), calibration: null, mistake_groups: session.mistake_groups })
    .eq("id", sessionId);
  return { deleted: rows.length };
}

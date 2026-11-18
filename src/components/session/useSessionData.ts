"use client";
import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Grade, GradingSession, RunResult, Submission } from "@/lib/types";

export interface Row extends Submission {
  results: RunResult[];
  grade: Grade | null;
}

export function useSessionData(sessionId: string) {
  const [session, setSession] = useState<GradingSession | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const sb = createClient();
    const [{ data: s, error: e1 }, { data: subs, error: e2 }] = await Promise.all([
      sb.from("grading_sessions").select("*").eq("id", sessionId).single(),
      sb.from("submissions").select("*, run_results(*), grades(*)").eq("session_id", sessionId),
    ]);
    if (e1 || e2) setError((e1 ?? e2)!.message);
    setSession(s as GradingSession);
    const list = (subs ?? []).map((r) => {
      const { run_results, grades, ...rest } = r as Submission & { run_results: RunResult[]; grades: Grade[] | Grade | null };
      const grade = Array.isArray(grades) ? (grades[0] ?? null) : grades;
      return { ...rest, results: run_results ?? [], grade: grade ? normalizeGrade(grade) : null } as Row;
    });
    list.sort((a, b) => labelNum(a.anon_label) - labelNum(b.anon_label));
    setRows(list);
    setLoading(false);
  }, [sessionId]);

  useEffect(() => {
    reload();
  }, [reload]);

  /** Patch one row locally (optimistic) */
  const patchRow = useCallback((id: string, patch: Partial<Row>) => {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }, []);

  return { session, setSession, rows, setRows, patchRow, loading, error, reload };
}

function labelNum(l: string) {
  return Number(l.replace(/\D+/g, "")) || 0;
}

function normalizeGrade(g: Grade): Grade {
  return {
    ...g,
    ai_score: g.ai_score === null ? null : Number(g.ai_score),
    max_score: g.max_score === null ? null : Number(g.max_score),
    final_score: g.final_score === null ? null : Number(g.final_score),
    confidence: g.confidence === null ? null : Number(g.confidence),
    cost_usd: Number(g.cost_usd ?? 0),
  };
}

"use client";
// Drives the pipeline from the browser: run tests in the Pyodide sandbox, send results to the
// server, then grade one submission per request (limited concurrency, retries with backoff).

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { getPool } from "@/lib/sandbox/pool";
import { runTests } from "@/lib/sandbox/runner";
import type { Assignment, GradingSession, MistakeGroup } from "@/lib/types";
import type { Row } from "./useSessionData";

export type Phase = "idle" | "running" | "calibrating" | "grading" | "grouping" | "done";

interface StepResponse {
  status: "done" | "continue" | "error";
  message?: string;
  retryable?: boolean;
}

const GRADE_CONCURRENCY = 5;
const RUN_CONCURRENCY = 2;

async function pLimit<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(n, queue.length) }, async () => {
      while (queue.length) await fn(queue.shift()!);
    }),
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function useGradingDriver(opts: {
  sessionId: string;
  assignment: Assignment;
  session: GradingSession | null;
  rows: Row[];
  loading: boolean;
  reload: () => Promise<void>;
  setSession: (s: GradingSession) => void;
}) {
  const { sessionId, assignment, session, rows, loading, reload, setSession } = opts;
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<"cap" | "no_key" | null>(null);
  const started = useRef(false);

  const setBusy = (id: string, on: boolean) =>
    setBusyIds((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  /** Grade one submission, following "continue" responses (retry / escalation). */
  const gradeOne = useCallback(async (id: string, extra: { forceEscalate?: boolean; reset?: boolean } = {}) => {
    setBusy(id, true);
    setErrors((e) => {
      const n = { ...e };
      delete n[id];
      return n;
    });
    let body: Record<string, unknown> = { submissionId: id, ...extra };
    let attempt = 0;
    try {
      for (let step = 0; step < 6; step++) {
        let res: StepResponse;
        try {
          const r = await fetch("/api/grade", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
          res = (await r.json()) as StepResponse;
        } catch {
          res = { status: "error", message: "Network error", retryable: true };
        }
        if (res.status === "done") {
          if (res.message === "cap" || res.message === "no_key") setNotice(res.message);
          return true;
        }
        if (res.status === "continue") {
          body = { submissionId: id }; // further steps follow the server's pending state
          continue;
        }
        if (res.retryable && attempt < 3) {
          await sleep(1000 * 2 ** attempt + Math.random() * 300);
          attempt++;
          step--;
          continue;
        }
        setErrors((e) => ({ ...e, [id]: res.message ?? "Grading failed." }));
        return false;
      }
      return true;
    } finally {
      setBusy(id, false);
    }
  }, []);

  const buildGroups = useCallback(async () => {
    setPhase("grouping");
    const r = await fetch(`/api/sessions/${sessionId}/groups`, { method: "POST" });
    const json = (await r.json().catch(() => ({}))) as { groups?: MistakeGroup[] };
    if (session && json.groups) setSession({ ...session, mistake_groups: json.groups, status: session.status === "grading" ? "reviewing" : session.status });
  }, [sessionId, session, setSession]);

  const runPipeline = useCallback(async (current: Row[]) => {
    const sb = createClient();
    // 1. Run tests for submissions that haven't been run.
    const toRun = current.filter((r) => r.results.length === 0);
    if (toRun.length) {
      setPhase("running");
      setProgress({ done: 0, total: toRun.length });
      const pool = getPool();
      let done = 0;
      await pLimit(toRun, RUN_CONCURRENCY, async (row) => {
        const entry = row.entry_file ?? Object.keys(row.files).sort()[0];
        const results = await runTests(pool, row.files, entry, assignment.tests);
        await sb.from("run_results").upsert(
          results.map((r) => ({ submission_id: row.id, ...r })),
          { onConflict: "submission_id,test_id" },
        );
        done++;
        setProgress({ done, total: toRun.length });
      });
      await reload();
    }

    // 2. "Grade 2 yourself first": pause until the TA has graded two examples.
    const { data: cal } = await sb.from("grading_sessions").select("calibration").eq("id", sessionId).single();
    const calibration = cal?.calibration as { requested?: boolean; examples?: unknown[] } | null;
    if (calibration?.requested && (calibration.examples?.length ?? 0) < 2) return "calibrate" as const;

    // 3. Grade anything without a finished grade.
    const { data: fresh } = await sb.from("submissions").select("id, grades(status)").eq("session_id", sessionId);
    const toGrade = (fresh ?? [])
      .filter((s) => {
        const g = Array.isArray(s.grades) ? s.grades[0] : s.grades;
        return !g || g.status === "pending";
      })
      .map((s) => s.id);
    if (toGrade.length) {
      setPhase("grading");
      let done = 0;
      setProgress({ done: 0, total: toGrade.length });
      await pLimit(toGrade, GRADE_CONCURRENCY, async (id) => {
        await gradeOne(id);
        done++;
        setProgress({ done, total: toGrade.length });
      });
      await reload();
    }
    return toGrade.length > 0 || toRun.length > 0;
  }, [assignment.tests, gradeOne, reload, sessionId]);

  const finish = useCallback(
    async (didWork: boolean | "calibrate") => {
      if (didWork === "calibrate") {
        await reload();
        setPhase("calibrating");
        return;
      }
      if (didWork || !session?.mistake_groups) await buildGroups();
      await reload();
      setPhase("done");
    },
    [buildGroups, reload, session?.mistake_groups],
  );

  useEffect(() => {
    if (loading || !session || started.current || rows.length === 0) return;
    started.current = true;
    (async () => finish(await runPipeline(rows)))();
  }, [loading, session, rows, runPipeline, finish]);

  /** After calibration is saved (or skipped), grade the rest. */
  const resume = useCallback(async () => {
    await finish(await runPipeline([]));
  }, [finish, runPipeline]);

  const retry = useCallback(async (id: string) => {
    await gradeOne(id, { reset: true });
    await reload();
  }, [gradeOne, reload]);

  const regradeStronger = useCallback(async (id: string) => {
    const ok = await gradeOne(id, { forceEscalate: true });
    await reload();
    return ok;
  }, [gradeOne, reload]);

  return { phase, progress, errors, busyIds, notice, retry, regradeStronger, resume, rebuildGroups: buildGroups };
}

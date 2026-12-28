"use client";
import { forwardRef, useMemo, useState } from "react";
import { effectivePoints } from "@/lib/grading/scoring";
import type { Tone } from "@/lib/grading/comments";
import { describeFailure } from "@/lib/grading/testReasons";
import type { Assignment, Deduction } from "@/lib/types";
import { Badge, Button, Spinner, inputClass } from "../ui";
import { approvalDrift, finalScore, setDeduction, studentComment, suggestion, updateGrade } from "./gradeOps";
import type { Row } from "./useSessionData";

/** Parse "main.py:12", "12", "L12-14" into {file, lines} */
function citedLines(d: Deduction, files: string[]): { file: string | null; lines: number[] } | null {
  if (d.evidence.type !== "line") return null;
  const m = d.evidence.ref.match(/(?:([\w.\-/]+\.py)\s*[:#]\s*)?L?(\d+)(?:\s*-\s*L?(\d+))?/i);
  if (!m) return null;
  const a = Number(m[2]);
  const b = m[3] ? Number(m[3]) : a;
  const lines = [];
  for (let i = a; i <= Math.min(b, a + 30); i++) lines.push(i);
  return { file: m[1] && files.includes(m[1]) ? m[1] : null, lines };
}

/** file -> line -> why it's highlighted (deduction reasons, crash messages) */
export type Highlights = Record<string, Map<number, string[]>>;

export function CodeView({ files, entry, highlights }: { files: Record<string, string>; entry: string | null; highlights: Highlights }) {
  const names = Object.keys(files).sort((a, b) => (a === entry ? -1 : b === entry ? 1 : a.localeCompare(b)));
  const [active, setActive] = useState(names[0]);
  const src = files[active] ?? "";
  const hl = highlights[active] ?? new Map<number, string[]>();
  return (
    <div className="overflow-hidden rounded-md border border-slate-200 bg-slate-950 text-slate-100">
      <div className="flex gap-1 border-b border-slate-800 bg-slate-900 px-2 pt-2">
        {names.map((n) => (
          <button
            key={n}
            onClick={() => setActive(n)}
            className={`rounded-t px-2.5 py-1 font-mono text-xs ${n === active ? "bg-slate-950 text-white" : "text-slate-400 hover:text-white"}`}
          >
            {n}
            {n === entry && <span className="ml-1 text-[10px] text-indigo-300">entry</span>}
            {(highlights[n]?.size ?? 0) > 0 && <span className="ml-1 text-amber-300">●</span>}
          </button>
        ))}
      </div>
      <pre className="max-h-[480px] overflow-auto py-2 font-mono text-[12.5px] leading-5">
        {src.split("\n").map((line, i) => (
          <div
            key={i}
            className={`flex ${hl.has(i + 1) ? "bg-amber-400/20" : ""}`}
            data-highlighted={hl.has(i + 1) || undefined}
            title={hl.get(i + 1)?.join("\n")}
          >
            <span className={`w-10 shrink-0 select-none pr-3 text-right ${hl.has(i + 1) ? "text-amber-300" : "text-slate-600"}`}>{i + 1}</span>
            <span className="whitespace-pre pr-4">{line || " "}</span>
            {/* Show why the line is highlighted once, on the first line of each cited range. */}
            {hl.has(i + 1) && !hl.has(i) && (
              <span className="ml-auto max-w-[45%] shrink-0 truncate pr-3 font-sans text-[11px] italic text-amber-300/90">
                ← {hl.get(i + 1)![0]}
              </span>
            )}
          </div>
        ))}
        {!src.trim() && <div className="px-4 text-slate-500">(empty file)</div>}
      </pre>
    </div>
  );
}

const StudentDetail = forwardRef<
  HTMLInputElement,
  {
    row: Row;
    assignment: Assignment;
    patchRow: (id: string, p: Partial<Row>) => void;
    onApprove: () => void;
    onRegrade: () => Promise<unknown>;
    regrading: boolean;
    error?: string;
    onRetry: () => void;
    onOverride?: (d: Deduction, change: { points?: number; removed?: boolean }) => void;
    nameForLabel?: (label: string) => string | undefined;
    tone?: Tone;
    onToneChange?: (t: Tone) => void;
  }
>(function StudentDetail({ row, assignment, patchRow, onApprove, onRegrade, regrading, error, onRetry, onOverride, nameForLabel, tone = "encouraging", onToneChange }, scoreRef) {
  const g = row.grade;
  const rubric = assignment.rubric_items;
  const files = Object.keys(row.files);

  const highlights = useMemo(() => {
    const h: Highlights = {};
    const add = (file: string | null, lines: number[], why: string) => {
      const f = file ?? row.entry_file ?? files[0];
      h[f] ??= new Map();
      for (const l of lines) {
        const list = h[f].get(l) ?? [];
        if (!list.includes(why)) list.push(why);
        h[f].set(l, list);
      }
    };
    for (const d of g?.deductions ?? []) {
      if (d.removed) continue;
      const c = citedLines(d, files);
      if (c) add(c.file, c.lines, d.override_reason ?? d.reason_ta);
    }
    for (const r of row.results) {
      if (r.exception?.line) add(r.exception.file ?? null, [r.exception.line], `${r.exception.type}: ${r.exception.message}`);
    }
    return h;
  }, [g?.deductions, row.results, row.entry_file, files]);

  const sugg = suggestion(rubric, g);
  const fin = finalScore(rubric, g);
  const max = g?.max_score ?? rubric.reduce((s, r) => s + r.points, 0);

  const upd = (patch: Parameters<typeof updateGrade>[1]) => updateGrade(row, patch, patchRow);
  // Warn when an approved grade's deductions change: the approved score doesn't follow automatically.
  const [driftState, setDrift] = useState<{ rowId: string; approvedScore: number | null; newSuggestion: number } | null>(null);
  const drift = driftState?.rowId === row.id && g?.approved ? driftState : null;
  const changeDeduction = (d: Deduction, patch: Partial<Deduction>) => {
    const deductions = setDeduction(g!.deductions, d.id, patch);
    const moved = approvalDrift(rubric, g, deductions);
    if (moved) setDrift({ rowId: row.id, ...moved });
    else if (drift) setDrift(null);
    upd({ deductions });
  };

  return (
    <div className="grid gap-4 bg-slate-50 p-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]" data-testid="student-detail">
      <div className="space-y-3">
        <CodeView files={row.files} entry={row.entry_file} highlights={highlights} />
        <div>
          <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Run results</h4>
          <div className="space-y-1.5">
            {assignment.tests.map((t) => {
              const r = row.results.find((x) => x.test_id === t.id);
              if (!r) return null;
              return (
                <details key={t.id} className="rounded border border-slate-200 bg-white text-sm" open={!r.passed}>
                  <summary className="flex cursor-pointer items-center gap-2 px-3 py-1.5">
                    <span className={r.passed ? "text-emerald-600" : "text-red-600"}>{r.passed ? "✓" : "✗"}</span>
                    <span className="font-medium">{t.name}</span>
                    {r.timed_out && <Badge color="red">timed out</Badge>}
                    {r.exception && !r.timed_out && <Badge color="red">{r.exception.type}{r.exception.line ? ` · line ${r.exception.line}` : ""}</Badge>}
                    <span className="ml-auto text-xs text-slate-400">{r.duration_ms} ms</span>
                  </summary>
                  {!r.passed && (
                    <p className="border-t border-slate-100 bg-red-50/50 px-3 py-1.5 text-xs text-red-800" data-testid="failure-summary">
                      {describeFailure(t, r).replace(/^Test '.*?' failed: /, "")}
                    </p>
                  )}
                  <div className="grid gap-2 border-t border-slate-100 px-3 py-2 text-xs md:grid-cols-2">
                    <div>
                      <div className="font-medium text-slate-500">Input</div>
                      <pre className="whitespace-pre-wrap font-mono">{t.stdin_inputs.join("\n") || "(none)"}</pre>
                      <div className="mt-1 font-medium text-slate-500">Expected ({t.match.replace("_", " ")})</div>
                      <pre className="whitespace-pre-wrap font-mono">{t.expected}</pre>
                    </div>
                    <div>
                      <div className="font-medium text-slate-500">Actual output</div>
                      <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-slate-50 p-1 font-mono">{r.stdout || "(nothing)"}</pre>
                      {r.exception && <pre className="mt-1 whitespace-pre-wrap font-mono text-red-700">{r.exception.type}: {r.exception.message}</pre>}
                      {r.note && <p className="mt-1 text-amber-700">{r.note}</p>}
                    </div>
                  </div>
                </details>
              );
            })}
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {error && (
          <div className="flex items-center justify-between rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            <span>Grading failed: {error}</span>
            <Button size="sm" onClick={onRetry}>Retry</Button>
          </div>
        )}
        {g?.flags?.length ? (
          <div className="space-y-1">
            {g.flags.map((f, i) => (
              <p key={i} className={`rounded px-2 py-1 text-xs ${f.type === "similar" ? "bg-slate-200 text-slate-700" : "bg-amber-50 text-amber-800"}`}>
                {f.type === "similar" ? "🔒 Private note (only you see this): " : "⚠ "}
                {f.type === "similar"
                  ? f.message.replace(/\((Student \d+)\)/, (m, l) => (nameForLabel?.(l) ? `(${l} — ${nameForLabel(l)})` : m))
                  : f.message}
              </p>
            ))}
          </div>
        ) : null}

        <div>
          <div className="mb-1 flex items-center justify-between">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Suggested deductions</h4>
            <span className="text-xs text-slate-400">
              {g?.grading_mode === "escalated" ? "regraded by stronger model" : g?.grading_mode === "tests_only" ? "from tests only" : g?.grading_mode === "deterministic" ? "all tests passed" : g?.model_used ?? ""}
              {g?.confidence != null && ` · confidence ${Math.round(Number(g.confidence) * 100)}%`}
            </span>
          </div>
          {!g?.deductions.length && <p className="rounded bg-white px-3 py-2 text-sm text-slate-500">No deductions.</p>}
          <ul className="space-y-1.5">
            {g?.deductions.map((d) => {
              const item = rubric.find((r) => r.id === d.rubric_item_id);
              const pts = effectivePoints(d);
              return (
                <li key={d.id} className={`rounded border bg-white px-3 py-2 text-sm ${d.removed ? "border-dashed border-slate-200 opacity-60" : "border-slate-200"}`} data-testid="deduction">
                  <div className="flex items-start gap-2">
                    <Badge color={d.severity === "minor" ? "slate" : "red"}>{d.severity === "minor" ? "minor" : "implementation"}</Badge>
                    <div className="flex-1">
                      <div className={d.removed ? "line-through" : ""}>{d.override_reason ?? d.reason_ta}</div>
                      <div className="text-xs text-slate-500">
                        {item?.description} · evidence: {d.evidence.type} <code>{d.evidence.ref}</code>
                      </div>
                      <div className="mt-0.5 text-xs italic text-slate-500">Hint for student: {d.hint_student}</div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="flex items-center gap-1 text-xs">
                        −
                        <input
                          type="number"
                          step={0.5}
                          min={0}
                          className="w-14 rounded border border-slate-300 px-1 py-0.5 text-right"
                          value={d.override_points ?? d.points}
                          onChange={(e) => changeDeduction(d, { override_points: e.target.value === "" ? null : Number(e.target.value) })}
                          onBlur={(e) => {
                            const v = Number(e.target.value);
                            if (e.target.value !== "" && v !== d.points) onOverride?.(d, { points: v });
                          }}
                          aria-label="Deduction points"
                        />
                      </span>
                      {d.severity === "minor" && (
                        <label className="flex items-center gap-1 text-xs">
                          <input type="checkbox" checked={!!d.applied} onChange={(e) => changeDeduction(d, { applied: e.target.checked })} /> deduct
                        </label>
                      )}
                      <button
                        className="text-xs text-slate-500 hover:text-slate-900"
                        onClick={() => {
                          changeDeduction(d, { removed: !d.removed });
                          if (!d.removed) onOverride?.(d, { removed: true });
                        }}
                      >
                        {d.removed ? "restore" : "remove"}
                      </button>
                    </div>
                  </div>
                  {pts === 0 && d.severity === "minor" && !d.removed && <div className="mt-1 text-[11px] text-slate-400">Not subtracted unless you tick “deduct”.</div>}
                </li>
              );
            })}
          </ul>
        </div>

        {drift && (
          <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="status" data-testid="approval-drift">
            <p>
              <b>⚠ Already approved at {drift.approvedScore ?? "—"}/{max}.</b> With this change the suggested score is{" "}
              <b>{drift.newSuggestion}</b>, but the approved score hasn&apos;t changed.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="primary" onClick={() => { upd({ final_score: drift.newSuggestion, approved_at: new Date().toISOString() }); setDrift(null); }} data-testid="drift-use-new">
                Approve {drift.newSuggestion} instead
              </Button>
              <Button size="sm" onClick={() => { upd({ approved: false, approved_at: null }); setDrift(null); }}>Unapprove to review</Button>
              <Button size="sm" variant="ghost" onClick={() => setDrift(null)}>Keep {drift.approvedScore ?? "—"}</Button>
            </div>
          </div>
        )}

        <div className="grid gap-3 rounded border border-slate-200 bg-white p-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Final score</span>
            <div className="mt-1 flex items-center gap-2">
              <input
                ref={scoreRef}
                type="number"
                step={0.5}
                min={0}
                max={max ?? undefined}
                className={`${inputClass.replace("w-full", "")} w-24`}
                value={fin ?? ""}
                onChange={(e) => upd({ final_score: e.target.value === "" ? null : Number(e.target.value) })}
                data-testid="final-score"
              />
              <span className="shrink-0 text-slate-500">/ {max}</span>
            </div>
            {fin !== null && max !== null && (fin > max || fin < 0) && (
              <span className="mt-1 block text-xs font-medium text-red-700">
                {fin > max ? `Above the maximum (${max}).` : "Can't be negative."}
              </span>
            )}
            <span className="mt-1 block text-xs text-slate-500">
              Suggested {sugg ?? "—"}
              {g?.final_score != null && g.final_score !== sugg && (
                <button className="ml-2 text-indigo-600 hover:underline" onClick={() => upd({ final_score: null })}>use suggestion</button>
              )}
            </span>
          </label>
          <label className="block text-sm">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Private TA note</span>
            <textarea
              key={`ta-${row.id}`}
              className={`${inputClass} mt-1 min-h-16`}
              defaultValue={g?.ta_comment ?? ""}
              onBlur={(e) => e.target.value !== (g?.ta_comment ?? "") && upd({ ta_comment: e.target.value })}
            />
          </label>
          <div className="block text-sm sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Comment for student</span>
              <span className="flex items-center gap-2 text-xs">
                {g?.student_comment != null && (
                  <button className="text-indigo-600 hover:underline" onClick={() => upd({ student_comment: null })}>reset to suggested</button>
                )}
                <span className="inline-flex overflow-hidden rounded border border-slate-300" role="group" aria-label="Comment tone">
                  {(["encouraging", "brief"] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => onToneChange?.(t)}
                      className={`px-2 py-0.5 ${tone === t ? "bg-indigo-600 text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}
                      title="Tone of suggested comments for the whole class"
                    >
                      {t}
                    </button>
                  ))}
                </span>
              </span>
            </div>
            <textarea
              key={`sc-${row.id}-${g?.student_comment === null ? studentComment(g, tone) : "edited"}`}
              className={`${inputClass} mt-1 min-h-20`}
              defaultValue={studentComment(g, tone)}
              onBlur={(e) => e.target.value !== studentComment(g, tone) && upd({ student_comment: e.target.value })}
              data-testid="student-comment"
              aria-label="Comment for student"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            onClick={onApprove}
            disabled={!g || g.status !== "done" || fin === null || fin < 0 || (max !== null && fin > max)}
            data-testid="approve"
          >
            {g?.approved ? "Approved ✓ — next" : "Approve"} <kbd className="ml-1">a</kbd>
          </Button>
          {g?.approved && <Button onClick={() => upd({ approved: false, approved_at: null })}>Unapprove</Button>}
          <Button variant="ghost" onClick={onRegrade} disabled={regrading || !g}>
            {regrading ? <Spinner /> : null} Re-grade with stronger model
          </Button>
        </div>
      </div>
    </div>
  );
});

export default StudentDetail;

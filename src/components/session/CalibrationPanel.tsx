"use client";
import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Assignment, CalibrationExample } from "@/lib/types";
import { Banner, Button, Card, Spinner, inputClass } from "../ui";
import { CodeView } from "./StudentDetail";
import type { Row } from "./useSessionData";

/** Pick two contrasting submissions: ones with failing tests first, with different failure patterns. */
export function pickCalibration(rows: Row[], count = 2): Row[] {
  const pattern = (r: Row) => r.results.filter((x) => !x.passed).map((x) => x.test_id).sort().join(",");
  const failing = rows.filter((r) => r.results.some((x) => !x.passed) && !r.results.some((x) => x.timed_out));
  const picked: Row[] = [];
  for (const r of failing) {
    if (picked.length >= count) break;
    if (!picked.some((p) => pattern(p) === pattern(r))) picked.push(r);
  }
  for (const r of rows) {
    if (picked.length >= count) break;
    if (!picked.includes(r)) picked.push(r);
  }
  return picked;
}

function initialScores(row: Row, assignment: Assignment): Record<string, number> {
  // Start from what the tests say; the TA adjusts.
  return Object.fromEntries(
    assignment.rubric_items.map((item) => {
      const linked = row.results.filter((r) => item.linked_test_ids.includes(r.test_id));
      const ok = linked.length === 0 || linked.every((r) => r.passed);
      return [item.id, ok ? item.points : 0];
    }),
  );
}

export default function CalibrationPanel({
  sessionId,
  assignment,
  rows,
  onDone,
}: {
  sessionId: string;
  assignment: Assignment;
  rows: Row[];
  onDone: () => void;
}) {
  const [picked, setPicked] = useState(() => pickCalibration(rows));
  const [scores, setScores] = useState<Record<string, Record<string, number>>>(() =>
    Object.fromEntries(picked.map((r) => [r.id, initialScores(r, assignment)])),
  );
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [comments, setComments] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const max = useMemo(() => assignment.rubric_items.reduce((s, r) => s + r.points, 0), [assignment]);

  function swap(i: number) {
    const others = rows.filter((r) => !picked.includes(r));
    if (!others.length) return;
    const next = others[Math.floor(Math.random() * others.length)];
    setPicked((p) => p.map((x, j) => (j === i ? next : x)));
    setScores((s) => ({ ...s, [next.id]: s[next.id] ?? initialScores(next, assignment) }));
  }

  async function save(skip: boolean) {
    setBusy(true);
    const examples: CalibrationExample[] = skip
      ? []
      : picked.map((r) => ({
          submission_id: r.id,
          anon_label: r.anon_label,
          items: assignment.rubric_items.map((item) => ({
            rubric_item_id: item.id,
            points_awarded: Math.min(item.points, Math.max(0, Number(scores[r.id]?.[item.id] ?? 0))),
            ...(notes[`${r.id}:${item.id}`] ? { note: notes[`${r.id}:${item.id}`] } : {}),
          })),
          ...(comments[r.id] ? { comment: comments[r.id] } : {}),
        }));
    const { error } = await createClient()
      .from("grading_sessions")
      .update({ calibration: skip ? null : { requested: true, examples } })
      .eq("id", sessionId);
    setBusy(false);
    if (error) return alert(error.message);
    onDone();
  }

  return (
    <div className="space-y-4" data-testid="calibration">
      <Banner tone="info">
        <b>Grade 2 yourself first.</b> Score these two submissions by hand. The AI sees your scores (and the code you graded,
        anonymized) as examples, so it matches your strictness for the rest of the class. Tests already ran — results are below.
      </Banner>
      {picked.map((row, i) => {
        const total = Object.values(scores[row.id] ?? {}).reduce((a, b) => a + (Number(b) || 0), 0);
        return (
          <Card key={row.id} className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="font-medium">
                  {row.student_name} <span className="text-sm font-normal text-slate-500">({row.anon_label})</span>
                </h3>
                <Button size="sm" variant="ghost" onClick={() => swap(i)}>Pick another</Button>
              </div>
              <CodeView files={row.files} entry={row.entry_file} highlights={{}} />
              <ul className="space-y-0.5 text-sm">
                {assignment.tests.map((t) => {
                  const r = row.results.find((x) => x.test_id === t.id);
                  return (
                    <li key={t.id} className={r?.passed ? "text-emerald-700" : "text-red-700"}>
                      {r?.passed ? "✓" : "✗"} {t.name}
                      {r && !r.passed && (
                        <span className="text-xs text-slate-500">
                          {" "}— {r.timed_out ? "timed out" : r.exception ? `${r.exception.type} (line ${r.exception.line ?? "?"})` : "wrong output"}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="space-y-2">
              {assignment.rubric_items.map((item) => (
                <div key={item.id} className="rounded border border-slate-200 p-2 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span>{item.description}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      <input
                        type="number"
                        min={0}
                        max={item.points}
                        step={0.5}
                        className="w-16 rounded border border-slate-300 px-1.5 py-0.5 text-right"
                        value={scores[row.id]?.[item.id] ?? 0}
                        onChange={(e) => setScores((s) => ({ ...s, [row.id]: { ...s[row.id], [item.id]: Number(e.target.value) } }))}
                        aria-label={`${row.anon_label} ${item.description}`}
                      />
                      <span className="text-slate-500">/ {item.points}</span>
                    </span>
                  </div>
                  <input
                    className="mt-1 w-full rounded border border-slate-200 px-2 py-0.5 text-xs"
                    placeholder="Why? (optional)"
                    value={notes[`${row.id}:${item.id}`] ?? ""}
                    onChange={(e) => setNotes((n) => ({ ...n, [`${row.id}:${item.id}`]: e.target.value }))}
                  />
                </div>
              ))}
              <textarea
                className={`${inputClass} min-h-16`}
                placeholder="Comment for this student (optional)"
                value={comments[row.id] ?? ""}
                onChange={(e) => setComments((c) => ({ ...c, [row.id]: e.target.value }))}
              />
              <p className="text-right text-sm font-medium">Total: {total} / {max}</p>
            </div>
          </Card>
        );
      })}
      <div className="flex justify-end gap-2">
        <Button onClick={() => save(true)} disabled={busy}>Skip — let the AI grade</Button>
        <Button variant="primary" onClick={() => save(false)} disabled={busy} data-testid="save-calibration">
          {busy ? <Spinner /> : null} Save and grade the rest
        </Button>
      </div>
    </div>
  );
}

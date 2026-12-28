"use client";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatUsd } from "@/config/pricing";
import type { Assignment, Deduction, GradingSession, QueueColor } from "@/lib/types";
import { Badge, Banner, Button, Card, Spinner } from "../ui";
import MistakeGroups from "./MistakeGroups";
import RuleOffer, { type RuleOfferState } from "./RuleOffer";
import StudentDetail from "./StudentDetail";
import { approvalDrift, finalScore, retryFailedSaves, saveGrade, suggestion } from "./gradeOps";
import SaveIndicator from "./SaveIndicator";
import { rowReason, urgencyRank } from "@/lib/grading/triage";
import type { useGradingDriver } from "./useGradingDriver";
import type { Row } from "./useSessionData";

// Each queue has a label and an icon, not just a color, so it reads without color vision.
const COLOR: Record<QueueColor, { dot: string; label: string; icon: string; pill: string }> = {
  green: { dot: "bg-emerald-500", label: "Looks good", icon: "✓", pill: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  yellow: { dot: "bg-amber-400", label: "Check", icon: "?", pill: "bg-amber-50 text-amber-900 ring-amber-200" },
  red: { dot: "bg-red-500", label: "Needs you", icon: "!", pill: "bg-red-50 text-red-800 ring-red-200" },
};

function QueuePill({ color }: { color: QueueColor }) {
  const c = COLOR[color];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${c.pill}`}>
      <span className={`inline-flex h-3.5 w-3.5 items-center justify-center rounded-full text-[9px] font-bold text-white ${c.dot}`} aria-hidden>
        {c.icon}
      </span>
      {c.label}
    </span>
  );
}

export default function ReviewScreen({
  assignment,
  session,
  rows,
  patchRow,
  setRows,
  driver,
  usage,
  extraPanels,
  onToneChange,
}: {
  assignment: Assignment;
  session: GradingSession;
  rows: Row[];
  patchRow: (id: string, p: Partial<Row>) => void;
  setRows: (fn: (rows: Row[]) => Row[]) => void;
  driver: ReturnType<typeof useGradingDriver>;
  usage: { cap: number; used: number; capReached: boolean; aiConfigured: boolean } | null;
  extraPanels?: React.ReactNode;
  onToneChange?: (t: "encouraging" | "brief") => void;
}) {
  const [view, setView] = useState<"groups" | "students">("groups");
  const [selected, setSelected] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [filter, setFilter] = useState<QueueColor | "all" | "unapproved">("all");
  const [order, setOrder] = useState<"urgent" | "label">("urgent");
  const [regrading, setRegrading] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const scoreRef = useRef<HTMLInputElement>(null);
  const [ruleOffer, setRuleOffer] = useState<(RuleOfferState & { sourceRowId?: string }) | null>(null);
  const nameForLabel = useCallback((label: string) => rows.find((r) => r.anon_label === label)?.student_name, [rows]);

  const labelForTag = useCallback(
    (tag: string | undefined, fallback: string) =>
      (tag && session.mistake_groups?.find((g) => g.tags.includes(tag))?.label) || fallback,
    [session.mistake_groups],
  );

  /** TA changed or removed a deduction on one student: offer to apply it to similar ones / save a rule. */
  const offerFromDeduction = useCallback(
    (row: Row, d: Deduction, change: { points?: number; removed?: boolean }) => {
      const similar = rows.filter(
        (r) => r.id !== row.id && r.grade?.deductions.some((x) => x.issue_tag && x.issue_tag === d.issue_tag && !x.removed),
      );
      setRuleOffer({
        tag: d.issue_tag,
        label: labelForTag(d.issue_tag, d.issue_tag ?? d.reason_ta),
        rubricItemId: d.rubric_item_id,
        change,
        similarCount: similar.length,
        sourceRowId: row.id,
      });
    },
    [rows, labelForTag],
  );

  async function applyOfferToAll() {
    if (!ruleOffer?.tag) return;
    const { tag, change, sourceRowId } = ruleOffer;
    const updates: { id: string; deductions: Deduction[] }[] = [];
    const drifted: string[] = [];
    for (const r of rows) {
      if (r.id === sourceRowId || !r.grade) continue;
      if (!r.grade.deductions.some((x) => x.issue_tag === tag)) continue;
      const deductions = r.grade.deductions.map((x) =>
        x.issue_tag === tag ? { ...x, ...(change.removed ? { removed: true } : { override_points: change.points, removed: false }) } : x,
      );
      if (approvalDrift(rubric, r.grade, deductions)) drifted.push(r.student_name ?? r.anon_label);
      await saveGrade(r.grade.id, { deductions });
      updates.push({ id: r.id, deductions });
    }
    patchRows(updates);
    // Approved scores don't follow deduction changes; say which ones are now out of step.
    if (drifted.length) {
      return `${drifted.length} of them ${drifted.length === 1 ? "was" : "were"} already approved and kept the old score: ${drifted.join(", ")}. Open ${drifted.length === 1 ? "it" : "them"} to update.`;
    }
  }
  const rubric = assignment.rubric_items;

  const working = driver.phase === "running" || driver.phase === "grading" || driver.phase === "grouping";
  const visible = useMemo(() => {
    const list = rows.filter((r) =>
      filter === "all" ? true : filter === "unapproved" ? !r.grade?.approved : r.grade?.queue_color === filter,
    );
    // stable sort: needs-you-first keeps the anonymous order within each bucket
    return order === "urgent" ? [...list].sort((a, b) => urgencyRank(a.grade) - urgencyRank(b.grade)) : list;
  }, [rows, filter, order]);
  const counts = useMemo(() => {
    const c = { green: 0, yellow: 0, red: 0, approved: 0, graded: 0 };
    rows.forEach((r) => {
      if (r.grade?.queue_color) c[r.grade.queue_color]++;
      if (r.grade?.approved) c.approved++;
      if (r.grade?.status === "done") c.graded++;
    });
    return c;
  }, [rows]);
  const cost = rows.reduce((s, r) => s + Number(r.grade?.cost_usd ?? 0), 0) + Number(session.session_cost_usd ?? 0);
  const testsOnly = rows.some((r) => r.grade?.grading_mode === "tests_only") || driver.notice !== null;

  const open = useCallback((id: string) => {
    setView("students");
    setFilter("all");
    setSelected(id);
    setExpanded(id);
    setTimeout(() => document.getElementById(`row-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 50);
  }, []);

  const approve = useCallback(
    async (row: Row) => {
      if (!row.grade || row.grade.status !== "done") return;
      const score = finalScore(rubric, row.grade);
      const max = row.grade.max_score;
      if (score === null || score < 0 || (max !== null && score > max)) return; // the detail panel explains why
      const patch = { approved: true, approved_at: new Date().toISOString(), final_score: score };
      patchRow(row.id, { grade: { ...row.grade, ...patch } });
      // Optimistic: move on right away; the save queue keeps writes in order and the indicator
      // offers Retry if this one fails.
      void saveGrade(row.grade.id, patch).catch(() => {});
      // open the next unapproved student
      const idx = visible.findIndex((r) => r.id === row.id);
      const next = [...visible.slice(idx + 1), ...visible.slice(0, idx)].find((r) => !r.grade?.approved && r.id !== row.id);
      if (next) open(next.id);
      else setExpanded(null);
    },
    [rubric, patchRow, visible, open],
  );

  async function approveAllGreen() {
    const greens = rows.filter((r) => r.grade?.queue_color === "green" && !r.grade.approved && r.grade.status === "done");
    if (!greens.length) return;
    setBulkBusy(true);
    const at = new Date().toISOString();
    try {
      await Promise.all(
        greens.map(async (r) => {
          const patch = { approved: true, approved_at: at, final_score: finalScore(rubric, r.grade) };
          await saveGrade(r.grade!.id, patch);
          patchRow(r.id, { grade: { ...r.grade!, ...patch } });
        }),
      );
    } catch {
      // shown by the save indicator, with Retry
    } finally {
      setBulkBusy(false);
    }
  }

  // Keyboard shortcuts: see SHORTCUTS (shown with ?).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) {
        if (e.key === "Escape") (t as HTMLInputElement).blur();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "?") {
        e.preventDefault();
        setShowKeys((x) => !x);
        return;
      }
      if (e.key === "Escape") {
        if (showKeys) setShowKeys(false);
        else if (expanded) setExpanded(null);
        return;
      }
      if (e.key === "r") {
        // retry: the selected student's failed grading, and any edits that didn't save
        e.preventDefault();
        retryFailedSaves();
        const row = rows.find((x) => x.id === selected);
        if (row && !driver.busyIds.has(row.id) && (driver.errors[row.id] || row.grade?.status === "error")) driver.retry(row.id);
        return;
      }
      const idx = visible.findIndex((r) => r.id === selected);
      if (e.key === "j" || e.key === "k") {
        e.preventDefault();
        if (view !== "students") setView("students");
        const nextIdx = e.key === "j" ? Math.min(visible.length - 1, idx + 1) : Math.max(0, idx - 1);
        const next = visible[nextIdx === -1 ? 0 : nextIdx];
        if (next) {
          setSelected(next.id);
          if (expanded) setExpanded(next.id);
          document.getElementById(`row-${next.id}`)?.scrollIntoView({ block: "nearest" });
        }
      } else if (e.key === "a" && selected) {
        e.preventDefault();
        const row = rows.find((r) => r.id === selected);
        if (row) approve(row);
      } else if (e.key === "e" && selected) {
        e.preventDefault();
        setView("students");
        setExpanded(selected);
        setTimeout(() => scoreRef.current?.focus(), 30);
      } else if (e.key === "Enter" && selected) {
        setExpanded((x) => (x === selected ? null : selected));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, selected, expanded, view, rows, approve, showKeys, driver]);

  function patchRows(updates: { id: string; deductions: Deduction[] }[]) {
    setRows((rs) => rs.map((r) => {
      const u = updates.find((x) => x.id === r.id);
      return u && r.grade ? { ...r, grade: { ...r.grade, deductions: u.deductions } } : r;
    }));
  }

  return (
    <div className="space-y-4">
      {showKeys && <ShortcutsOverlay onClose={() => setShowKeys(false)} />}
      {ruleOffer && (
        <RuleOffer
          key={`${ruleOffer.label}-${JSON.stringify(ruleOffer.change)}`}
          offer={ruleOffer}
          assignmentId={assignment.id}
          onApplyAll={ruleOffer.tag ? applyOfferToAll : undefined}
          onClose={() => setRuleOffer(null)}
        />
      )}

      {working && (
        <Card className="flex items-center gap-3 p-4" >
          <Spinner className="text-indigo-600" />
          <div className="flex-1">
            <div className="text-sm font-medium" data-testid="progress">
              {driver.phase === "running" && `Running ${Math.min(driver.progress.done + 1, driver.progress.total)} of ${driver.progress.total}`}
              {driver.phase === "grading" && `Grading ${driver.progress.done} of ${driver.progress.total}`}
              {driver.phase === "grouping" && "Grouping similar mistakes…"}
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded bg-slate-100">
              <div className="h-full bg-indigo-500 transition-all" style={{ width: `${driver.progress.total ? (driver.progress.done / driver.progress.total) * 100 : 0}%` }} />
            </div>
            {driver.phase === "running" && driver.progress.done === 0 && (
              <p className="mt-1 text-xs text-slate-500">Starting Python in your browser — the first run takes a few seconds.</p>
            )}
          </div>
        </Card>
      )}

      {testsOnly && (
        <Banner tone="warn">
          <b>Tests-only mode.</b>{" "}
          {usage?.capReached || driver.notice === "cap"
            ? `You've used this month's ${usage?.cap ?? ""} AI-graded submissions, so the rest were graded from test results alone. Nothing already graded is lost — ask an admin to raise your limit if you need more.`
            : "AI grading isn't available on this server, so submissions were graded from test results alone."}{" "}
          Test-linked items are scored from pass/fail; score the other items yourself. Everything else works the same.
        </Banner>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          {(["green", "yellow", "red"] as const).map((c) => (
            <button key={c} onClick={() => { setFilter(filter === c ? "all" : c); setView("students"); }} className={`flex items-center gap-1.5 whitespace-nowrap rounded px-2 py-1 ${filter === c ? "bg-slate-200" : "hover:bg-slate-100"}`}>
              <span className={`inline-flex h-3.5 w-3.5 items-center justify-center rounded-full text-[9px] font-bold text-white ${COLOR[c].dot}`} aria-hidden>
                {COLOR[c].icon}
              </span>
              {counts[c]} {COLOR[c].label.toLowerCase()}
            </button>
          ))}
          <span className="whitespace-nowrap text-slate-500">· {counts.approved}/{rows.length} approved</span>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <SaveIndicator />
          {!working && cost > 0 && (
            <span className="text-sm text-slate-500" data-testid="class-cost">This class cost about {formatUsd(cost)}</span>
          )}
          <Button onClick={approveAllGreen} disabled={bulkBusy || working || !rows.some((r) => r.grade?.queue_color === "green" && !r.grade.approved)} data-testid="approve-green">
            {bulkBusy ? <Spinner /> : null} Approve all green
          </Button>
          <Link href={`/sessions/${session.id}/export`} className="rounded-md bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-700" data-testid="go-export">
            Export →
          </Link>
        </div>
      </div>

      {!working && rows.length > 0 && counts.approved === rows.length && (
        <Banner tone="success">
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span><b>All {rows.length} approved.</b> Export the grades when you&apos;re ready.</span>
            <Link href={`/sessions/${session.id}/export`} className="font-medium text-emerald-900 underline">Go to export →</Link>
          </span>
        </Banner>
      )}

      {extraPanels}

      <div className="flex items-center gap-1 border-b border-slate-200">
        {(["groups", "students"] as const).map((v) => (
          <button
            key={v}
            onClick={() => setView(v)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${view === v ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}
          >
            {v === "groups" ? "Mistake groups" : `Students (${rows.length})`}
          </button>
        ))}
        <button
          className="ml-auto hidden text-xs text-slate-400 hover:text-slate-700 sm:inline"
          onClick={() => setShowKeys(true)}
          data-testid="shortcuts-hint"
        >
          <kbd>j</kbd>/<kbd>k</kbd> move · <kbd>a</kbd> approve · <kbd>?</kbd> all shortcuts
        </button>
      </div>

      {view === "groups" ? (
        <MistakeGroups
          groups={session.mistake_groups}
          rows={rows}
          assignment={assignment}
          patchRows={patchRows}
          onOpenStudent={open}
          onSaveRule={(v, change) =>
            setRuleOffer({ tag: undefined, label: v.group.label, rubricItemId: v.itemId ?? "", change, similarCount: 0 })
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2 text-xs">
            {(["all", "unapproved"] as const).map((f) => (
              <button key={f} onClick={() => setFilter(f)} className={`rounded px-2 py-0.5 ${filter === f ? "bg-slate-200" : "hover:bg-slate-100"}`}>{f}</button>
            ))}
            {filter !== "all" && filter !== "unapproved" && (
              <button onClick={() => setFilter("all")} className="rounded bg-slate-200 px-2 py-0.5">
                {COLOR[filter].label.toLowerCase()} only ✕
              </button>
            )}
            <label className="ml-auto flex items-center gap-1 text-slate-500">
              Order
              <select className="rounded border border-slate-200 px-1 py-0.5" value={order} onChange={(e) => setOrder(e.target.value as "urgent" | "label")} aria-label="Order students">
                <option value="urgent">needs you first</option>
                <option value="label">Student 1, 2, 3…</option>
              </select>
            </label>
          </div>
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Student</th>
                <th className="hidden px-3 py-2 sm:table-cell">Tests</th>
                <th className="hidden px-3 py-2 text-right sm:table-cell">Suggested</th>
                <th className="px-3 py-2 text-right">Final</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => {
                const g = r.grade;
                const passed = r.results.filter((x) => x.passed).length;
                const busy = driver.busyIds.has(r.id);
                const err = driver.errors[r.id] ?? (g?.status === "error" ? g.error ?? "Grading failed" : undefined);
                return (
                  <Fragment key={r.id}>
                    <tr
                      id={`row-${r.id}`}
                      onClick={() => { setSelected(r.id); setExpanded(expanded === r.id ? null : r.id); }}
                      className={`cursor-pointer border-t border-slate-100 ${selected === r.id ? "bg-indigo-50" : "hover:bg-slate-50"}`}
                      data-testid="student-row"
                    >
                      <td className="px-3 py-2">
                        <div className="font-medium">
                          {r.student_name}
                          <span className="ml-1.5 text-xs font-normal text-slate-400">{r.anon_label}</span>
                          {r.is_late && <span className="ml-1.5 rounded bg-orange-100 px-1 text-[10px] font-semibold text-orange-700">LATE</span>}
                        </div>
                        <div className="text-xs text-slate-500" data-testid="row-reason">{rowReason(r.results, g, session.mistake_groups ?? [])}</div>
                      </td>
                      <td className="hidden px-3 py-2 text-slate-600 sm:table-cell">{r.results.length ? `${passed}/${r.results.length}` : "—"}</td>
                      <td className="hidden px-3 py-2 text-right text-slate-600 sm:table-cell">{suggestion(rubric, g) ?? "—"}</td>
                      <td className="px-3 py-2 text-right font-medium">{g?.status === "done" ? `${finalScore(rubric, g)} / ${g.max_score}` : "—"}</td>
                      <td className="px-3 py-2">
                        {busy ? <Spinner className="text-slate-400" /> : err ? (
                          <span className="flex items-center gap-2">
                            <Badge color="red">error</Badge>
                            <Button size="sm" onClick={(e) => { e.stopPropagation(); driver.retry(r.id); }}>Retry</Button>
                          </span>
                        ) : g?.approved ? (
                          <Badge color="green">✓ approved</Badge>
                        ) : g?.status === "done" && g.queue_color ? (
                          <QueuePill color={g.queue_color} />
                        ) : (
                          <span className="text-xs text-slate-400">waiting</span>
                        )}
                      </td>
                    </tr>
                    {expanded === r.id && (
                      <tr>
                        <td colSpan={5} className="border-t border-slate-100 p-0">
                          <StudentDetail
                            ref={scoreRef}
                            row={r}
                            assignment={assignment}
                            patchRow={patchRow}
                            onApprove={() => approve(r)}
                            regrading={regrading === r.id || busy}
                            onRegrade={async () => { setRegrading(r.id); await driver.regradeStronger(r.id); setRegrading(null); }}
                            error={err}
                            onRetry={() => driver.retry(r.id)}
                            onOverride={(d, change) => offerFromDeduction(r, d, change)}
                            nameForLabel={nameForLabel}
                            tone={session.comment_tone}
                            onToneChange={onToneChange}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          {!visible.length && <p className="p-6 text-center text-sm text-slate-500">Nobody here.</p>}
        </Card>
      )}
    </div>
  );
}

const SHORTCUTS: [string, string][] = [
  ["j / k", "Next / previous student"],
  ["Enter", "Open or close the selected student"],
  ["a", "Approve and go to the next student"],
  ["e", "Edit the score"],
  ["r", "Retry: failed grading for this student, and unsaved changes"],
  ["Esc", "Leave a text field · close the student"],
  ["?", "Show or hide this list"],
];

function ShortcutsOverlay({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/30 p-4" onClick={onClose} data-testid="shortcuts-overlay">
      <div
        className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-4 shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Keyboard shortcuts</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700" aria-label="Close">✕</button>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          {SHORTCUTS.map(([k, label]) => (
            <div key={k} className="contents">
              <dt className="text-right">{k.split(" / ").map((x, i) => <span key={x}>{i > 0 && " / "}<kbd>{x}</kbd></span>)}</dt>
              <dd className="text-slate-600">{label}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-slate-400">Shortcuts pause while you type in a field.</p>
      </div>
    </div>
  );
}

"use client";
import { useMemo, useState } from "react";
import type { Assignment, Deduction, MistakeGroup } from "@/lib/types";
import { Badge, Button, Card } from "../ui";
import { saveGrade } from "./gradeOps";
import type { Row } from "./useSessionData";

export interface GroupView {
  group: MistakeGroup;
  members: { row: Row; deductions: Deduction[] }[];
  itemId: string | null;
  itemIds: string[];
  points: number;
  reason: string;
  severity: Deduction["severity"];
}

function mode<T>(xs: T[]): T | undefined {
  const m = new Map<T, number>();
  xs.forEach((x) => m.set(x, (m.get(x) ?? 0) + 1));
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

export function buildGroupViews(groups: MistakeGroup[], rows: Row[]): GroupView[] {
  return groups
    .map((group) => {
      const members = rows
        .map((row) => ({ row, deductions: (row.grade?.deductions ?? []).filter((d) => d.issue_tag && group.tags.includes(d.issue_tag)) }))
        .filter((m) => m.deductions.length > 0);
      const all = members.flatMap((m) => m.deductions);
      return {
        group,
        members,
        itemId: mode(all.map((d) => d.rubric_item_id)) ?? null,
        itemIds: [...new Set(all.map((d) => d.rubric_item_id))],
        points: mode(all.map((d) => d.override_points ?? d.points)) ?? 0,
        reason: mode(all.map((d) => d.override_reason ?? d.reason_ta)) ?? "",
        severity: mode(all.map((d) => d.severity)) ?? "implementation",
      };
    })
    .filter((g) => g.members.length > 0)
    .sort((a, b) => b.members.length - a.members.length);
}

function GroupCard({
  view,
  assignment,
  onApplied,
  onOpenStudent,
  onSaveRule,
}: {
  view: GroupView;
  assignment: Assignment;
  onApplied: (rows: { id: string; deductions: Deduction[] }[]) => void;
  onOpenStudent: (id: string) => void;
  onSaveRule?: (view: GroupView, change: { points?: number; removed?: boolean }) => void;
}) {
  const [points, setPoints] = useState(view.points);
  const [reason, setReason] = useState(view.reason);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const itemNames = view.itemIds.map((id) => assignment.rubric_items.find((r) => r.id === id)?.description).filter(Boolean);
  const nDeductions = view.members.reduce((s, m) => s + m.deductions.length, 0);
  const n = view.members.length;
  const allRemoved = view.members.every((m) => m.deductions.every((d) => d.removed));
  const isMinor = view.severity === "minor";
  const allApplied = isMinor && view.members.every((m) => m.deductions.every((d) => d.applied));

  async function apply(change: { points?: number; reason?: string; removed?: boolean; applied?: boolean }, label: string) {
    setBusy(true);
    const updates = view.members.map(({ row }) => ({
      id: row.id,
      gradeId: row.grade!.id,
      deductions: row.grade!.deductions.map((d) =>
        d.issue_tag && view.group.tags.includes(d.issue_tag)
          ? {
              ...d,
              ...(change.points !== undefined ? { override_points: change.points } : {}),
              ...(change.reason !== undefined && change.reason !== d.reason_ta ? { override_reason: change.reason } : {}),
              ...(change.removed !== undefined ? { removed: change.removed } : {}),
              ...(change.applied !== undefined ? { applied: change.applied } : {}),
            }
          : d,
      ),
    }));
    try {
      await Promise.all(updates.map((u) => saveGrade(u.gradeId, { deductions: u.deductions })));
      onApplied(updates);
      setDone(label);
      if (onSaveRule && (change.removed || (change.points !== undefined && change.points !== view.points))) onSaveRule(view, change);
    } catch {
      setDone(null); // the save indicator shows the failure, with Retry
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className={`p-4 ${allRemoved ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-2" data-testid="group-card">
        <div>
          <h3 className="font-semibold">
            {view.group.label} <span className="font-normal text-slate-500">({n} student{n > 1 ? "s" : ""})</span>
          </h3>
          <p className="text-xs text-slate-500">
            {itemNames.join(" · ") || "—"} {isMinor && <Badge>minor</Badge>}
            {nDeductions > view.members.length && <span className="ml-1">· {nDeductions} deductions — points apply to each</span>}
          </p>
        </div>
        {allRemoved && <Badge color="slate">not deducted</Badge>}
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-[100px_1fr]">
        <label className="text-xs text-slate-500">
          Points off
          <input type="number" min={0} step={0.5} value={points} onChange={(e) => setPoints(Number(e.target.value))} className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-sm" aria-label="Group points" />
        </label>
        <label className="text-xs text-slate-500">
          Reason (for you)
          <input value={reason} onChange={(e) => setReason(e.target.value)} className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-sm" aria-label="Group reason" />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="primary" disabled={busy} onClick={() => apply({ points, reason, removed: false }, `Applied to ${n}`)} data-testid="apply-group">
          Apply to all in group
        </Button>
        {!allRemoved ? (
          <Button size="sm" disabled={busy} onClick={() => apply({ removed: true }, "Removed for everyone")}>Don’t deduct for anyone</Button>
        ) : (
          <Button size="sm" disabled={busy} onClick={() => apply({ removed: false }, "Restored")}>Restore</Button>
        )}
        {isMinor && !allRemoved && (
          <Button size="sm" disabled={busy} onClick={() => apply({ applied: !allApplied }, allApplied ? "Not subtracting" : "Subtracting for all")}>
            {allApplied ? "Stop subtracting" : "Subtract for all"}
          </Button>
        )}
        {done && <span className="text-xs text-emerald-700">✓ {done}</span>}
      </div>
      <div className="mt-3 flex flex-wrap gap-1">
        {view.members.map(({ row }) => (
          <button key={row.id} onClick={() => onOpenStudent(row.id)} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700 hover:bg-indigo-100">
            {row.student_name}
          </button>
        ))}
      </div>
    </Card>
  );
}

export default function MistakeGroups({
  groups,
  rows,
  assignment,
  patchRows,
  onOpenStudent,
  onSaveRule,
}: {
  groups: MistakeGroup[] | null;
  rows: Row[];
  assignment: Assignment;
  patchRows: (u: { id: string; deductions: Deduction[] }[]) => void;
  onOpenStudent: (id: string) => void;
  onSaveRule?: (view: GroupView, change: { points?: number; removed?: boolean }) => void;
}) {
  const views = useMemo(() => buildGroupViews(groups ?? [], rows), [groups, rows]);
  const clean = rows.filter((r) => r.grade?.status === "done" && r.grade.deductions.length === 0).length;
  if (!groups) return <p className="text-sm text-slate-500">Grouping mistakes…</p>;
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        Same mistake, same decision: change the points or reason once and apply it to everyone in the group.
      </p>
      {views.map((v) => (
        <GroupCard key={v.group.id} view={v} assignment={assignment} onApplied={patchRows} onOpenStudent={onOpenStudent} onSaveRule={onSaveRule} />
      ))}
      {!views.length && <Card className="p-6 text-center text-sm text-slate-500">No mistakes found across the class.</Card>}
      {clean > 0 && <p className="text-sm text-emerald-700">✓ {clean} student{clean > 1 ? "s" : ""} had no deductions.</p>}
    </div>
  );
}

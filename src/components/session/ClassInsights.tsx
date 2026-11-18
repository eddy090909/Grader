"use client";
import { useMemo, useState } from "react";
import { classInsights, insightSentence } from "@/lib/insights";
import type { GradingSession } from "@/lib/types";
import { Card } from "../ui";
import type { Row } from "./useSessionData";

export default function ClassInsights({ session, rows }: { session: GradingSession; rows: Row[] }) {
  const [open, setOpen] = useState(true);
  const insights = useMemo(
    () => classInsights(session.mistake_groups ?? [], rows.map((r) => ({ deductions: r.grade?.deductions ?? [] }))),
    [session.mistake_groups, rows],
  );
  if (!insights.length) return null;
  return (
    <Card className="p-4" data-testid="insights">
      <button className="flex w-full items-center justify-between text-left" onClick={() => setOpen((o) => !o)}>
        <span className="text-sm font-semibold">Class insights — what to re-teach</span>
        <span className="text-xs text-slate-400">{open ? "hide" : "show"}</span>
      </button>
      {open && (
        <>
          <p className="mt-1 text-sm text-slate-600">{insightSentence(insights)}.</p>
          <ul className="mt-3 space-y-1.5">
            {insights.map((i) => (
              <li key={i.label} className="grid grid-cols-[1fr_120px_70px] items-center gap-3 text-sm">
                <span>{i.label}</span>
                <span className="h-2 overflow-hidden rounded bg-slate-100">
                  <span className="block h-full rounded bg-indigo-400" style={{ width: `${i.pct}%` }} />
                </span>
                <span className="text-right text-slate-500">
                  {i.pct}% · {i.count}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

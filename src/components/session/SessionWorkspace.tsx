"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Assignment } from "@/lib/types";
import { Banner, Spinner } from "../ui";
import ReviewScreen from "./ReviewScreen";
import UploadStep from "./UploadStep";
import { useGradingDriver } from "./useGradingDriver";
import { useSessionData } from "./useSessionData";

export default function SessionWorkspace({ sessionId, assignment }: { sessionId: string; assignment: Assignment }) {
  const data = useSessionData(sessionId);
  const { session, rows, loading, reload, setSession, patchRow, setRows } = data;
  const driver = useGradingDriver({ sessionId, assignment, session, rows, loading, reload, setSession });
  const [usage, setUsage] = useState<{ cap: number; used: number; capReached: boolean; aiConfigured: boolean } | null>(null);

  useEffect(() => {
    fetch("/api/me/usage").then((r) => r.json()).then(setUsage).catch(() => {});
  }, [driver.phase]);

  if (loading || !session) {
    return <div className="flex items-center gap-2 text-sm text-slate-500"><Spinner /> Loading…</div>;
  }
  if (data.error) return <Banner tone="error">{data.error}</Banner>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <Link href={`/assignments/${assignment.id}`} className="text-sm text-slate-500 hover:underline">← {assignment.title}</Link>
          <h1 className="text-2xl font-semibold tracking-tight">
            {rows.length ? "Review grades" : "Upload submissions"}
          </h1>
          <p className="text-xs text-slate-500">
            Student data is deleted on export or on {new Date(session.expires_at).toLocaleDateString()}.
          </p>
        </div>
        {usage && !rows.length && (
          <p className="text-sm text-slate-500">
            AI-graded this month: {usage.used} / {usage.cap}
          </p>
        )}
      </div>

      {session.status === "purged" ? (
        <Banner tone="info">Student data for this session has been deleted. Start a new session from the assignment to grade again.</Banner>
      ) : rows.length === 0 ? (
        <>
          {usage?.capReached && (
            <Banner tone="warn">You&apos;ve reached this month&apos;s limit of {usage.cap} AI-graded submissions. You can still grade: we&apos;ll use tests-only mode.</Banner>
          )}
          <UploadStep sessionId={sessionId} assignment={assignment} onDone={reload} />
        </>
      ) : (
        <ReviewScreen
          assignment={assignment}
          session={session}
          rows={rows}
          patchRow={patchRow}
          setRows={setRows}
          driver={driver}
          usage={usage}
        />
      )}
    </div>
  );
}

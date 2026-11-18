"use client";
import { useCallback, useEffect, useState } from "react";
import { CanvasPicker, type CanvasPick } from "@/components/session/CanvasSource";
import type { Row } from "@/components/session/useSessionData";
import { Badge, Banner, Button, Card, Spinner } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import type { GradingSession } from "@/lib/types";

interface Entry {
  row: Row;
  score: number | null;
  comment: string;
}

/**
 * Phase 3: push approved grades + student comments to SpeedGrader. Never automatic: the TA reviews the
 * full list of students and scores, ticks a confirmation, then posts.
 */
export default function PostToCanvas({
  session,
  entries,
  onSessionChange,
  onPosted,
}: {
  session: GradingSession & { canvas_course_id?: string | null; canvas_assignment_id?: string | null; canvas_assignment_name?: string | null };
  entries: Entry[];
  onSessionChange: (patch: Record<string, string>) => void;
  onPosted?: () => void;
}) {
  const [connected, setConnected] = useState<boolean | null>(null);
  const [changing, setChanging] = useState(false);
  const [pick, setPick] = useState<CanvasPick | null>(null);
  const [open, setOpen] = useState(false);
  const [checked, setChecked] = useState(false);
  const [includePosted, setIncludePosted] = useState(false);
  const [status, setStatus] = useState<Record<string, "posting" | "ok" | string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/canvas/credentials")
      .then((r) => r.json())
      .then((s) => setConnected(Boolean(s.enabled && s.connection)))
      .catch(() => setConnected(false));
  }, []);

  const onPick = useCallback((p: CanvasPick | null) => setPick(p), []);
  const target = session.canvas_course_id && session.canvas_assignment_id && !changing;

  async function saveTarget() {
    if (!pick) return;
    const patch = { canvas_course_id: pick.courseId, canvas_assignment_id: pick.assignmentId, canvas_assignment_name: pick.assignmentName };
    const { error } = await createClient().from("grading_sessions").update(patch).eq("id", session.id);
    if (error) return alert(error.message);
    onSessionChange(patch);
    setChanging(false);
  }

  const approved = entries.filter((e) => e.row.grade?.approved && e.score !== null && e.row.canvas_user_id);
  const toPost = approved.filter((e) => includePosted || !e.row.grade?.canvas_posted_at);
  const notPostable = entries.filter((e) => !approved.includes(e));

  async function post() {
    setBusy(true);
    for (const e of toPost) {
      setStatus((s) => ({ ...s, [e.row.id]: "posting" }));
      try {
        const res = await fetch("/api/canvas/push", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ submissionId: e.row.id, comment: e.comment, confirmed: true }),
        });
        const json = await res.json().catch(() => ({}));
        setStatus((s) => ({ ...s, [e.row.id]: res.ok ? "ok" : json.error ?? "Failed" }));
      } catch {
        setStatus((s) => ({ ...s, [e.row.id]: "Network error" }));
      }
    }
    setBusy(false);
    onPosted?.();
  }

  if (connected === null) return null;
  return (
    <Card className="space-y-3 p-5" data-testid="post-to-canvas">
      <h2 className="font-medium">3. Post to Canvas (SpeedGrader)</h2>
      {!connected ? (
        <p className="text-sm text-slate-600">Connect Canvas in Settings to post approved grades and comments directly.</p>
      ) : (
        <>
          <p className="text-sm text-slate-600">
            Sends each <b>approved</b> score and its student comment to SpeedGrader. You&apos;ll see the full list first. Whether students
            can see grades follows the assignment&apos;s posting policy in Canvas.
          </p>
          {target ? (
            <p className="text-sm">
              Canvas assignment: <b>{session.canvas_assignment_name ?? session.canvas_assignment_id}</b>{" "}
              <button className="text-xs text-indigo-600 hover:underline" onClick={() => setChanging(true)}>change</button>
            </p>
          ) : (
            <div className="space-y-2">
              <CanvasPicker onPick={onPick} />
              <Button size="sm" onClick={saveTarget} disabled={!pick}>Use this assignment</Button>
            </div>
          )}
          {target && !open && (
            <Button variant="primary" onClick={() => setOpen(true)} disabled={!approved.length} data-testid="open-post">
              Post to Canvas…
            </Button>
          )}
          {target && open && (
            <div className="space-y-3 rounded-md border border-amber-300 bg-amber-50 p-4" role="dialog" aria-label="Confirm posting to Canvas">
              <p className="text-sm font-medium">
                You&apos;re about to post {toPost.length} grade{toPost.length === 1 ? "" : "s"} to “{session.canvas_assignment_name ?? "this assignment"}”:
              </p>
              <div className="max-h-72 overflow-auto rounded border border-amber-200 bg-white">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                    <tr><th className="px-3 py-1.5">Student</th><th className="px-3 py-1.5 text-right">Score</th><th className="px-3 py-1.5">Comment</th><th className="px-3 py-1.5" /></tr>
                  </thead>
                  <tbody>
                    {toPost.map((e) => (
                      <tr key={e.row.id} className="border-t border-slate-100 align-top" data-testid="post-row">
                        <td className="px-3 py-1.5">{e.row.student_name}</td>
                        <td className="px-3 py-1.5 text-right font-medium">{e.score}</td>
                        <td className="max-w-xs truncate px-3 py-1.5 text-xs text-slate-500" title={e.comment}>{e.comment}</td>
                        <td className="px-3 py-1.5 text-xs">
                          {status[e.row.id] === "posting" ? <Spinner /> : status[e.row.id] === "ok" ? <Badge color="green">posted</Badge> : status[e.row.id] ? <span className="text-red-700">{status[e.row.id]}</span> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {notPostable.length > 0 && (
                <p className="text-xs text-slate-600">
                  Not posted (not approved or no Canvas ID): {notPostable.map((e) => e.row.student_name).join(", ")}
                </p>
              )}
              {approved.length !== toPost.length && (
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={includePosted} onChange={(e) => setIncludePosted(e.target.checked)} /> Also re-post the{" "}
                  {approved.length - toPost.length} already posted
                </label>
              )}
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} data-testid="confirm-post" />
                I&apos;ve checked every student and score above.
              </label>
              <div className="flex gap-2">
                <Button variant="primary" onClick={post} disabled={!checked || busy || !toPost.length} data-testid="do-post">
                  {busy ? <Spinner /> : null} Post {toPost.length} grade{toPost.length === 1 ? "" : "s"} to Canvas
                </Button>
                <Button onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
              </div>
              {Object.values(status).length > 0 && !busy && (
                <Banner tone={Object.values(status).every((s) => s === "ok") ? "success" : "warn"}>
                  {Object.values(status).filter((s) => s === "ok").length} posted
                  {Object.values(status).some((s) => s !== "ok") ? "; some failed — fix and post again." : "."}
                </Banner>
              )}
            </div>
          )}
        </>
      )}
    </Card>
  );
}

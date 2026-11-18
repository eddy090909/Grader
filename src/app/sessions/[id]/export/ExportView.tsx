"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { finalScore, studentComment } from "@/components/session/gradeOps";
import { useSessionData } from "@/components/session/useSessionData";
import { Banner, Button, Card, Spinner } from "@/components/ui";
import { fillGradebook, parseGradebook, simpleCsv, type ExportRow, type Gradebook } from "@/lib/export";
import { createClient } from "@/lib/supabase/client";
import type { Assignment } from "@/lib/types";
import PostToCanvas from "./PostToCanvas";

function download(name: string, csv: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "grades";

export default function ExportView({ sessionId, assignment }: { sessionId: string; assignment: Assignment }) {
  const router = useRouter();
  const { session, setSession, rows, loading } = useSessionData(sessionId);
  const [confirmed, setConfirmed] = useState(false);
  const [exported, setExported] = useState(false);
  const [deleteNow, setDeleteNow] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [gb, setGb] = useState<Gradebook | null>(null);
  const [gbError, setGbError] = useState<string | null>(null);
  const [column, setColumn] = useState<number>(-1);
  const [gbResult, setGbResult] = useState<string | null>(null);

  const unapproved = rows.filter((r) => !r.grade?.approved);
  const exportRows: ExportRow[] = useMemo(
    () =>
      rows.map((r) => ({
        student_name: r.student_name,
        canvas_user_id: r.canvas_user_id,
        final_score: r.grade?.status === "done" ? finalScore(assignment.rubric_items, r.grade) : null,
        ta_comment: r.grade?.ta_comment ?? "",
        student_comment: r.grade ? studentComment(r.grade, session?.comment_tone ?? "encouraging") : "",
      })),
    [rows, assignment.rubric_items, session?.comment_tone],
  );
  const allowed = unapproved.length === 0 || confirmed;

  async function markExported() {
    setExported(true);
    await createClient().from("grading_sessions").update({ status: "exported" }).eq("id", sessionId);
  }

  async function exportSimple() {
    download(`${slug(assignment.title)}-grades.csv`, simpleCsv(exportRows));
    await markExported();
  }

  async function onGradebook(file: File) {
    setGbError(null);
    setGbResult(null);
    const parsed = parseGradebook(await file.text());
    if ("error" in parsed) {
      setGb(null);
      setGbError(parsed.error);
      return;
    }
    setGb(parsed);
    const guess = parsed.assignmentColumns.find((c) => c.name.toLowerCase().includes(assignment.title.toLowerCase().slice(0, 12)));
    setColumn(guess?.index ?? parsed.assignmentColumns[0]?.index ?? -1);
  }

  async function exportGradebook() {
    if (!gb || column < 0) return;
    const r = fillGradebook(gb, column, exportRows);
    download(`${slug(assignment.title)}-canvas-gradebook.csv`, r.csv);
    setGbResult(
      `Filled ${r.matched} score${r.matched === 1 ? "" : "s"}.` +
        (r.unmatchedSubmissions.length ? ` Not found in the gradebook: ${r.unmatchedSubmissions.join(", ")}.` : ""),
    );
    await markExported();
  }

  async function purge() {
    setDeleting(true);
    const r = await fetch(`/api/sessions/${sessionId}/purge`, { method: "POST" });
    setDeleting(false);
    if (!r.ok) return alert("Couldn't delete the data. It will still be deleted automatically after 30 days.");
    router.push("/sessions");
  }

  if (loading) return <div className="flex items-center gap-2 text-sm text-slate-500"><Spinner /> Loading…</div>;
  if (session?.status === "purged") return <Banner tone="info">Student data for this session has already been deleted.</Banner>;

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <Link href={`/sessions/${sessionId}`} className="text-sm text-slate-500 hover:underline">← Back to review</Link>
        <h1 className="text-2xl font-semibold tracking-tight">Export grades</h1>
        <p className="text-sm text-slate-600">Nothing is sent to students or Canvas unless you choose “Post to Canvas” below and confirm the list.</p>
      </div>

      {unapproved.length > 0 && !confirmed && (
        <Card className="border-amber-300 p-4">
          <p className="text-sm font-medium">
            {unapproved.length} submission{unapproved.length > 1 ? "s aren't" : " isn't"} approved yet:
          </p>
          <p className="mt-1 text-sm text-slate-700">{unapproved.map((r) => r.student_name).join(", ")}</p>
          <p className="mt-1 text-xs text-slate-500">Their scores will be exported as suggested.</p>
          <div className="mt-3 flex gap-2">
            <Link href={`/sessions/${sessionId}`} className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium hover:bg-slate-50">Go back and review</Link>
            <Button variant="primary" onClick={() => setConfirmed(true)}>Export anyway</Button>
          </div>
        </Card>
      )}

      <Card className={`space-y-3 p-5 ${allowed ? "" : "pointer-events-none opacity-50"}`}>
        <h2 className="font-medium">1. Simple CSV</h2>
        <p className="text-sm text-slate-600">Student name, Canvas user ID, final score, TA comment, student comment.</p>
        <Button variant="primary" onClick={exportSimple} disabled={!allowed} data-testid="export-simple">Download CSV</Button>
      </Card>

      <Card className={`space-y-3 p-5 ${allowed ? "" : "pointer-events-none opacity-50"}`}>
        <h2 className="font-medium">2. Canvas gradebook CSV</h2>
        <p className="text-sm text-slate-600">
          In Canvas: Grades → Export → “Export Entire Gradebook”. Upload that file here, pick the assignment column, and we fill in the scores
          (matched by Canvas user ID). Then import the downloaded file back into Canvas.
        </p>
        <input type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && onGradebook(e.target.files[0])} className="text-sm" data-testid="gradebook-input" />
        {gbError && <Banner tone="error">{gbError}</Banner>}
        {gb && (
          <div className="flex flex-wrap items-center gap-2">
            <select className="rounded border border-slate-300 px-2 py-1.5 text-sm" value={column} onChange={(e) => setColumn(Number(e.target.value))} aria-label="Assignment column">
              {gb.assignmentColumns.length === 0 && <option value={-1}>No assignment columns found</option>}
              {gb.assignmentColumns.map((c) => (
                <option key={c.index} value={c.index}>{c.name}</option>
              ))}
            </select>
            <Button variant="primary" onClick={exportGradebook} disabled={column < 0}>Fill scores and download</Button>
          </div>
        )}
        {gbResult && <p className="text-sm text-emerald-700">{gbResult}</p>}
      </Card>

      {session && (
        <div className={allowed ? "" : "pointer-events-none opacity-50"}>
          <PostToCanvas
            session={session}
            entries={rows.map((r, i) => ({ row: r, score: exportRows[i].final_score, comment: exportRows[i].student_comment ?? "" }))}
            onSessionChange={(patch) => setSession({ ...session, ...patch })}
            onPosted={markExported}
          />
        </div>
      )}

      {exported && (
        <Card className="space-y-3 border-indigo-300 p-5" data-testid="delete-card">
          <h2 className="font-medium">Delete student data now?</h2>
          <p className="text-sm text-slate-600">
            Removes student code, run results and names for this class. Anonymous class stats and the assignment stay. Otherwise it&apos;s deleted automatically on{" "}
            {session && new Date(session.expires_at).toLocaleDateString()}.
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={deleteNow} onChange={(e) => setDeleteNow(e.target.checked)} /> Yes, delete it now
          </label>
          <Button variant={deleteNow ? "primary" : "secondary"} onClick={() => (deleteNow ? purge() : router.push("/sessions"))} disabled={deleting} data-testid="finish-export">
            {deleting ? <Spinner /> : null} {deleteNow ? "Delete and finish" : "Keep for now and finish"}
          </Button>
        </Card>
      )}
    </div>
  );
}

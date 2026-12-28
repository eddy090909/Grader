"use client";
import JSZip from "jszip";
import { useEffect, useMemo, useState } from "react";
import { getPool } from "@/lib/sandbox/pool";
import { groupSubmissions, type StudentGroup } from "@/lib/canvas/filenames";
import { detectEntryFile } from "@/lib/grading/entry";
import { createClient } from "@/lib/supabase/client";
import type { Assignment } from "@/lib/types";
import { Badge, Banner, Button, Card, Spinner, inputClass } from "../ui";
import CanvasSource, { type CanvasPick } from "./CanvasSource";
import { SAMPLE_ASSIGNMENT_ID, SAMPLE_ZIP_URL } from "@/lib/sample";

export const PRIVACY_NOTE =
  "Student names are never sent to the AI — it only sees “Student 1”, “Student 2”, and names written in code comments are removed first. Student code, run results and names are deleted when you export, or automatically after 30 days, whichever comes first. We keep assignments, rubrics, tests, rules and anonymous class-level stats.";

const MAX_FILE_CHARS = 200_000;

export default function UploadStep({
  sessionId,
  assignment,
  onDone,
}: {
  sessionId: string;
  assignment: Assignment;
  onDone: () => void;
}) {
  const [students, setStudents] = useState<StudentGroup[] | null>(null);
  const [ignored, setIgnored] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [entryChoice, setEntryChoice] = useState<string>("");
  const [calibrate, setCalibrate] = useState(false);
  const [source, setSource] = useState<"zip" | "canvas">("zip");
  const [canvasPick, setCanvasPick] = useState<CanvasPick | null>(null);

  async function trySample() {
    const res = await fetch(SAMPLE_ZIP_URL);
    if (!res.ok) return setError("Couldn't load the sample class.");
    await handleFile(new File([await res.blob()], "canvas-submissions.zip", { type: "application/zip" }));
  }

  async function handleFile(file: File) {
    setError(null);
    setStudents(null);
    if (!/\.zip$/i.test(file.name)) {
      setError("That isn't a .zip file. In Canvas, open the assignment and use “Download Submissions”.");
      return;
    }
    setBusy(true);
    try {
      const zip = await JSZip.loadAsync(file);
      const entries: { path: string; content: string }[] = [];
      for (const [path, f] of Object.entries(zip.files)) {
        if (f.dir) continue;
        if (!/\.py$/i.test(path)) {
          entries.push({ path, content: "" });
          continue;
        }
        let content = await f.async("string");
        if (content.length > MAX_FILE_CHARS) content = content.slice(0, MAX_FILE_CHARS);
        entries.push({ path, content });
      }
      const g = groupSubmissions(entries);
      if (!g.students.length) {
        setError(g.ignored.length ? `No Python (.py) files found in this zip. It contained: ${g.ignored.slice(0, 5).join(", ")}${g.ignored.length > 5 ? "…" : ""}` : "This zip is empty.");
      } else {
        setStudents(g.students);
        setIgnored(g.ignored);
      }
    } catch {
      setError("We couldn't open that zip — it may be damaged. Try downloading the submissions from Canvas again.");
    } finally {
      setBusy(false);
    }
  }

  // Start Python in the background while the TA checks the grouping, so "Run" starts right away.
  useEffect(() => {
    if (students?.length) getPool();
  }, [students]);

  const ambiguous = useMemo(() => {
    if (!students) return { count: 0, candidates: [] as string[] };
    const amb = students.filter((s) => detectEntryFile(s.files, assignment.entry_filename).reason === "ambiguous");
    return { count: amb.length, candidates: [...new Set(amb.flatMap((s) => Object.keys(s.files)))].sort() };
  }, [students, assignment.entry_filename]);

  function update(i: number, patch: Partial<StudentGroup>) {
    setStudents((s) => s!.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  }

  function moveFile(from: number, filename: string, to: number) {
    setStudents((s) => {
      const copy = s!.map((x) => ({ ...x, files: { ...x.files } }));
      const content = copy[from].files[filename];
      delete copy[from].files[filename];
      copy[to].files[filename] = content;
      return copy.filter((x) => Object.keys(x.files).length > 0);
    });
  }

  async function runAll() {
    if (!students?.length) return;
    if (ambiguous.count && !entryChoice) {
      setError("Pick which file to run for students with several files.");
      return;
    }
    setBusy(true);
    setError(null);
    const sb = createClient();
    const rows = students.map((s, i) => ({
      session_id: sessionId,
      anon_label: `Student ${i + 1}`,
      student_name: s.studentName.trim() || s.key,
      canvas_user_id: s.canvasUserId,
      canvas_submission_id: s.canvasSubmissionId,
      is_late: s.isLate,
      files: s.files,
      parse_flags: s.flags,
      entry_file: detectEntryFile(s.files, assignment.entry_filename, entryChoice || null).entry,
    }));
    for (let i = 0; i < rows.length; i += 10) {
      const { error } = await sb.from("submissions").insert(rows.slice(i, i + 10));
      if (error) {
        setError(`Couldn't save submissions: ${error.message}`);
        setBusy(false);
        return;
      }
    }
    await sb
      .from("grading_sessions")
      .update({
        status: "grading",
        entry_choice: entryChoice || null,
        calibration: calibrate && rows.length > 2 ? { requested: true, examples: [] } : null,
        ...(canvasPick
          ? { canvas_course_id: canvasPick.courseId, canvas_assignment_id: canvasPick.assignmentId, canvas_assignment_name: canvasPick.assignmentName }
          : {}),
      })
      .eq("id", sessionId);
    onDone();
  }

  return (
    <div className="space-y-5">
      <Banner tone="info">
        <b>Privacy.</b> {PRIVACY_NOTE}
      </Banner>

      {!students && (
        <div className="flex gap-1 text-sm" role="tablist">
          {(["zip", "canvas"] as const).map((src) => (
            <button
              key={src}
              role="tab"
              aria-selected={source === src}
              onClick={() => setSource(src)}
              className={`rounded-md px-3 py-1.5 ${source === src ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
            >
              {src === "zip" ? "Upload Canvas zip" : "Pull from Canvas"}
            </button>
          ))}
        </div>
      )}

      {!students && source === "canvas" && (
        <CanvasSource
          onLoaded={(st, ign, pick) => {
            setStudents(st);
            setIgnored(ign);
            setCanvasPick(pick);
          }}
        />
      )}

      {!students && source === "zip" && (
        <label
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files[0];
            if (f) handleFile(f);
          }}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-16 text-center transition ${dragging ? "border-indigo-500 bg-indigo-50" : "border-slate-300 bg-white hover:border-indigo-400"}`}
        >
          <input type="file" accept=".zip" className="hidden" data-testid="zip-input" onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])} />
          {busy ? <Spinner className="text-indigo-600" /> : <span className="text-3xl">📦</span>}
          <span className="mt-3 font-medium">Drop the Canvas submissions zip here</span>
          <span className="mt-1 text-sm text-slate-500">In Canvas: Assignment → “Download Submissions”. Or click to choose the file.</span>
        </label>
      )}

      {!students && source === "zip" && assignment.id === SAMPLE_ASSIGNMENT_ID && (
        <p className="text-center text-sm text-slate-500">
          No zip handy?{" "}
          <button className="font-medium text-indigo-600 hover:underline" onClick={trySample} data-testid="try-sample">
            Try the sample class (8 students)
          </button>
        </p>
      )}

      {error && <Banner tone="error">{error}</Banner>}

      {students && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Check the grouping</h2>
              <p className="text-sm text-slate-600">
                {students.length} students{canvasPick ? ` from Canvas “${canvasPick.assignmentName}”` : ""}. Fix names or move files if something looks off, then run.
              </p>
            </div>
            <div className="flex gap-2">
              <Button onClick={() => { setStudents(null); setIgnored([]); setCanvasPick(null); }}>
                {canvasPick ? "Start over" : "Choose a different zip"}
              </Button>
              <Button variant="primary" onClick={runAll} disabled={busy} data-testid="run-grade-all">
                {busy ? <Spinner /> : null} Run and grade all
              </Button>
            </div>
          </div>

          {ambiguous.count > 0 && (
            <Card className="border-amber-300 p-4">
              <p className="text-sm font-medium">
                {ambiguous.count} student{ambiguous.count > 1 ? "s have" : " has"} several files and none is clearly the main program. Which file should we run?
              </p>
              <select className={`${inputClass} mt-2 max-w-xs`} value={entryChoice} onChange={(e) => setEntryChoice(e.target.value)} aria-label="Entry file">
                <option value="">Choose a file…</option>
                {ambiguous.candidates.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <p className="mt-1 text-xs text-slate-500">Applies to everyone in this class. You can also set it on the assignment.</p>
            </Card>
          )}

          <Card className="divide-y divide-slate-100">
            {students.map((s, i) => (
              <div key={s.key + i} className="grid gap-3 p-3 md:grid-cols-[220px_1fr]" data-testid="group-row">
                <div className="space-y-1">
                  <input className={`${inputClass} py-1`} value={s.studentName} onChange={(e) => update(i, { studentName: e.target.value })} aria-label="Student name" />
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span>ID {s.canvasUserId ?? "—"}</span>
                    <label className="flex items-center gap-1">
                      <input type="checkbox" checked={s.isLate} onChange={(e) => update(i, { isLate: e.target.checked })} />
                      late
                    </label>
                    {s.isLate && <Badge color="orange">LATE</Badge>}
                  </div>
                </div>
                <div className="space-y-1">
                  {Object.keys(s.files).map((f) => (
                    <div key={f} className="flex flex-wrap items-center gap-2 text-sm">
                      <code className="rounded bg-slate-100 px-1.5 py-0.5">{f}</code>
                      <span className="text-xs text-slate-400">{s.files[f].split("\n").length} lines</span>
                      {!s.files[f].trim() && <Badge color="yellow">empty</Badge>}
                      {students.length > 1 && (
                        <select
                          className="ml-auto rounded border border-slate-200 px-1 py-0.5 text-xs text-slate-600"
                          value=""
                          onChange={(e) => e.target.value !== "" && moveFile(i, f, Number(e.target.value))}
                          aria-label="Move file"
                        >
                          <option value="">Move to…</option>
                          {students.map((o, j) => (j !== i ? <option key={j} value={j}>{o.studentName}</option> : null))}
                        </select>
                      )}
                    </div>
                  ))}
                  {s.flags.map((f, k) => (
                    <p key={k} className="text-xs text-amber-700">⚠ {f}</p>
                  ))}
                </div>
              </div>
            ))}
          </Card>
          <label className="flex items-start gap-2 rounded-md border border-slate-200 bg-white p-3 text-sm">
            <input type="checkbox" className="mt-0.5" checked={calibrate} onChange={(e) => setCalibrate(e.target.checked)} data-testid="calibrate-toggle" />
            <span>
              <b>Grade 2 yourself first</b> <span className="text-slate-500">(optional)</span>
              <span className="block text-slate-500">
                After the tests run, you score two submissions by hand; the AI uses them as examples of how strict you are.
              </span>
            </span>
          </label>
          {ignored.length > 0 && (
            <p className="text-sm text-slate-500">
              Ignored {ignored.length} non-Python file{ignored.length > 1 ? "s" : ""}: {ignored.join(", ")}
            </p>
          )}
        </>
      )}
    </div>
  );
}

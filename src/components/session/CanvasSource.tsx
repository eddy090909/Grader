"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { StudentGroup } from "@/lib/canvas/filenames";
import { Banner, Button, Spinner, inputClass } from "../ui";

export interface CanvasPick {
  courseId: string;
  assignmentId: string;
  assignmentName: string;
}

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
  return json as T;
}

/** Course / assignment pickers for Canvas. Used to pull submissions and to choose where to post grades. */
export function CanvasPicker({ onPick, initial }: { onPick: (p: CanvasPick | null) => void; initial?: Partial<CanvasPick> }) {
  const [connected, setConnected] = useState<boolean | null>(null);
  const [courses, setCourses] = useState<{ id: string; name: string }[]>([]);
  const [assignments, setAssignments] = useState<{ id: string; name: string }[]>([]);
  const [courseId, setCourseId] = useState(initial?.courseId ?? "");
  const [assignmentId, setAssignmentId] = useState(initial?.assignmentId ?? "");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getJson<{ enabled: boolean; connection: unknown }>("/api/canvas/credentials")
      .then((s) => {
        setConnected(Boolean(s.enabled && s.connection));
        if (s.enabled && s.connection) return getJson<{ courses: { id: string; name: string }[] }>("/api/canvas/courses").then((r) => setCourses(r.courses));
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!courseId) return;
    setAssignments([]);
    getJson<{ assignments: { id: string; name: string }[] }>(`/api/canvas/assignments?courseId=${courseId}`)
      .then((r) => setAssignments(r.assignments))
      .catch((e) => setError(e.message));
  }, [courseId]);

  useEffect(() => {
    const a = assignments.find((x) => x.id === assignmentId);
    onPick(courseId && a ? { courseId, assignmentId, assignmentName: a.name } : null);
  }, [courseId, assignmentId, assignments, onPick]);

  if (connected === null) return <div className="flex items-center gap-2 text-sm text-slate-500"><Spinner /> Checking Canvas…</div>;
  if (!connected) {
    return (
      <Banner tone="info">
        Connect your Canvas account in <Link href="/settings" className="font-medium underline">Settings</Link> to use this.
      </Banner>
    );
  }
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <select className={inputClass} value={courseId} onChange={(e) => { setCourseId(e.target.value); setAssignmentId(""); }} aria-label="Canvas course">
          <option value="">Choose a course…</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select className={inputClass} value={assignmentId} onChange={(e) => setAssignmentId(e.target.value)} disabled={!courseId} aria-label="Canvas assignment">
          <option value="">{courseId && !assignments.length ? "Loading…" : "Choose an assignment…"}</option>
          {assignments.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
      </div>
      {error && <Banner tone="error">{error}</Banner>}
    </div>
  );
}

export default function CanvasSource({
  onLoaded,
}: {
  onLoaded: (students: StudentGroup[], ignored: string[], pick: CanvasPick) => void;
}) {
  const [pick, setPick] = useState<CanvasPick | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    if (!pick) return;
    setBusy(true);
    setError(null);
    const students: StudentGroup[] = [];
    const ignored: string[] = [];
    const noFiles: string[] = [];
    let next: string | null = null;
    try {
      for (let page = 0; page < 40; page++) {
        const r: { students: StudentGroup[]; ignored: string[]; noFiles: string[]; next: string | null } = await getJson("/api/canvas/pull", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ courseId: pick.courseId, assignmentId: pick.assignmentId, next }),
        });
        students.push(...r.students);
        ignored.push(...r.ignored);
        noFiles.push(...r.noFiles);
        setProgress(students.length);
        next = r.next;
        if (!next) break;
      }
      if (!students.length) {
        setError(noFiles.length ? `No .py files found. ${noFiles.length} student(s) submitted other file types.` : "No submissions with files yet for this assignment.");
      } else {
        onLoaded(students.sort((a, b) => a.studentName.localeCompare(b.studentName)), [...ignored, ...noFiles.map((n) => `${n}: no .py files`)], pick);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-5" data-testid="canvas-source">
      <CanvasPicker onPick={setPick} />
      <Button variant="primary" onClick={load} disabled={!pick || busy} data-testid="canvas-load">
        {busy ? <><Spinner /> Loading… {progress ? `${progress} students` : ""}</> : "Load submissions from Canvas"}
      </Button>
      {error && <Banner tone="error">{error}</Banner>}
    </div>
  );
}

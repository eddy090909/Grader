import { stripReuploadSuffix, type StudentGroup } from "./filenames";
import type { CanvasSubmission } from "./api";

/** Attachments worth downloading: Python files only (others are listed as ignored). */
export function pythonAttachments(sub: CanvasSubmission) {
  return (sub.attachments ?? []).filter((a) => /\.py$/i.test(a.filename || a.display_name));
}

/**
 * Turn Canvas API submissions (+ downloaded file contents keyed by attachment id) into the same
 * StudentGroup shape the zip upload produces, so the grouping preview works the same way.
 */
export function canvasToGroups(
  subs: CanvasSubmission[],
  contents: Record<number, string>,
): { students: StudentGroup[]; ignored: string[]; noFiles: string[] } {
  const students: StudentGroup[] = [];
  const ignored: string[] = [];
  const noFiles: string[] = [];
  for (const s of subs) {
    if (s.workflow_state === "unsubmitted") continue;
    const name = s.user?.name ?? `User ${s.user_id}`;
    const all = s.attachments ?? [];
    for (const a of all) if (!/\.py$/i.test(a.filename || a.display_name)) ignored.push(`${name}: ${a.display_name || a.filename}`);
    const py = pythonAttachments(s);
    if (!py.length) {
      if (all.length) noFiles.push(name);
      continue;
    }
    const files: Record<string, string> = {};
    const flags: string[] = [];
    for (const a of py) {
      const fname = stripReuploadSuffix(a.display_name || a.filename);
      if (!(a.id in contents)) {
        flags.push(`Couldn't download "${fname}" from Canvas.`);
        continue;
      }
      files[fname] = contents[a.id];
    }
    if (Object.values(files).every((c) => !c.trim())) flags.push("All files are empty.");
    students.push({
      key: `canvas-${s.user_id}`,
      studentName: name,
      canvasUserId: String(s.user_id),
      canvasSubmissionId: String(s.id),
      isLate: Boolean(s.late),
      files,
      flags,
    });
  }
  students.sort((a, b) => a.studentName.localeCompare(b.studentName));
  return { students, ignored, noFiles };
}

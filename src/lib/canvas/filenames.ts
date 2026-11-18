// Canvas "Download Submissions" filename parsing and per-student grouping.
//
// Typical names:
//   lastnamefirstname_123456_7890123_main.py
//   lastnamefirstname_LATE_123456_7890123_main.py
//   lastnamefirstname_123456_7890123_main-1.py   (re-upload; strip "-1")

export interface ParsedFilename {
  raw: string;
  studentKey: string; // the lastnamefirstname prefix
  isLate: boolean;
  canvasUserId: string | null;
  canvasSubmissionId: string | null;
  originalFilename: string;
  matched: boolean; // false if the file didn't match the Canvas pattern
}

const CANVAS_RE =
  /^(?<name>[^_/\\]+?)(?:_(?<late>late))?_(?<uid>\d+)_(?<sid>\d+)_(?<orig>.+)$/i;
// Some Canvas exports omit the submission id.
const CANVAS_SHORT_RE = /^(?<name>[^_/\\]+?)(?:_(?<late>late))?_(?<uid>\d+)_(?<orig>[^\d].*)$/i;

/** "main-1.py" -> "main.py", "main-12.py" -> "main.py"; leaves "my-file.py" alone. */
export function stripReuploadSuffix(filename: string): string {
  return filename.replace(/-\d+(\.[A-Za-z0-9]+)$/, "$1");
}

function basename(path: string): string {
  const parts = path.split(/[/\\]/);
  return parts[parts.length - 1];
}

export function parseCanvasFilename(path: string): ParsedFilename {
  const raw = basename(path);
  const m = raw.match(CANVAS_RE) ?? raw.match(CANVAS_SHORT_RE);
  if (m?.groups) {
    return {
      raw,
      studentKey: m.groups.name.toLowerCase(),
      isLate: Boolean(m.groups.late),
      canvasUserId: m.groups.uid,
      canvasSubmissionId: m.groups.sid ?? null,
      originalFilename: stripReuploadSuffix(m.groups.orig),
      matched: true,
    };
  }

  // Fallback: group by the prefix before the first numeric ID and flag the file.
  const segments = raw.split("_");
  const firstNumeric = segments.findIndex((s) => /^\d+$/.test(s));
  let prefix: string;
  let rest: string[];
  if (firstNumeric > 0) {
    prefix = segments.slice(0, firstNumeric).filter((s) => s.toLowerCase() !== "late").join("_");
    rest = segments.slice(firstNumeric).filter((s) => !/^\d+$/.test(s));
  } else if (segments.length > 1) {
    prefix = segments[0];
    rest = segments.slice(1);
  } else {
    prefix = raw.replace(/\.[^.]+$/, "");
    rest = [raw];
  }
  const userId = firstNumeric >= 0 ? segments[firstNumeric] : null;
  return {
    raw,
    studentKey: (prefix || raw).toLowerCase(),
    isLate: segments.some((s) => s.toLowerCase() === "late"),
    canvasUserId: userId,
    canvasSubmissionId: null,
    originalFilename: stripReuploadSuffix(rest.join("_") || raw),
    matched: false,
  };
}

export interface StudentGroup {
  key: string;
  studentName: string;
  canvasUserId: string | null;
  canvasSubmissionId: string | null;
  isLate: boolean;
  files: Record<string, string>; // original filename -> content
  flags: string[];
}

export interface GroupingResult {
  students: StudentGroup[];
  ignored: string[]; // non-.py files, listed for the TA
}

export interface ZipEntry {
  path: string;
  content: string;
}

/** Skip macOS metadata and directories that show up in zips. */
export function isJunkPath(path: string): boolean {
  return /(^|\/)__MACOSX\//.test(path) || /(^|\/)\.DS_Store$/.test(path) || path.endsWith("/");
}

/** "main-2.py" -> 2, "main.py" -> 0 */
function reuploadRank(filename: string): number {
  const m = filename.match(/-(\d+)\.[A-Za-z0-9]+$/);
  return m ? Number(m[1]) : 0;
}

export function groupSubmissions(entries: ZipEntry[]): GroupingResult {
  const byKey = new Map<string, StudentGroup>();
  const rankByGroup = new Map<string, Map<string, number>>();
  const ignored: string[] = [];

  for (const entry of entries) {
    if (isJunkPath(entry.path)) continue;
    const name = basename(entry.path);
    if (!name.toLowerCase().endsWith(".py")) {
      ignored.push(name);
      continue;
    }
    const parsed = parseCanvasFilename(name);
    let group = byKey.get(parsed.studentKey);
    if (!group) {
      group = {
        key: parsed.studentKey,
        studentName: parsed.studentKey,
        canvasUserId: parsed.canvasUserId,
        canvasSubmissionId: parsed.canvasSubmissionId,
        isLate: false,
        files: {},
        flags: [],
      };
      byKey.set(parsed.studentKey, group);
    }
    group.isLate ||= parsed.isLate;
    group.canvasUserId ??= parsed.canvasUserId;
    group.canvasSubmissionId ??= parsed.canvasSubmissionId;
    if (!parsed.matched) {
      group.flags.push(`"${name}" didn't match the usual Canvas filename pattern — check this student's files.`);
    }
    const filename = parsed.originalFilename;
    const rank = reuploadRank(name);
    const ranks = (rankByGroup.get(group.key) ?? new Map<string, number>());
    rankByGroup.set(group.key, ranks);
    if (filename in group.files) {
      // Same original name twice (main.py and main-1.py): keep the latest re-upload.
      group.flags.push(`Two files named "${filename}" — kept the latest upload.`);
      if (rank <= (ranks.get(filename) ?? 0)) continue;
    }
    ranks.set(filename, rank);
    group.files[filename] = entry.content;
  }

  const students = [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
  for (const s of students) {
    if (Object.values(s.files).every((c) => c.trim() === "")) {
      s.flags.push("All files are empty.");
    }
  }
  return { students, ignored };
}

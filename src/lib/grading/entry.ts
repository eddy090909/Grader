// Which file to run for a submission.
// Order: assignment entry_filename -> file containing `if __name__ == "__main__"` -> the only file
// -> the TA's per-session choice -> ambiguous (TA must pick).

export interface EntryDecision {
  entry: string | null;
  reason: "assignment" | "main_guard" | "only_file" | "session_choice" | "ambiguous";
  candidates: string[];
}

const MAIN_GUARD = /if\s+__name__\s*==\s*['"]__main__['"]\s*:/;

export function detectEntryFile(
  files: Record<string, string>,
  entryFilename: string | null | undefined,
  sessionChoice?: string | null,
): EntryDecision {
  const names = Object.keys(files).filter((f) => f.endsWith(".py")).sort();
  if (entryFilename && names.includes(entryFilename)) {
    return { entry: entryFilename, reason: "assignment", candidates: names };
  }
  const guarded = names.filter((n) => MAIN_GUARD.test(files[n]));
  if (guarded.length === 1) return { entry: guarded[0], reason: "main_guard", candidates: names };
  if (names.length === 1) return { entry: names[0], reason: "only_file", candidates: names };
  if (sessionChoice && names.includes(sessionChoice)) {
    return { entry: sessionChoice, reason: "session_choice", candidates: names };
  }
  return { entry: null, reason: "ambiguous", candidates: names };
}
